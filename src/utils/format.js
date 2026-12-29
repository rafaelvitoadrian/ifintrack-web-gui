import { CFG } from "../services/config.js";
function fmtMoney(value, fallback = "-") {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!isFinite(n)) return String(value);
  try {
    return new Intl.NumberFormat(CFG.locale, {
      style: "currency",
      currency: CFG.currency,
      maximumFractionDigits: 0,
    }).format(n);
  } catch (e) {
    return new Intl.NumberFormat(CFG.locale, {
      maximumFractionDigits: 0,
    }).format(n);
  }
}

function fmtNumber(value, fallback = "-") {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!isFinite(n)) return String(value);
  return new Intl.NumberFormat(CFG.locale, { maximumFractionDigits: 2 }).format(
    n,
  );
}

function fmtDateTime(value, fallback = "-") {
  if (!value) return fallback;
  const d = parseDate(value);
  if (!d) return String(value);
  return new Intl.DateTimeFormat(CFG.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: false,
  }).format(d);
}

function fmtDate(value, fallback = "-") {
  if (!value) return fallback;
  const d = parseDate(value);
  if (!d) return String(value);
  return new Intl.DateTimeFormat(CFG.locale, { dateStyle: "medium" }).format(d);
}

function parseDate(value) {
  if (value instanceof Date) return isNaN(value) ? null : value;
  if (typeof value === "number") {
    // Timestamp epoch (ms) - Oracle Timestamp serialisasiJackson biasanya string
    const n = value < 1e11 ? value * 1000 : value;
    const d = new Date(n);
    return isNaN(d) ? null : d;
  }
  const s = String(value).trim();
  // "2025-01-02T03:04:05" (tanpa zona) -> treated as local time
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s) ? s : s;
  const d = new Date(normalized);
  return isNaN(d) ? null : d;
}

/* Nilai <input type="datetime-local"> harus "YYYY-MM-DDTHH:mm" */
function toDateTimeLocal(value) {
  if (!value) return "";
  const d = parseDate(value);
  if (!d) return "";
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* Backend CategoryPO/TransaksiKeuanganPO pakai @JsonFormat yyyy-MM-dd'T'HH:mm:ss */
function toApiDateTime(value) {
  if (!value) return null;
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  const d = parseDate(value);
  if (!d) return null;
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function directionMeta(value) {
  const n = Number(value);
  return (
    CFG.direction.find((d) => d.value === n) || {
      value: value,
      label: "?",
      short: String(value ?? "-"),
      tone: "muted",
    }
  );
}

export {
  fmtMoney,
  fmtNumber,
  fmtDateTime,
  fmtDate,
  parseDate,
  toDateTimeLocal,
  toApiDateTime,
  directionMeta,
};
