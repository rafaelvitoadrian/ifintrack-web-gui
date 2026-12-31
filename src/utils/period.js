// Local date keys deliberately avoid UTC conversion around midnight in Indonesia.
export function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export const today = () => dateKey(new Date());
const noon = (key) => new Date(`${key}T12:00:00`);
const text = (key, options) => noon(key).toLocaleDateString("id-ID", options);

export function addDays(key, days) {
  const date = noon(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}
/** First day of the month that lies `months` away from the month of `key`. */
export function monthStart(key, months = 0) {
  return dateKey(
    new Date(+key.slice(0, 4), +key.slice(5, 7) - 1 + months, 1, 12),
  );
}
const monthEnd = (key, months = 0) => addDays(monthStart(key, months + 1), -1);

/** Every day from `from` to `to`, both included. */
export function daysBetween(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

export const dayText = (key) => text(key, { day: "numeric", month: "short" });
export const monthText = (key, month = "long") =>
  text(key, { month, year: "numeric" });

/** "1–18 Okt 2026", without repeating what both ends share. */
export function rangeText(from, to) {
  const full = { day: "numeric", month: "short", year: "numeric" };
  if (from === to) return text(from, full);
  const start =
    from.slice(0, 7) === to.slice(0, 7)
      ? String(+from.slice(8))
      : from.slice(0, 4) === to.slice(0, 4)
        ? dayText(from)
        : text(from, full);
  return `${start}–${text(to, full)}`;
}

/** Range and name of the calendar period around `anchor`. "all" has no bounds. */
export function periodOf(unit, anchor) {
  if (unit === "all") return { from: "", to: "", label: "Semua periode" };
  if (unit === "month")
    return {
      from: monthStart(anchor),
      to: monthEnd(anchor),
      label: monthText(anchor),
    };
  if (unit === "quarter") {
    const index = Math.floor((+anchor.slice(5, 7) - 1) / 3);
    const from = `${anchor.slice(0, 4)}-${String(index * 3 + 1).padStart(2, "0")}-01`;
    return {
      from,
      to: monthEnd(from, 2),
      label: `Kuartal ${index + 1} ${anchor.slice(0, 4)}`,
    };
  }
  if (unit === "year") {
    const year = anchor.slice(0, 4);
    return { from: `${year}-01-01`, to: `${year}-12-31`, label: year };
  }
  const from =
    unit === "week"
      ? addDays(anchor, -((noon(anchor).getDay() + 6) % 7))
      : anchor;
  const to = unit === "week" ? addDays(from, 6) : anchor;
  return { from, to, label: rangeText(from, to) };
}

/** An anchor inside the period before (-1) or after (1) the one around `anchor`. */
export function shiftPeriod(unit, anchor, step) {
  const { from, to } = periodOf(unit, anchor);
  return step < 0 ? addDays(from, -1) : addDays(to, 1);
}
