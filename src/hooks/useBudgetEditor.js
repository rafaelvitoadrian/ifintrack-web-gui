import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import { useDialogs } from "../components/ui.jsx";
import { budgetName, periods } from "../utils/budget.js";

export function useBudgetEditor(categories, reload) {
  const { account, notify, can } = useApp();
  const dialogs = useDialogs();
  return function edit(row) {
    if (!can("transaksi", "initiate")) return;
    dialogs.form({
      permission: "transaksi",
      title: row ? `Edit anggaran ${budgetName(row)}` : "Buat anggaran",
      fields: [
        {
          name: "category_id",
          label: "Batasi",
          type: "select",
          value: row?.category_id ?? "",
          options: [
            { value: "", label: "Semua pengeluaran" },
            ...categories
              .filter((category) => Number(category.category_type) === 2)
              .map(({ id, category_name }) => ({
                value: id,
                label: category_name,
              })),
          ],
        },
        {
          name: "period",
          label: "Periode",
          type: "select",
          value: row?.period ?? "month",
          options: Object.entries(periods).map(([value, { label }]) => ({
            value,
            label,
          })),
        },
        {
          name: "amount",
          label: "Batas pengeluaran",
          type: "number",
          required: true,
          step: "any",
          min: 1,
          value: row?.amount ?? "",
          help: "Batas ini berlaku lagi dari awal setiap periode baru.",
        },
      ],
      onSubmit: async (values) => {
        await API.saveBudget({
          ...(row && { id: row.id }),
          idAkun: Number(account.id),
          category_id: values.category_id ? Number(values.category_id) : null,
          period: values.period,
          amount: values.amount,
        });
        reload();
        notify("Anggaran berhasil disimpan.");
      },
    });
  };
}
