import { CFG } from "../services/config.js";
import { fmtDateTime } from "./format.js";
const DS = CFG.dailySchedule;
const C = DS.columns;
function dashDate(ymd) {
  const d = String(ymd || "").replace(/\D/g, "");
  return d.length === 8
    ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    : "";
}

/* Service kadang menempelkan penanda zona waktu di akhir timestamp. */
function cleanStamp(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/\[UTC\]/gi, "")
    .trim();
}
function fmtServerTime(value) {
  const v = cleanStamp(value);
  return v ? fmtDateTime(v) : "-";
}
function fmtClientTime(value) {
  const v = cleanStamp(value);
  if (!v) return "-";
  // "2025-03-31T02:01Z" berarti UTC; tanpa penanda zona, parseDate() akan
  // salah membacanya sebagai waktu lokal browser.
  const iso =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) &&
    !/[Zz]$|[+-]\d{2}:?\d{2}$/.test(v)
      ? v + "Z"
      : v;
  return fmtDateTime(iso);
}

/* Nilai untuk pengurutan: kolom waktu jadi angka, kolom 0/1 jadi angka,
 * sisanya teks. Nilai kosong selalu di akhir, apa pun arah urutnya. */
function sortValue(row, key) {
  const raw = row[key];
  if (key === C.hasDependencies) {
    const v = String(raw == null ? "" : raw).trim();
    return v === "" ? null : v === "1" ? 1 : 0;
  }
  if (key === C.scheduledTime || key === C.scheduledDateTime) {
    const v = cleanStamp(raw);
    if (!v) return null;
    const t = Date.parse(
      key === C.scheduledTime &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) &&
        !/[Zz]$|[+-]\d{2}:?\d{2}$/.test(v)
        ? v + "Z"
        : v,
    );
    return isNaN(t) ? null : t;
  }
  const v = raw == null ? "" : String(raw);
  return v === "" ? null : v;
}

function sortRows(rows, sort) {
  if (!sort || !sort.key) return rows;
  const { key, dir } = sort;
  const sign = dir === "desc" ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null && vb === null) return 0;
    if (va === null) return 1; // nilai kosong selalu di akhir
    if (vb === null) return -1;
    if (typeof va === "number" && typeof vb === "number")
      return (va - vb) * sign;
    return (
      String(va).localeCompare(String(vb), undefined, {
        numeric: true,
        sensitivity: "base",
      }) * sign
    );
  });
}

function businessServiceDefId(bs) {
  if (!bs) return null;
  const v = bs.id;
  return v === undefined || v === null || v === "" ? null : String(v);
}
/* /business-services membalas [{ id, displayName }]. */
function businessServiceName(bs) {
  return (bs && (bs.displayName || bs.name)) || null;
}
function rowBusinessServiceId(row) {
  if (!row) return null;
  const v = row[C.businessService];
  return v === undefined || v === null || v === "" ? null : String(v);
}

function humanValue(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "object") {
    if (Array.isArray(value)) return `${value.length} item`;
    if (value.name) return String(value.name);
    if (value.id !== undefined) return String(value.id);
    try {
      return JSON.stringify(value);
    } catch (e) {
      return String(value);
    }
  }
  return String(value);
}

function applyBusinessServiceFilter(rows, bsId) {
  if (!bsId) return { visible: rows };
  const identifiable = rows.some((r) => rowBusinessServiceId(r) !== null);
  if (!identifiable) return { visible: rows };
  return {
    visible: rows.filter((r) => rowBusinessServiceId(r) === String(bsId)),
  };
}

export function scheduleDate(value) {
  const raw = cleanStamp(value);
  if (!raw) return null;
  const iso =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw) &&
    !/[Zz]$|[+-]\d{2}:?\d{2}$/.test(raw)
      ? raw + "Z"
      : raw;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function scheduleTimeline(rows, details = {}) {
  const points = rows
    .map((row) => ({ row, date: scheduleDate(row.scheduled_time) }))
    .filter((point) => point.date);
  if (!points.length)
    return { points: [], links: [], start: 0, end: 0, untimed: rows.length };
  const times = points.map((point) => point.date.getTime());
  const day = new Date(Math.min(...times));
  day.setHours(0, 0, 0, 0);
  const last = new Date(Math.max(...times));
  last.setHours(24, 0, 0, 0);
  const start = day.getTime(),
    end = last.getTime();
  const positions = new Map(
    points.map((point, index) => [String(point.row.id), index]),
  );
  const links = [];
  points.forEach((point, index) => {
    const dependencies =
      details[point.row.id]?.dependencies ?? point.row.dependencies;
    if (!Array.isArray(dependencies)) return;
    dependencies.forEach((dependency) => {
      const id =
        typeof dependency !== "object"
          ? dependency
          : (dependency?.scheduledEvent?.id ??
            dependency?.event?.id ??
            dependency?.dependsOn?.id ??
            (dependency?.name ? dependency.id : null));
      const from = positions.get(String(id));
      if (from != null && from !== index) links.push({ from, to: index });
    });
  });
  return { points, links, start, end, untimed: rows.length - points.length };
}

export {
  dashDate,
  cleanStamp,
  fmtServerTime,
  fmtClientTime,
  sortRows,
  businessServiceDefId,
  businessServiceName,
  rowBusinessServiceId,
  humanValue,
  applyBusinessServiceFilter,
};
