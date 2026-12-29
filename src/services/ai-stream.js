import { JSONParser, TokenType } from '@streamparser/json';

// Project only fields used by AI. Entity relationships and lifecycle revisions
// are parsed and discarded, never accumulated as a giant JSON string/object.
export async function readTransactions(response, accountId, includeIncome, sampleLimit = 100, options = {}) {
  const fields = ['id', 'idAkunKeuangan', 'nominal', 'jenis', 'name', 'description', 'transactionDate', 'category.id'];
  const parser = new JSONParser({ paths: fields.map(key => '$.data.*.' + key), keepStack: false });
  const rows = [];
  const categories = new Map();
  const months = new Map();
  const stats = { total: 0, income: 0, expense: 0, firstDate: null, lastDate: null };
  let index, row = {}, error, completed = false, bytes = 0, limited = false;
  let depth = 0, previous, rootKey, hasDataArray = false;
  parser.onToken = ({ token, value }) => {
    if (depth === 1 && token === TokenType.STRING && [TokenType.LEFT_BRACE, TokenType.COMMA].includes(previous)) rootKey = value;
    if (depth === 1 && previous === TokenType.COLON && rootKey === 'data') {
      if (token !== TokenType.LEFT_BRACKET) throw new Error('Expected data array');
      hasDataArray = true;
    }
    if ([TokenType.LEFT_BRACE, TokenType.LEFT_BRACKET].includes(token)) depth++;
    if ([TokenType.RIGHT_BRACE, TokenType.RIGHT_BRACKET].includes(token)) depth--;
    previous = token;
  };
  function flush() {
    if (Number(row.idAkunKeuangan) !== Number(accountId)) return;
    const kind = Number(row.jenis);
    if (!includeIncome && kind === 1) return;
    if (![1, 2].includes(kind)) return;
    const amount = Number(row.nominal || 0);
    if (!Number.isFinite(amount)) throw new Error('Nominal transaksi tidak valid.');
    const date = String(row.transactionDate || '').slice(0, 10);
    const direction = kind === 1 ? 'income' : 'expense';
    stats.total++;
    stats[direction] += amount;
    if (date) {
      if (!stats.firstDate || date < stats.firstDate) stats.firstDate = date;
      if (!stats.lastDate || date > stats.lastDate) stats.lastDate = date;
      const month = date.slice(0, 7);
      const entry = months.get(month) || { month, income: 0, expense: 0, total: 0 };
      entry[direction] += amount;
      entry.total++;
      months.set(month, entry);
    }
    if (kind === 2) {
      const id = row.category?.id ?? '';
      const entry = categories.get(id) || { id, total: 0, count: 0 };
      entry.total += amount;
      entry.count++;
      categories.set(id, entry);
    }
    if (rows.length < sampleLimit) rows.push(row);
  }
  parser.onValue = ({ value, key, stack }) => {
    const next = stack[2]?.key;
    if (next !== index) { if (index !== undefined) flush(); row = {}; index = next; }
    if (stack.length === 4) row.category = { id: value };
    else row[key] = typeof value === 'string' ? value.slice(0, 2000) : value;
  };
  parser.onError = err => { error = err; };
  parser.onEnd = () => { completed = true; };
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Respons transaksi kosong.');
  const abort = () => { void reader.cancel().catch(() => {}); };
  options.signal?.addEventListener('abort', abort, { once: true });
  try {
    options.signal?.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      options.signal?.throwIfAborted();
      if (done) break;
      parser.write(value);
      if (error) throw error;
      bytes += value.byteLength;
      options.onProgress?.(bytes, stats.total);
      if (!completed && ((options.maxBytes && bytes >= options.maxBytes) || (options.maxRows && stats.total >= options.maxRows))) {
        limited = true;
        await reader.cancel();
        break;
      }
    }
    if (!completed && !limited) parser.end();
    if (error) throw error;
    if (!hasDataArray) throw new Error('Expected data array');
    if (!limited) flush();
    stats.partial = limited;
    return { rows, stats, categoryTotals: [...categories.values()], monthly: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)) };
  } catch (cause) {
    void reader.cancel().catch(() => {});
    if (options.signal?.aborted) throw options.signal.reason;
    throw Object.assign(new Error('Respons transaksi tidak lengkap atau JSON tidak valid; analisis dibatalkan agar total tidak keliru.', { cause }), {
      code: 'TRANSACTION_STREAM_INVALID',
      retryable: cause.name === 'TypeError',
    });
  } finally {
    options.signal?.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}
