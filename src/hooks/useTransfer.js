import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import { useDialogs } from "../components/ui.jsx";
import { fmtMoney, toApiDateTime, toDateTimeLocal } from "../utils/format.js";

/** Opens the transfer form, or null when there is nothing to transfer between. */
export function useTransfer() {
  const { account, accounts, refresh, notify, can } = useApp();
  const dialogs = useDialogs();
  const rows = accounts.data ?? [];
  if (rows.length < 2 || !can("transaksi", "initiate")) return null;
  return function transfer() {
    // One ID per form, so a second try can never record the transfer twice.
    const requestId = crypto.randomUUID();
    const from = account?.id ?? rows[0].id;
    const options = rows.map((row) => ({
      value: row.id,
      label: `${row.name} (${fmtMoney(row.saldo)})`,
    }));
    dialogs.form({
      permission: "transaksi",
      title: "Transfer antar kantong",
      submitLabel: "Transfer",
      fields: [
        {
          name: "from",
          label: "Dari kantong",
          type: "select",
          value: from,
          options,
        },
        {
          name: "to",
          label: "Ke kantong",
          type: "select",
          value: rows.find((row) => Number(row.id) !== Number(from)).id,
          options,
        },
        {
          name: "nominal",
          label: "Nominal",
          type: "number",
          required: true,
          step: "any",
          min: 1,
        },
        {
          name: "fee",
          label: "Biaya transfer",
          type: "number",
          step: "any",
          min: 0,
          help: "Opsional. Dicatat sebagai pengeluaran kantong asal.",
        },
        {
          name: "transactionDate",
          label: "Tanggal",
          type: "datetime-local",
          required: true,
          value: toDateTimeLocal(new Date()),
        },
        { name: "description", label: "Keterangan", type: "textarea" },
      ],
      onSubmit: async (values) => {
        if (Number(values.from) === Number(values.to))
          throw new Error("Pilih dua kantong yang berbeda.");
        try {
          await API.createTransfer({
            requestId,
            fromAccount: Number(values.from),
            toAccount: Number(values.to),
            nominal: values.nominal,
            fee: values.fee || null,
            description: values.description.trim() || null,
            transactionDate: toApiDateTime(values.transactionDate),
          });
        } catch (error) {
          // 409: an earlier try of this form did arrive.
          if (error.status !== 409) throw error;
        }
        refresh();
        notify("Transfer berhasil dicatat di kedua kantong.");
      },
    });
  };
}
