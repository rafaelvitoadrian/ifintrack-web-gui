import { fmtMoney } from "./format.js";
import { daysBetween } from "./period.js";

export const periods = {
  month: { label: "Bulanan", now: "Bulan ini", end: "akhir bulan" },
  week: { label: "Mingguan", now: "Minggu ini", end: "akhir minggu" },
};
export const budgetName = (row) => row.category_name || "Semua pengeluaran";

/** Below three days one purchase would decide the whole projection. */
const settledDays = 3;

/** State of a budget in words, so that it never depends on color alone. */
export function budgetStatus(row) {
  const used = row.amount > 0 ? (row.spent / row.amount) * 100 : 0;
  const { end } = periods[row.period];
  const elapsed =
    daysBetween(row.date_from, row.date_to).length - row.days_left + 1;
  if (row.remaining < 0)
    return {
      used,
      tone: "over",
      text: `Lewat ${fmtMoney(-row.remaining)} dari batas.`,
    };
  const left = `Sisa ${fmtMoney(row.remaining)}`;
  if (row.remaining === 0)
    return { used, tone: "near", text: "Batas sudah terpakai semua." };
  if (elapsed >= settledDays && row.projected > row.amount)
    return {
      used,
      tone: "near",
      text: `${left}. Dengan pola ini, pengeluaran sampai ${end} sekitar ${fmtMoney(row.projected)}.`,
    };
  return {
    used,
    tone: used >= 80 ? "near" : "",
    text:
      row.days_left > 1
        ? `${left}, sekitar ${fmtMoney(row.recommended_daily)} per hari sampai ${end}.`
        : `${left} untuk hari ini.`,
  };
}
