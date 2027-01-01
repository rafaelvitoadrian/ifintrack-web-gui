"use strict";
const { normalizeAccountDto, normalizeCategoryDto } = require('./dto.js');
const { createHash } = require("node:crypto");
const { Buffer } = require("node:buffer");
const { tools, readTools } = require("./mcp-catalog.js");
const { readTransactions } = require("./ai-stream.js");
const { ngrokHeaders } = require("./backend-headers.js");
const VERSION = "2025-11-25";
const calls = new Map();
const TTL = 15 * 60 * 1000;
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
const hash = (value) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
const fail = (message) => {
  throw new Error(message);
};
const rows = (data) =>
  Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data)
      ? data
      : fail("Bentuk daftar dari backend tidak valid.");
const record = (data) =>
  data?.data && !Array.isArray(data.data) ? data.data : data;
const money = (value) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);

function targetUrl(value) {
  const url = new URL(
    /^https?:\/\//i.test(value || "") ? value : "http://" + value,
  );
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    fail("Host backend tidak valid.");
  return url.href.replace(/\/+$/, "");
}
function validate(name, args) {
  const tool = tools.find((tool) => tool.name === name);
  if (!tool) fail("Tool tidak tersedia.");
  if (!args || typeof args !== "object" || Array.isArray(args))
    fail("Argumen tool harus berupa objek.");
  const { properties, required } = tool.inputSchema;
  for (const key of Object.keys(args))
    if (!Object.hasOwn(properties, key)) fail(`Field ${key} tidak diizinkan.`);
  for (const key of required)
    if (args[key] === undefined) fail(`Field ${key} wajib diisi.`);
  const clean = {};
  for (const [key, schema] of Object.entries(properties)) {
    let value = args[key];
    if (value === undefined) continue;
    if (key === "categoryId" && value === null) {
      clean[key] = null;
      continue;
    }
    const rule = schema.anyOf ? schema.anyOf[0] : schema;
    if (
      rule.type === "integer"
        ? !Number.isSafeInteger(value)
        : typeof value !== rule.type
    )
      fail(`Field ${key} tidak valid.`);
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) ||
        value < (rule.minimum ?? -Infinity) ||
        value <= (rule.exclusiveMinimum ?? -Infinity) ||
        value > (rule.maximum ?? Infinity))
    )
      fail(`Nilai ${key} di luar batas.`);
    if (typeof value === "string") {
      value = value.trim();
      if (
        value.length < (rule.minLength || 0) ||
        value.length > (rule.maxLength || 2000)
      )
        fail(`Panjang ${key} tidak valid.`);
    }
    if (rule.enum && !rule.enum.includes(value))
      fail(`Pilihan ${key} tidak valid.`);
    clean[key] = value;
  }
  if (
    name.startsWith("update_") &&
    !Object.keys(clean).some(
      (key) =>
        ![
          "accountId",
          "categoryId",
          "transactionId",
          "matchName",
          "matchDate",
        ].includes(key),
    )
  )
    fail("Sebutkan perubahan yang diinginkan.");
  if (name === "update_transaction" && !clean.transactionId && !clean.matchName)
    fail("Sebutkan nama transaksi lama atau pilih transaksi yang akan diedit.");
  if (
    clean.matchDate !== undefined &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(clean.matchDate) ||
      !Number.isFinite(Date.parse(clean.matchDate + "T00:00:00Z")) ||
      new Date(clean.matchDate + "T00:00:00Z").toISOString().slice(0, 10) !==
        clean.matchDate)
  )
    fail("Tanggal pencarian tidak valid.");
  if (clean.date !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(clean.date))
      fail("Tanggal harus berformat YYYY-MM-DDTHH:mm:ss.");
    clean.date = clean.date.length === 16 ? clean.date + ":00" : clean.date;
    const parsed = new Date(clean.date + "Z");
    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 19) !== clean.date
    )
      fail("Tanggal transaksi tidak valid.");
  }
  return clean;
}
async function backend(context, path, method = "GET", body, consume) {
  const url = new URL(context.target + path);
  const response = await fetch(url, {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(method === "GET" ? 30000 : 240000),
    headers: {
      Authorization: "Bearer " + context.token,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...ngrokHeaders(url),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.ok && consume) return consume(response);
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  if (reader)
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        fail(
          "Respons backend terlalu besar. Periksa data melalui halaman utama.",
        );
      }
      chunks.push(Buffer.from(next.value));
    }
  const text = Buffer.concat(chunks).toString();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    fail(
      `Backend mengembalikan respons tidak valid (HTTP ${response.status}).`,
    );
  }
  if (!response.ok) {
    const details = data?.errors
      ? Object.entries(data.errors)
          .map(
            ([k, v]) =>
              `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`,
          )
          .join("; ")
      : data?.message || data?.response || data?.error;
    fail(
      `Permintaan ditolak backend (HTTP ${response.status})${details ? ": " + String(details).slice(0, 500) : "."}`,
    );
  }
  return data;
}
async function owned(context) {
  return rows(await backend(context, "/api/v1/akunkeuangan")).map(normalizeAccountDto);
}
async function categories(context, accountId) {
  return rows(
    await backend(context, "/api/v1/category/lists?idAkun=" + accountId),
  ).map(normalizeCategoryDto).filter((row) => {
    const owner = row.akunKeuangan?.id ?? row.idAkunKeuangan;
    return owner == null || Number(owner) === Number(accountId);
  });
}
async function getContext(context) {
  const accounts = await owned(context);
  const result = [];
  for (const account of accounts)
    result.push({
      id: account.id,
      name: account.name,
      accountNumber: account.accountNumber,
      categories: (await categories(context, account.id)).map((category) => ({
        id: category.id,
        name: category.category_name,
        type: category.category_type,
      })),
    });
  return { accounts: result };
}

async function prepare(context, name, input, expiresAt = Date.now() + TTL) {
  const args = validate(name, input);
  if (name === 'create_account' && !args.description?.trim()) args.description = 'Akun keuangan dibuat melalui MCP';
  const list = await owned(context);
  const account =
    args.accountId == null
      ? null
      : list.find((row) => Number(row.id) === args.accountId);
  if (args.accountId != null && !account)
    fail("Kantong tidak ditemukan di akun Anda.");
  if (name === "update_transaction" && !args.transactionId) {
    const summary = await backend(
      context,
      "/api/v1/transaksikeuangan/lists?idAkun=" + args.accountId,
      "GET",
      undefined,
      (response) =>
        readTransactions(response, args.accountId, true, 5000, {
          maxBytes: 8 * 1024 * 1024,
          maxRows: 5000,
        }),
    );
    if (summary.stats.partial)
      fail(
        "Daftar transaksi terlalu besar untuk memastikan kecocokan. Pilih transaksi melalui halaman transaksi terlebih dahulu.",
      );
    const matches = summary.rows.filter(
      (row) =>
        String(row.name || "")
          .trim()
          .toLocaleLowerCase("id-ID") ===
          args.matchName.toLocaleLowerCase("id-ID") &&
        (!args.matchDate ||
          String(row.transactionDate || "").startsWith(args.matchDate)),
    );
    if (matches.length !== 1)
      fail(
        matches.length
          ? "Ada beberapa transaksi dengan nama ini. Sebutkan tanggal transaksi agar tidak salah mengedit."
          : "Nama transaksi tidak ditemukan pada kantong ini. Sebutkan nama lama dan tanggal yang tepat.",
      );
    args.transactionId = Number(matches[0].id);
    if (!Number.isSafeInteger(args.transactionId) || args.transactionId <= 0)
      fail("Identitas transaksi tidak valid.");
  }
  const { Payload } = await import("../src/utils/payload.js");
  let path,
    method = name.startsWith("update_") ? "PUT" : "POST",
    payload,
    before = null;
  let entries = [];
  if (account)
    entries.push([
      "Kantong",
      `${account.name || "Tanpa nama"}${account.accountNumber ? " · " + account.accountNumber : ""}`,
    ]);
  if (name.endsWith("_account")) {
    path = "/api/v1/akunkeuangan";
    if (method === "PUT") {
      const fresh = normalizeAccountDto(record(await backend(context, path + "/" + args.accountId)));
      if (!fresh || Number(fresh.id) !== args.accountId)
        fail("Kantong sudah tidak tersedia.");
      before = {
        id: fresh.id,
        name: fresh.name,
        description: fresh.description,
        identRevision: fresh.identRevision,
      };
      const values = {
        name: fresh.name,
        description: fresh.description,
        activationType: fresh.identActivationType || 1,
        ...args,
      };
      payload = Payload.akunUpdate(fresh, values);
    } else payload = Payload.akunCreate({ ...args, activationType: 1 });
    if (args.name !== undefined) entries.push(["Nama", args.name]);
    if (args.description !== undefined)
      entries.push(["Keterangan", args.description || "(kosong)"]);
    if (method === "POST")
      entries.push(
        ["Jenis kantong", String(args.accountType)],
        ["Saldo awal", money(0)],
      );
  } else if (name.endsWith("_category")) {
    path = "/api/v1/category";
    const cats = await categories(context, args.accountId);
    if (method === "PUT") {
      const found = cats.find((row) => Number(row.id) === args.categoryId);
      if (!found) fail("Kategori tidak ditemukan pada kantong ini.");
      before = {
        id: found.id,
        name: found.category_name,
        type: found.category_type,
      };
      payload = {
        id: args.categoryId,
        category_name: args.name,
        category_type: found.category_type,
        akunKeuangan: { id: args.accountId },
      };
    } else
      payload = {
        category_name: args.name,
        category_type: args.type,
        akunKeuangan: { id: args.accountId },
      };
    entries.push(
      ["Nama kategori", args.name],
      [
        "Arah",
        Number(payload.category_type) === 1
          ? "CREDIT / Pemasukan"
          : "DEBIT / Pengeluaran",
      ],
    );
  } else {
    path = "/api/v1/transaksikeuangan";
    let fresh = {};
    if (method === "PUT") {
      fresh = record(
        await backend(
          context,
          path +
            "/detail?idAkun=" +
            args.accountId +
            "&idTk=" +
            args.transactionId,
        ),
      );
      if (
        !fresh ||
        Number(fresh.id) !== args.transactionId ||
        Number(fresh.idAkunKeuangan) !== args.accountId
      )
        fail("Transaksi tidak ditemukan pada kantong ini.");
      before = {
        id: fresh.id,
        name: fresh.name,
        description: fresh.description,
        amount: fresh.nominal,
        type: fresh.jenis,
        date: fresh.transactionDate,
        categoryId: fresh.category?.id ?? null,
      };
    }
    const values = {
      name: fresh.name,
      description: fresh.description,
      amount: fresh.nominal,
      type: fresh.jenis,
      date: fresh.transactionDate,
      categoryId: fresh.category?.id ?? null,
      ...args,
    };
    if (!(Number(values.amount) > 0)) fail("Nominal harus lebih besar dari 0.");
    let category = null;
    if (values.categoryId != null) {
      category = (await categories(context, args.accountId)).find(
        (row) => Number(row.id) === values.categoryId,
      );
      if (!category) fail("Kategori tidak ditemukan pada kantong ini.");
      if (Number(category.category_type) !== Number(values.type))
        fail("Arah kategori tidak sesuai jenis transaksi.");
    }
    payload = {
      ...(method === "PUT"
        ? { id: args.transactionId }
        : { externalreference: args.externalReference || null }),
      name: values.name,
      description: values.description || null,
      nominal: values.amount,
      jenis: values.type,
      transactionDate: values.date,
      idAkunKeuangan: args.accountId,
      category: category ? { id: category.id } : null,
    };
    entries.push(
      ["Nama transaksi", values.name],
      ["Nominal", money(values.amount)],
      [
        "Jenis",
        Number(values.type) === 1
          ? "CREDIT / Pemasukan"
          : "DEBIT / Pengeluaran",
      ],
      ["Tanggal", String(values.date).replace("T", " ")],
      ["Kategori", category?.category_name || "Tanpa kategori"],
    );
    if (values.description !== undefined)
      entries.push(["Keterangan", values.description || "(kosong)"]);
    if (method === "POST" && args.externalReference)
      entries.push(["Referensi eksternal", args.externalReference]);
  }
  const previous = before
    ? Object.entries(before)
        .filter(
          ([key, value]) =>
            !["id", "identRevision", "categoryId"].includes(key) &&
            value != null,
        )
        .map(([key, value]) => [
          {
            name: "Nama",
            description: "Keterangan",
            amount: "Nominal",
            type: "Jenis",
            date: "Tanggal",
          }[key] || key,
          key === "amount"
            ? money(value)
            : key === "type"
              ? Number(value) === 1
                ? "CREDIT"
                : "DEBIT"
              : String(value),
        ])
    : [];
  const fingerprint = hash({
    target: context.target,
    token: context.token,
    name,
    args,
    before,
    payload,
    entries,
    expiresAt,
  });
  return {
    tool: name,
    title: tools.find((tool) => tool.name === name).title,
    arguments: args,
    entries,
    previous,
    fingerprint,
    expiresAt,
    scope: `${name}:${args.accountId ?? "new"}`,
    scopeLabel: account
      ? `${tools.find((tool) => tool.name === name).title} pada ${account.name}${account.accountNumber ? " · " + account.accountNumber : ""}`
      : "Buat kantong baru",
    path,
    method,
    payload,
  };
}
const publicPreview = ({ path, method, payload, ...preview }) => preview;
const toolResult = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: data,
});

async function dispatch(message, context) {
  const id = message?.id ?? null;
  const error = (code, text) => ({
    jsonrpc: "2.0",
    id,
    error: { code, message: text },
  });
  if (
    !message ||
    message.jsonrpc !== "2.0" ||
    typeof message.method !== "string" ||
    Array.isArray(message)
  )
    return error(-32600, "Invalid Request");
  if (!Object.hasOwn(message, "id")) return null;
  if (message.id !== null && !["string", "number"].includes(typeof message.id))
    return error(-32600, "Invalid request id");
  if (message.method === "notifications/initialized") return null;
  if (message.method === "initialize")
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "akunkeuangan-tools", version: "1.0.0" },
        instructions:
          "Host harus meminta persetujuan pengguna atas preview sebelum menjalankan tool tulis.",
      },
    };
  if (message.method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (message.method === "tools/list")
    return { jsonrpc: "2.0", id, result: { tools: [...readTools, ...tools] } };
  if (message.method !== "tools/call") return error(-32601, "Method not found");
  const { name, arguments: args = {}, _meta = {} } = message.params || {};
  try {
    let result;
    if (name === "get_context") result = toolResult(await getContext(context));
    else if (name === "prepare_action")
      result = toolResult(
        publicPreview(await prepare(context, args.tool, args.arguments)),
      );
    else {
      validate(name, args);
      const approval = _meta.approval;
      if (
        !approval ||
        typeof approval.fingerprint !== "string" ||
        !Number.isFinite(approval.expiresAt) ||
        approval.expiresAt < Date.now() ||
        approval.expiresAt > Date.now() + TTL + 5000 ||
        !/^[\w-]{8,100}$/.test(approval.requestId || "")
      )
        fail("Persetujuan tidak ada atau kedaluwarsa. Siapkan ulang preview.");
      const key = hash({
        target: context.target,
        token: context.token,
        requestId: approval.requestId,
      });
      const signature = hash({ name, args, fingerprint: approval.fingerprint });
      for (const [key, entry] of calls)
        if (entry.expiresAt < Date.now()) calls.delete(key);
      if (calls.has(key)) {
        if (calls.get(key).signature !== signature)
          fail("ID permintaan sudah digunakan untuk tindakan berbeda.");
        result = await calls.get(key).result;
      } else {
        if (calls.size >= 500)
          fail(
            "Terlalu banyak tindakan sedang diproses. Tunggu lalu siapkan ulang.",
          );
        const operation = (async () => {
          const preview = await prepare(
            context,
            name,
            args,
            approval.expiresAt,
          );
          if (preview.fingerprint !== approval.fingerprint)
            fail(
              "Data berubah setelah preview. Minta ringkasan baru sebelum menyimpan.",
            );
          const written = record(
            await backend(
              context,
              preview.path,
              preview.method,
              preview.payload,
            ),
          );
          const recordId = Number(
            written?.id ??
              args.transactionId ??
              args.categoryId ??
              (name === "update_account" ? args.accountId : undefined),
          );
          return toolResult({
            ok: true,
            message: `${preview.title} berhasil.`,
            tool: name,
            ...(Number.isSafeInteger(recordId) && recordId > 0
              ? { recordId }
              : {}),
          });
        })().catch((error) => ({
          isError: true,
          content: [
            {
              type: "text",
              text: error.message + " Periksa data sebelum mencoba kembali.",
            },
          ],
        }));
        calls.set(key, {
          signature,
          expiresAt: Date.now() + TTL,
          result: operation,
        });
        result = await operation;
      }
    }
    return { jsonrpc: "2.0", id, result };
  } catch (failure) {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [{ type: "text", text: failure.message }],
      },
    };
  }
}

async function handleHttp({ method, headers, origin, body, enabled = true }) {
  const reject = (status, message) => ({
    status,
    body: { jsonrpc: "2.0", id: null, error: { code: -32000, message } },
  });
  const get = (key) =>
    headers.get ? headers.get(key) : headers[key.toLowerCase()];
  if (get("origin") && get("origin") !== origin)
    return reject(403, "Origin tidak diizinkan.");
  if (!enabled) return reject(503, "Fitur AI dimatikan.");
  const token = String(get("authorization") || "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!token || !/^Bearer\s+/i.test(get("authorization") || ""))
    return reject(401, "Login diperlukan.");
  if (method !== "POST")
    return reject(405, "Gunakan POST JSON-RPC; SSE tidak tersedia.");
  const version = get("mcp-protocol-version");
  if (version && ![VERSION, "2025-06-18", "2025-03-26"].includes(version))
    return reject(400, "Versi protokol MCP tidak didukung.");
  try {
    if (Buffer.byteLength(body || "") > 65536)
      return reject(413, "Permintaan MCP terlalu besar.");
    const message = JSON.parse(body);
    const target = targetUrl(get("x-akun-target"));
    const result = await dispatch(message, { target, token });
    return { status: result === null ? 202 : 200, body: result };
  } catch (failure) {
    return reject(400, failure.message);
  }
}

async function handleNode(req, res, { enabled }) {
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) throw new Error("Permintaan MCP terlalu besar.");
      chunks.push(chunk);
    }
    const protocol =
      req.socket.encrypted || req.headers["x-forwarded-proto"] === "https"
        ? "https"
        : "http";
    const result = await handleHttp({
      method: req.method,
      headers: req.headers,
      origin: `${protocol}://${req.headers.host}`,
      body: Buffer.concat(chunks).toString(),
      enabled,
    });
    res.writeHead(result.status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(result.status === 405 ? { Allow: "POST" } : {}),
    });
    res.end(result.body == null ? undefined : JSON.stringify(result.body));
  } catch (error) {
    res.writeHead(400, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ error: error.message }));
  }
}
module.exports = {
  handleHttp,
  handleNode,
  getContext,
  validate,
  tools,
  VERSION,
};

