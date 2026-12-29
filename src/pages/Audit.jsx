import React, { useEffect, useRef, useState } from "react";
import { productionApi } from "../services/backend.js";
import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import {
  Button,
  DataTable,
  Details,
  ErrorBox,
  Field,
  PageHeader,
  Panel,
  useDialogs,
} from "../components/ui.jsx";
import { DateInput } from "../components/DateInput.jsx";
import { MultiFilter, PropertyTable } from "../components/OperationalUI.jsx";
import {
  AUDIT_TYPES,
  AUDIT_ENTRY_NAMES,
  auditRows,
  auditEvent,
  normalizeAuditEvent,
  auditEnumValues,
  auditTimestamp,
  auditVersion,
  auditDataText,
  filterAuditEntries,
} from "../utils/audit.js";

const emptyFilter = () => ({
  from: "",
  to: "",
  user: "",
  eventTypes: [],
  eventName: "",
  participant: "",
  entryNames: [],
  businessId: "",
  entityType: "",
  limit: 100,
});
export default function Audit() {
  const [showFilters, setShowFilters] = useState(true);
  const { tabs, session } = useApp();
  const rust = session.host === productionApi;
  const dialogs = useDialogs();
  const [eventId, setEventId] = useState(tabs.active.params?.eventId || "");
  const [draft, setDraft] = useState(emptyFilter);
  const [filter, setFilter] = useState(emptyFilter);
  const [type, setType] = useState("All");
  const [events, setEvents] = useState([]);
  const [selection, setSelection] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [metadata, setMetadata] = useState(null);
  const [metadataError, setMetadataError] = useState(null);
  const [metadataRetry, setMetadataRetry] = useState(0);
  const [entryCache, setEntryCache] = useState({});
  const [entryBusy, setEntryBusy] = useState(false);
  const [entryError, setEntryError] = useState(null);
  const [entryRetry, setEntryRetry] = useState(0);
  const request = useRef(null);
  const entryRequest = useRef(null);
  const tabRefs = useRef({});
  useEffect(
    () => () => {
      request.current?.abort();
      entryRequest.current?.abort();
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    setMetadataError(null);
    if (rust) {
      setMetadata({ entriesOnly: true });
      return;
    }
    Promise.all([
      API.auditEventTypes({ signal: controller.signal }),
      API.auditEventEntryNames({ signal: controller.signal }),
    ])
      .then(([types, names]) => {
        if (!controller.signal.aborted)
          setMetadata({
            eventTypes: auditEnumValues(types.data),
            entryNames: auditEnumValues(names.data),
          });
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        if (failure.status === 404) setMetadata({ entriesOnly: true });
        else setMetadataError(failure);
      });
    return () => controller.abort();
  }, [metadataRetry, rust]);
  const entriesOnly = rust || metadata?.entriesOnly;
  const update = (patch) => setDraft((previous) => ({ ...previous, ...patch }));
  const visible = events.filter(
    (event) => type === "All" || event.type === type,
  );
  const selected =
    visible.find((event) => event.eventId === selection) || visible[0];
  const rawEntries = selected ? entryCache[selected.eventId] || [] : [];
  const entriesLoaded = selected && Object.hasOwn(entryCache, selected.eventId);
  const entries = filterAuditEntries(rawEntries, {
    ...filter,
    from: "",
    to: "",
  });
  const eventTypes = entriesOnly ? [] : metadata?.eventTypes || AUDIT_TYPES;
  const entryNames = metadata?.entryNames || AUDIT_ENTRY_NAMES;
  useEffect(() => {
    const id = selected?.eventId;
    entryRequest.current?.abort();
    setEntryError(null);
    setEntryBusy(false);
    if (!id || Object.hasOwn(entryCache, id)) return;
    const controller = new AbortController();
    entryRequest.current = controller;
    setEntryBusy(true);
    API.eventEntries(id, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted && entryRequest.current === controller) {
          const rows = auditRows(response.data);
          setEntryCache((previous) => ({ ...previous, [id]: rows }));
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted && entryRequest.current === controller)
          setEntryError(failure);
      })
      .finally(() => {
        if (entryRequest.current === controller) {
          entryRequest.current = null;
          setEntryBusy(false);
        }
      });
    return () => controller.abort();
  }, [selected?.eventId, entryRetry]);
  function stop() {
    request.current?.abort();
    request.current = null;
    entryRequest.current?.abort();
    entryRequest.current = null;
    setEntryBusy(false);
    setBusy(false);
    setStatus("Pencarian dihentikan.");
  }
  function clear() {
    stop();
    setEventId("");
    setDraft(emptyFilter());
    setFilter(emptyFilter());
    setEvents([]);
    setEntryCache({});
    setEntryError(null);
    setSelection("");
    setType("All");
    setError(null);
    setStatus("");
  }
  async function search(event) {
    event?.preventDefault();
    if (request.current) return;
    if (draft.from && draft.to && new Date(draft.from) > new Date(draft.to)) {
      setError(new Error("From tidak boleh melewati To."));
      return;
    }
    if (!metadata) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setStatus("Mengambil event…");
    try {
      if (entriesOnly) {
        const id = eventId.trim();
        if (!id) throw new Error("Isi Event ID untuk melihat rincian audit.");
        const response = await API.eventEntries(id, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || request.current !== controller) return;
        const rows = auditRows(response.data ?? []);
        setEntryCache({ [id]: rows });
        setEntryError(null);
        setEvents(rows.length ? [auditEvent(id, rows)] : []);
        setSelection(id);
        setType("All");
        setStatus(
          rows.length
            ? rows.length + " entri"
            : "Tidak ada entri untuk Event ID ini.",
        );
        return;
      }
      const response = await API.auditEvents({ ...draft, eventId }, metadata, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || request.current !== controller) return;
      const rows = auditRows(response.data).map(normalizeAuditEvent);
      entryRequest.current?.abort();
      setEntryCache({});
      setEntryError(null);
      setFilter({ ...draft });
      setEvents(rows);
      setSelection(rows[0]?.eventId || "");
      setEntryRetry((previous) => previous + 1);
      setStatus(`${rows.length} event · batas ${draft.limit}`);
    } catch (failure) {
      if (!controller.signal.aborted && request.current === controller) {
        setError(failure);
        setStatus("Pencarian gagal.");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function showEntry(entry) {
    dialogs.open({
      title: `Audit entry · ${entry.name || "Detail"}`,
      children: (
        <div className="stack">
          <PropertyTable
            sections={[
              {
                title: "Details",
                entries: [
                  ["Name", entry.name],
                  ["Timestamp", auditTimestamp(entry)],
                  ["Business ID", entry.businessIdentifier ?? entry.businessId],
                  ["Entity type", entry.entityName ?? entry.entityType],
                  ["Version", auditVersion(entry)],
                  ["Event ID", selected?.eventId],
                ],
              },
            ]}
          />
          {entry.data != null && (
            <section aria-label="Data entry" className="stack">
              <h3>Data</h3>
              <pre className="ops-data">{auditDataText(entry.data)}</pre>
            </section>
          )}
        </div>
      ),
    });
  }
  return (
    <div className="operations-page audit-workspace">
      <PageHeader
        title="Audit Trail"
        subtitle="Telusuri aktivitas sistem berdasarkan waktu, pengguna, atau ID."
      />
      <Panel
        title="Pencarian audit"
        className="ops-query-panel"
        actions={
          <Button
            className="filter-toggle"
            aria-expanded={showFilters}
            aria-controls="search-filters"
            onClick={() => setShowFilters(!showFilters)}
          >
            {showFilters ? "Sembunyikan filter" : "Tampilkan filter"}
          </Button>
        }
      >
        <form
          id="search-filters"
          hidden={!showFilters}
          className="ops-query"
          onSubmit={search}
        >
          {!entriesOnly && (
            <div className="ops-audit-filters">
              <Field label="From">
                <DateInput
                  type="datetime-local"
                  label="From"
                  value={draft.from}
                  onChange={(event) => update({ from: event.target.value })}
                />
              </Field>
              <Field label="To">
                <DateInput
                  type="datetime-local"
                  label="To"
                  value={draft.to}
                  onChange={(event) => update({ to: event.target.value })}
                />
              </Field>
              <Field label="User">
                <input
                  value={draft.user}
                  onChange={(event) => update({ user: event.target.value })}
                />
              </Field>
              <MultiFilter
                label="Event type"
                options={eventTypes}
                values={draft.eventTypes}
                onChange={(eventTypes) => update({ eventTypes })}
              />
              <Field label="Event name">
                <input
                  value={draft.eventName}
                  onChange={(event) =>
                    update({ eventName: event.target.value })
                  }
                />
              </Field>
              <Field label="Participant">
                <input
                  value={draft.participant}
                  onChange={(event) =>
                    update({ participant: event.target.value })
                  }
                />
              </Field>
              <MultiFilter
                label="Entry name"
                options={entryNames}
                values={draft.entryNames}
                onChange={(entryNames) => update({ entryNames })}
              />
              <Field label="Business ID">
                <input
                  value={draft.businessId}
                  onChange={(event) =>
                    update({ businessId: event.target.value })
                  }
                />
              </Field>
              <Field label="Entity type">
                <input
                  value={draft.entityType}
                  onChange={(event) =>
                    update({ entityType: event.target.value })
                  }
                />
              </Field>
            </div>
          )}
          <div className="ops-audit-source">
            <Field label="Event ID">
              <input
                className="identifier-input"
                value={eventId}
                onChange={(event) => setEventId(event.target.value)}
                required={entriesOnly}
                placeholder={
                  entriesOnly
                    ? "Masukkan Event ID"
                    : "Opsional: cari berdasarkan Event ID"
                }
                autoComplete="off"
              />
            </Field>
            {!entriesOnly && (
              <Field label="Limit">
                <input
                  type="number"
                  min="1"
                  max="100000"
                  value={draft.limit}
                  onChange={(event) => update({ limit: event.target.value })}
                />
              </Field>
            )}
          </div>
          <div className="ops-commandbar">
            <div className="actions">
              <Button
                variant="primary"
                type="submit"
                disabled={busy || !metadata}
              >
                Search
              </Button>
              <Button disabled={!busy && !entryBusy} onClick={stop}>
                Stop
              </Button>
              <Button onClick={clear}>Clear</Button>
            </div>
            <span role="status">
              {status ||
                (!metadata && !metadataError
                  ? "Memuat pilihan filter…"
                  : "Belum ada event dimuat")}
            </span>
          </div>
        </form>
      </Panel>
      {metadataError && (
        <ErrorBox
          error={metadataError}
          retry={() => setMetadataRetry((value) => value + 1)}
        />
      )}
      {error && <ErrorBox error={error} retry={() => search()} />}
      <section className="panel ops-audit-results" aria-label="Hasil audit">
        <div
          className="ops-type-tabs"
          role="tablist"
          aria-label="Jenis audit event"
        >
          {["All", ...eventTypes].map((name, index, names) => (
            <Button
              key={name}
              ref={(element) => {
                tabRefs.current[name] = element;
              }}
              role="tab"
              aria-selected={type === name}
              aria-controls="audit-events-panel"
              tabIndex={type === name ? 0 : -1}
              onClick={() => setType(name)}
              onKeyDown={(event) => {
                const move =
                  event.key === "ArrowRight"
                    ? 1
                    : event.key === "ArrowLeft"
                      ? -1
                      : 0;
                if (!move && !["Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? names.length - 1
                      : (index + move + names.length) % names.length;
                setType(names[next]);
                tabRefs.current[names[next]]?.focus();
              }}
            >
              {name}
              <small>
                {name === "All"
                  ? events.length
                  : events.filter((item) => item.type === name).length}
              </small>
            </Button>
          ))}
        </div>
        <div
          id="audit-events-panel"
          role="tabpanel"
          aria-label={`${type} events`}
        >
          <DataTable
            caption="Audit events"
            rows={visible}
            rowKey={(row) => row.eventId}
            selectedRowKey={selected?.eventId}
            onRowSelect={(row) => setSelection(row.eventId)}
            empty={
              events.length
                ? "Tidak ada event yang sesuai filter."
                : entriesOnly
                  ? "Cari entri dengan Event ID."
                  : "Klik Search untuk memuat audit events. Event ID bersifat opsional."
            }
            columns={[
              { key: "type", label: "Type" },
              {
                key: "name",
                label: "Name",
                render: (row) => (
                  <button
                    className="ops-cell-button"
                    onClick={() => setSelection(row.eventId)}
                  >
                    {row.name}
                  </button>
                ),
              },
              { key: "timeStamp", label: "Timestamp", render: auditTimestamp },
              { key: "user", label: "User" },
              { key: "participant", label: "Participant" },
            ]}
          />
        </div>
        <header className="ops-split-heading">
          <h2>Event entries</h2>
          <span>
            {selected
              ? entryBusy
                ? "Memuat entries…"
                : entriesLoaded
                  ? `${entries.length} / ${rawEntries.length} entries`
                  : "Entries belum dimuat"
              : "Pilih event"}
          </span>
        </header>
        {entryError && (
          <ErrorBox
            error={entryError}
            retry={() => setEntryRetry((value) => value + 1)}
          />
        )}
        {selected && !entryBusy && !entryError && !entriesLoaded && (
          <Button onClick={() => setEntryRetry((value) => value + 1)}>
            Muat entries
          </Button>
        )}
        {selected && (
          <p className="ops-selection-id">
            Event ID · <code>{selected.eventId}</code>
          </p>
        )}
        <DataTable
          caption="Audit event entries"
          rows={entries}
          rowKey={(row) => row.entryId ?? rawEntries.indexOf(row)}
          onRowOpen={showEntry}
          empty={
            entryBusy
              ? "Memuat entries…"
              : entryError
                ? "Entries gagal dimuat. Silakan coba kembali."
                : selected && !entriesLoaded
                  ? "Pengambilan entries belum selesai atau dihentikan."
                  : selected
                    ? "Server merespons sukses dengan 0 entry untuk filter/event ini."
                    : "Pilih event untuk melihat entries."
          }
          columns={[
            {
              key: "name",
              label: "Name",
              render: (row) => (
                <button
                  className="ops-cell-button"
                  onClick={() => showEntry(row)}
                >
                  {row.name || row.message || "Detail"}
                </button>
              ),
            },
            { key: "timeStamp", label: "Timestamp", render: auditTimestamp },
            {
              key: "businessIdentifier",
              label: "Business ID",
              render: (row) => row.businessIdentifier ?? row.businessId,
            },
            {
              key: "entityName",
              label: "Entity type",
              render: (row) => row.entityName ?? row.entityType,
            },
            { key: "version", label: "Version", render: auditVersion },
            {
              key: "data",
              label: "Data",
              render: (row) =>
                row.data != null && (
                  <Button onClick={() => showEntry(row)}>Lihat data</Button>
                ),
            },
          ]}
        />
        {selected && (
          <div className="ops-raw">
            <Details value={rawEntries} />
          </div>
        )}
      </section>
    </div>
  );
}
