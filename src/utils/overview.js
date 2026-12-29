// Local date keys deliberately avoid UTC conversion around midnight in Indonesia.
export function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function buildOverview(transactions, categories, endKey, days) {
  const end = new Date(`${endKey}T12:00:00`);
  const start = new Date(end);
  start.setDate(start.getDate() - days + 1);
  const from = dateKey(start);
  const categoryMap = new Map(
    categories.map((row) => [Number(row.id), row.category_name]),
  );
  const daily = Array.from({ length: days }, (_, index) => {
    const date = new Date(start);
    date.setDate(date.getDate() + index);
    return { date: dateKey(date), income: 0, expense: 0 };
  });
  const dayMap = new Map(daily.map((row) => [row.date, row]));
  const groups = new Map();
  let income = 0,
    expense = 0;
  const current = transactions.filter((row) => {
    const key = String(row.transactionDate || "").slice(0, 10);
    return (
      key >= from &&
      key <= endKey &&
      [1, 2].includes(Number(row.jenis)) &&
      Number.isFinite(Number(row.nominal))
    );
  });
  for (const row of current) {
    const kind = Number(row.jenis) === 1 ? "income" : "expense";
    const amount = Number(row.nominal || 0);
    if (kind === "income") income += amount;
    else expense += amount;
    const day = dayMap.get(String(row.transactionDate).slice(0, 10));
    if (day) day[kind] += amount;
    if (kind === "expense") {
      const name =
        categoryMap.get(Number(row.category?.id)) ||
        row.category?.category_name ||
        "Tanpa kategori";
      const key = row.category?.id ?? name;
      const group = groups.get(key) || { id: key, name, amount: 0 };
      group.amount += amount;
      groups.set(key, group);
    }
  }
  return {
    from,
    to: endKey,
    income,
    expense,
    net: income - expense,
    daily,
    categories: [...groups.values()].sort((a, b) => b.amount - a.amount),
    recent: [...current]
      .sort(
        (a, b) =>
          String(b.transactionDate).localeCompare(String(a.transactionDate)) ||
          Number(b.id) - Number(a.id),
      )
      .slice(0, 6),
    count: current.length,
    incomeCount: current.filter((row) => Number(row.jenis) === 1).length,
    expenseCount: current.filter((row) => Number(row.jenis) === 2).length,
  };
}
