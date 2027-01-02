import React, { useEffect, useRef, useState } from "react";
import { API } from "../services/api.js";
import { agentEnabled, readQuickEntry } from "../services/finance-agent.js";
import { useApp } from "../store/AppProvider.jsx";
import { errorText } from "../utils/errors.js";
import { fmtMoney } from "../utils/format.js";
import { entryDate, transactionPayload } from "../utils/transactions.js";
import { DateInput } from "./DateInput.jsx";
import {
  Button,
  ErrorBox,
  Field,
  Notice,
  useDialogBusy,
  useDialogs,
} from "./ui.jsx";

/** "Catat dengan AI": opens for users who may use both the AI and transactions. */
export function QuickEntryButton({ categories, disabled }) {
  const { can } = useApp();
  const dialogs = useDialogs();
  if (!agentEnabled() || !can("ai", "initiate")) return null;
  return (
    <Button
      icon="ai"
      permission="transaksi"
      access="initiate"
      disabled={disabled}
      onClick={() =>
        dialogs.open({
          title: "Catat dengan AI",
          render: (close) => (
            <QuickEntry categories={categories} close={close} />
          ),
        })
      }
    >
      Catat dengan AI
    </Button>
  );
}

function QuickEntry({ categories, close }) {
  const { session, account, refresh, notify } = useApp();
  const setDialogBusy = useDialogBusy();
  const [text, setText] = useState("");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const reading = useRef(null);
  useEffect(() => () => reading.current?.abort(), []);

  async function read(event) {
    event.preventDefault();
    if (busy || !text.trim()) return;
    const controller = (reading.current = new AbortController());
    setBusy(true);
    setFailure(null);
    try {
      const { items } = await readQuickEntry(
        session,
        { accountId: Number(account.id), text: text.trim() },
        controller.signal,
      );
      setRows(items.map((item) => ({ ...item, key: crypto.randomUUID() })));
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setDialogBusy?.(true);
    setFailure(null);
    let left = rows;
    try {
      // One at a time: what is saved leaves the list, so a retry never repeats it.
      for (const row of rows) {
        await API.createTransaksi(
          transactionPayload(
            {
              name: row.name,
              jenis: row.type,
              nominal: row.amount,
              category_id: row.categoryId,
              transactionDate: entryDate(row.date),
            },
            account.id,
          ),
        );
        left = left.filter((item) => item !== row);
      }
      notify(`${rows.length} transaksi berhasil disimpan.`);
      close();
    } catch (error) {
      const saved = rows.length - left.length;
      setRows(left);
      setFailure(
        Object.assign(
          new Error(
            `${saved ? `${saved} transaksi tersimpan, ${left.length} belum. ` : ""}${errorText(error)}`,
          ),
          {
            status: error.status,
            hint: error.status
              ? undefined
              : `Periksa daftar transaksi sebelum menyimpan lagi; “${left[0].name}” mungkin sudah tersimpan.`,
          },
        ),
      );
    } finally {
      setBusy(false);
      setDialogBusy?.(false);
      if (left.length < rows.length) refresh();
    }
  }
  const change = (key, values) =>
    setRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...values } : row)),
    );

  if (!rows)
    return (
      <form className="stack" onSubmit={read}>
        <Field
          label={`Catatan untuk kantong ${account.name}`}
          help="Contoh: kopi 25 ribu, parkir 5 ribu, kemarin terima gaji 4,5 juta"
        >
          <textarea
            rows={4}
            maxLength={2000}
            required
            autoFocus
            readOnly={busy}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        {failure && <ErrorBox error={failure} />}
        <div className="form-actions">
          <Button onClick={close}>Batal</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !text.trim()}
          >
            {busy ? "Membaca catatan…" : "Baca catatan"}
          </Button>
        </div>
      </form>
    );
  const sum = (type) =>
    rows.reduce(
      (total, row) => total + (row.type === type ? Number(row.amount) : 0),
      0,
    );
  const totals = [
    sum(2) > 0 && `Pengeluaran ${fmtMoney(sum(2))}`,
    sum(1) > 0 && `Pemasukan ${fmtMoney(sum(1))}`,
  ].filter(Boolean);
  return (
    <form className="stack" onSubmit={save}>
      <p>
        Belum disimpan. AI bisa salah baca, jadi periksa nominal dan
        kategorinya.
      </p>
      <ol className="quick-rows">
        {rows.map((row, index) => (
          <li key={row.key}>
            <fieldset disabled={busy}>
              <legend className="sr-only">
                Transaksi {index + 1}: {row.name}
              </legend>
              <Field label="Nama" className="quick-name">
                <input
                  required
                  maxLength={120}
                  value={row.name}
                  onChange={(event) =>
                    change(row.key, { name: event.target.value })
                  }
                />
              </Field>
              <Field label="Nominal">
                <input
                  type="number"
                  required
                  min={1}
                  step="any"
                  value={row.amount}
                  onChange={(event) =>
                    change(row.key, { amount: event.target.value })
                  }
                />
              </Field>
              <Field label="Jenis">
                <select
                  value={row.type}
                  onChange={(event) =>
                    change(row.key, {
                      type: Number(event.target.value),
                      categoryId: null,
                    })
                  }
                >
                  <option value={2}>Pengeluaran</option>
                  <option value={1}>Pemasukan</option>
                </select>
              </Field>
              <Field label="Kategori">
                <select
                  value={row.categoryId ?? ""}
                  onChange={(event) =>
                    change(row.key, {
                      categoryId: Number(event.target.value) || null,
                    })
                  }
                >
                  <option value="">Tanpa kategori</option>
                  {categories
                    .filter(
                      (category) => Number(category.category_type) === row.type,
                    )
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.category_name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Tanggal">
                <DateInput
                  type="date"
                  label="Tanggal"
                  required
                  value={row.date}
                  onChange={(event) =>
                    change(row.key, { date: event.target.value })
                  }
                />
              </Field>
              <Button
                icon="close"
                variant="quiet"
                aria-label={`Buang ${row.name || `transaksi ${index + 1}`} dari daftar`}
                onClick={() =>
                  setRows(rows.filter((item) => item.key !== row.key))
                }
              />
            </fieldset>
          </li>
        ))}
      </ol>
      {rows.length ? (
        <p className="quick-total">{totals.join(" · ")}</p>
      ) : (
        <Notice>Semua baris sudah dibuang. Tulis ulang catatannya.</Notice>
      )}
      {failure && <ErrorBox error={failure} />}
      <div className="form-actions">
        <Button
          disabled={busy}
          onClick={() => {
            setRows(null);
            setFailure(null);
          }}
        >
          Tulis ulang
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !rows.length}>
          {busy ? "Menyimpan…" : `Simpan ${rows.length} transaksi`}
        </Button>
      </div>
    </form>
  );
}
