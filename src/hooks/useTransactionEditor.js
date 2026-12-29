import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { useDialogs } from "../components/ui.jsx";
import { toDateTimeLocal } from "../utils/format.js";
import { transactionPayload } from "../utils/transactions.js";

export function useTransactionEditor(resource) {
  const { account, refresh, notify, can } = useApp();
  const dialogs = useDialogs();
  const categories = resource.data?.categories ?? [];
  return function edit(row) {
    if (!can("transaksi", "initiate")) return;
    dialogs.form({
      permission: "transaksi",
      title: row
        ? `Edit transaksi ${CFG.development ? `#${row.id}` : row.name}`
        : "Catat Transaksi",
      note: CFG.development
        ? row
          ? CFG.notes.transaksiImmutables
          : "Transaksi akan diteruskan ke settlement engine setelah tersimpan."
        : null,
      fields: [
        ...(row
          ? [
              {
                name: "internalreference",
                label: "Referensi internal",
                readonly: true,
                value: row.internalreference || "",
              },
            ]
          : []),
        {
          name: "name",
          label: "Nama transaksi",
          required: true,
          value: row?.name || "",
        },
        {
          name: "description",
          label: "Keterangan",
          type: "textarea",
          value: row?.description || "",
        },
        {
          name: "jenis",
          label: "Jenis",
          type: "select",
          required: true,
          value: row?.jenis || 1,
          options: CFG.direction.map(({ value, short }) => ({
            value,
            label: short,
          })),
        },
        {
          name: "category_id",
          label: "Kategori",
          type: "select",
          value: row?.category?.id || "",
          options: [
            { value: "", label: "Tanpa kategori" },
            ...categories.map((category) => ({
              value: category.id,
              label: `${category.category_name} (${Number(category.category_type) === 1 ? "Pemasukan" : "Pengeluaran"})`,
            })),
          ],
        },
        {
          name: "nominal",
          label: "Nominal",
          type: "number",
          required: true,
          step: "any",
          min: row ? undefined : 0,
          value: row?.nominal ?? "",
        },
        {
          name: "transactionDate",
          label: "Tanggal transaksi",
          type: "datetime-local",
          required: true,
          value: toDateTimeLocal(row?.transactionDate || new Date()),
        },
        {
          name: "externalreference",
          label: "Referensi eksternal",
          readonly: !!row,
          value: row?.externalreference || "",
        },
      ],
      onSubmit: async (values) => {
        const payload = transactionPayload(values, account.id, row);
        if (row) await API.updateTransaksi(payload);
        else await API.createTransaksi(payload);
        refresh();
        resource.reload();
        notify("Transaksi berhasil disimpan.");
      },
    });
  };
}
