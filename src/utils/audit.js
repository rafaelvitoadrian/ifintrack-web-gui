export const AUDIT_TYPES = [
  "INCOMING_MESSAGE",
  "SCHEDULED_EVENT",
  "SYSTEM_EVENT",
  "WEB_REQUEST",
  "DATA_MIGRATION",
];
export const AUDIT_ENTRY_NAMES = [
  "CREATED",
  "DELETED",
  "ERROR",
  "RESULT",
  "SENDING",
  "START",
  "STOP",
  "UPDATED",
  "WARN",
];

export function auditEnumValues(data) {
  if (
    !Array.isArray(data) ||
    !data.length ||
    data.some((value) => typeof value !== "string" || !value.trim())
  )
    throw new Error("Metadata audit tidak valid.");
  return [...new Set(data)];
}

export function auditEventsQuery(filter = {}, metadata = {}) {
  const date = (value, fallback) => {
    if (!value) return fallback;
    const parsed = auditDate(value);
    if (!parsed) throw new Error("Tanggal audit tidak valid.");
    return parsed.toISOString();
  };
  const from = date(filter.from, "2000-01-01T00:00:00Z");
  const to = date(filter.to, "2099-12-31T23:59:59Z");
  if (new Date(from) > new Date(to))
    throw new Error("From tidak boleh melewati To.");
  const limit = Number(filter.limit ?? 100);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100000)
    throw new Error("Limit harus bilangan bulat antara 1 dan 100000.");
  const params = new URLSearchParams({
    eventId: String(filter.eventId || "").trim(),
    userId: String(filter.user || "").trim(),
    from,
    to,
    participantMainId: String(filter.participant || "").trim(),
    eventName: String(filter.eventName || "").trim(),
    limit: String(limit),
    entryData: "",
    entityType: String(filter.entityType || "").trim(),
    entryBusinessId: String(filter.businessId || "").trim(),
  });
  // All controller params are required. Blank enums can turn into an empty IN
  // filter, so an unselected multi-filter sends the complete backend enum list.
  // Comma-separated: the Rust service keeps only the last of repeated
  // parameters, and the Java service splits one value on commas as well.
  for (const [key, selected, available] of [
    ["eventType", filter.eventTypes, metadata.eventTypes || AUDIT_TYPES],
    ["entryName", filter.entryNames, metadata.entryNames || AUDIT_ENTRY_NAMES],
  ]) {
    const options = auditEnumValues(available);
    const values = selected?.length ? selected : options;
    if (values.some((value) => !options.includes(value)))
      throw new Error("Pilihan filter audit tidak tersedia di server.");
    params.set(key, values.join(","));
  }
  return params;
}

export function normalizeAuditEvent(row) {
  const eventId = row.id ?? row.eventId;
  if (eventId == null || String(eventId).trim() === "")
    throw new Error("Event audit tidak memiliki ID.");
  return {
    eventId: String(eventId),
    type: row.type ?? row.eventType ?? "",
    name: row.name ?? row.eventName ?? "",
    timeStamp: row.timeStamp ?? row.timestamp,
    nanoSecondsOnTimestamp: row.nanoSecondsOnTimestamp,
    user: row.userName ?? row.username ?? row.user ?? "",
    participant: row.participantMainId ?? row.participant ?? "",
    parentId: row.parentId,
    remoteHost: row.remoteHost,
  };
}

const credentialKey =
  /^(?:password|newPassword|currentPassword|oldPassword|pwdHash|salt|token|access_token|refresh_token|secret|authorization)$/i;
export function redactAuditValue(value) {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, data]) => [
        key,
        credentialKey.test(key) ? "[disamarkan]" : redactAuditValue(data),
      ]),
    );
  if (typeof value !== "string") return value;
  // Audit data can be JSON embedded in a string, or Java's UserPO[field=value].
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object")
      return JSON.stringify(redactAuditValue(parsed));
  } catch {
    /* Plain text is a supported audit data format. */
  }
  return value.replace(
    /(\b(?:password|newPassword|currentPassword|oldPassword|pwdHash|salt|token|secret|authorization)\s*[=:]\s*)(?:\[disamarkan\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^,\]\r\n;}]+)/gi,
    "$1[disamarkan]",
  );
}

export function auditDate(value) {
  if (value == null || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function auditTimestamp(entry) {
  const raw = entry.timeStamp ?? entry.timestamp;
  const date = auditDate(raw);
  if (!date) return raw == null ? "" : String(raw);
  const pad = (n) => String(n).padStart(2, "0");
  const base = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const nanos = entry.nanoSecondsOnTimestamp;
  const fraction =
    nanos != null && /^\d{1,9}$/.test(String(nanos))
      ? String(nanos).padStart(9, "0").replace(/0+$/, "")
      : String(date.getMilliseconds()).padStart(3, "0").replace(/0+$/, "");
  return base + (fraction ? `.${fraction}` : "");
}

export function auditRows(data) {
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(data?.data)
      ? data.data
      : null;
  if (
    !rows ||
    rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))
  )
    throw new Error("Respons audit entries tidak valid.");
  return rows.map(redactAuditValue);
}

export function auditEvent(eventId, entries) {
  // Only metadata actually returned by the API may populate the event grid.
  const first = entries[0] || {};
  const metadata =
    entries.find((entry) => entry.event && typeof entry.event === "object")
      ?.event || {};
  const start = entries.find((entry) => entry.name === "START") || first;
  return {
    eventId,
    type: metadata.type ?? metadata.eventType ?? first.eventType ?? "",
    name: metadata.name ?? first.eventName ?? eventId,
    timeStamp:
      metadata.timeStamp ??
      metadata.timestamp ??
      start.timeStamp ??
      start.timestamp,
    nanoSecondsOnTimestamp:
      metadata.nanoSecondsOnTimestamp ?? start.nanoSecondsOnTimestamp,
    user: metadata.user ?? metadata.username ?? first.user ?? "",
    participant: metadata.participant ?? first.participant ?? "",
    entries,
  };
}

const includes = (value, query) =>
  String(value ?? "")
    .toLowerCase()
    .includes(
      String(query || "")
        .trim()
        .toLowerCase(),
    );
export function filterAuditEntries(entries, filter = {}) {
  const from = auditDate(filter.from)?.getTime();
  const to = auditDate(filter.to)?.getTime();
  return entries.filter((entry) => {
    const time = auditDate(entry.timeStamp ?? entry.timestamp)?.getTime();
    return (
      (!filter.entryNames?.length || filter.entryNames.includes(entry.name)) &&
      includes(
        entry.businessIdentifier ?? entry.businessId,
        filter.businessId,
      ) &&
      includes(entry.entityName ?? entry.entityType, filter.entityType) &&
      (from == null || (time != null && time >= from)) &&
      (to == null || (time != null && time <= to))
    );
  });
}

export function filterAuditEvents(events, filter = {}, type = "All") {
  return events.filter(
    (event) =>
      (type === "All" || event.type === type) &&
      (!filter.eventTypes?.length || filter.eventTypes.includes(event.type)) &&
      includes(event.name, filter.eventName) &&
      includes(event.user, filter.user) &&
      includes(event.participant, filter.participant) &&
      ((!filter.from &&
        !filter.to &&
        !filter.entryNames?.length &&
        !filter.businessId &&
        !filter.entityType) ||
        filterAuditEntries(event.entries, filter).length > 0),
  );
}

export function auditVersion(entry) {
  return entry.revisionId == null && entry.masterId == null
    ? ""
    : `Revision(${entry.revisionId ?? 0}) of ${entry.masterId ?? 0}`;
}

export function auditDataText(data) {
  data = redactAuditValue(data);
  if (data == null) return "";
  if (typeof data !== "string") return JSON.stringify(data, null, 2);
  try {
    return JSON.stringify(JSON.parse(data), null, 2);
  } catch {
    return data;
  }
}
