import React, { useEffect, useRef, useState } from "react";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { normalizeHost } from "../store/session.js";
import { useResource } from "../hooks/useResource.js";
import {
  applyBusinessServiceFilter,
  dashDate,
  fmtClientTime,
  fmtServerTime,
  sortRows,
} from "../utils/schedule.js";
import { toDateTimeLocal } from "../utils/format.js";
import {
  Button,
  DataTable,
  Details,
  ErrorBox,
  Field,
  Form,
  Notice,
  PageHeader,
  Panel,
  Resource,
  useDialogs,
} from "../components/ui.jsx";
import { DateInput } from "../components/DateInput.jsx";
import {
  MultiFilter,
  PropertyTable,
  RowMenu,
} from "../components/OperationalUI.jsx";
import { ScheduleTimeline } from "../components/ScheduleTimeline.jsx";

const DS = CFG.dailySchedule;
const defaultFilter = () => ({
  day: dashDate(DS.scheduleDay),
  statuses: DS.statuses.filter((item) => item.def).map((item) => item.value),
  businessService: String(DS.businessServiceId),
  maxItems: DS.maxItems,
});
export default function DailySchedule() {
  const { session, updateSession, notify } = useApp();
  const [connectionOpen, setConnectionOpen] = useState(false);
  const gate = useResource(
    (signal) => API.pingDailySchedule({ signal }),
    [session.dailyScheduleHost, session.host, session.token],
  );
  return (
    <div className="operations-page schedule-workspace">
      <PageHeader
        title="Daily Schedule"
        subtitle="Pantau jadwal, status, dan ketergantungan antarproses."
      >
        <Button
          aria-expanded={connectionOpen}
          onClick={() => setConnectionOpen(!connectionOpen)}
        >
          Koneksi service
        </Button>
        <Button disabled={gate.loading} onClick={gate.reload}>
          Periksa ulang
        </Button>
      </PageHeader>
      {connectionOpen && (
        <Panel title="Koneksi service">
          <div className="panel-body">
            {DS.session ? <p>Server jadwal dikelola oleh administrator. Sesi iFinTrack digunakan untuk mengakses jadwal.</p> : <Form
              permission="dailyschedule"
              fields={[
                {
                  name: "host",
                  label: "Host Daily Schedule",
                  value: session.dailyScheduleHost,
                  required: true,
                },
              ]}
              submitLabel="Simpan dan periksa"
              onSubmit={async (values) => {
                updateSession({
                  dailyScheduleHost: normalizeHost(values.host, DS.defaultHost),
                });
                gate.reload();
                notify("Host jadwal disimpan.");
              }}
            />}
          </div>
        </Panel>
      )}
      {gate.error ? (
        <Panel title="Layanan jadwal belum terhubung">
          <div className="panel-body stack">
            <p>
              {gate.error.status === 403
                ? "Situs ini belum diizinkan menghubungi alamat layanan jadwal."
                : gate.error.status === 404
                  ? "Alamat itu merespons, tetapi tidak menyediakan layanan jadwal."
                  : "Layanan jadwal tidak merespons di alamat yang dipakai saat ini."}{" "}
              Halaman ini aktif kembali setelah layanannya tersedia. Menu lain
              tidak terpengaruh.
            </p>
            <p className="muted">
              Untuk pengelola situs: jalankan layanan Daily Schedule, isi
              alamatnya di variabel <code>AKUN_DAILY_SCHEDULE_HOST</code>, lalu
              pasang ulang situs.
            </p>
            {CFG.development && <ErrorBox error={gate.error} />}
          </div>
        </Panel>
      ) : (
        <Resource resource={gate}>
          {gate.data && (
            <ScheduleWorkspace
              key={`${session.dailyScheduleHost}:${session.host}`}
              ping={gate.data}
            />
          )}
        </Resource>
      )}
    </div>
  );
}
function ScheduleWorkspace({ ping }) {
  const [showFilters, setShowFilters] = useState(true);
  const { notify, can } = useApp();
  const dialogs = useDialogs();
  const metadata = useResource(async (signal) => {
    const results = await Promise.allSettled([
      API.listBusinessServices({ signal }),
      API.listDailyScheduleEventActions({ signal }),
    ]);
    return {
      services: results[0].status === "fulfilled" ? results[0].value : [],
      actions: results[1].status === "fulfilled" ? results[1].value : [],
      errors: results
        .filter((result) => result.status === "rejected")
        .map((result) => result.reason.message),
    };
  }, []);
  const [filter, setFilter] = useState(defaultFilter);
  const [applied, setApplied] = useState(defaultFilter);
  const [error, setError] = useState("");
  const [sort, setSort] = useState({ key: "scheduled_time", dir: "asc" });
  const [busyId, setBusyId] = useState(null);
  const [metadataReady, setMetadataReady] = useState(false);
  const [gantt, setGantt] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [loadMs, setLoadMs] = useState(null);
  const [columnFilters, setColumnFilters] = useState({});
  const [details, setDetails] = useState({});
  const request = useRef(null);
  const detailRequest = useRef(false);
  useEffect(() => {
    if (!metadata.data) return;
    const services = metadata.data.services;
    const match = DS.session ? services[0] :
      services.find(
        (item) => String(item.id) === String(DS.businessServiceId),
      ) ||
      services.find((item) =>
        String(item.displayName || item.name || "")
          .toLowerCase()
          .includes(DS.businessService.toLowerCase()),
      ) ||
      services[0];
    const businessService = String(match?.id ?? DS.businessServiceId);
    const day = match?.operatingDay || dashDate(DS.scheduleDay);
    setFilter((previous) => ({ ...previous, businessService, day }));
    setApplied((previous) => ({ ...previous, businessService, day }));
    setMetadataReady(true);
  }, [metadata.data]);
  const resource = useResource(
    async (signal) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) controller.abort();
      request.current = controller;
      setStopped(false);
      const started = performance.now();
      try {
        return await API.listScheduledEvents(
          {
            scheduleDay: applied.day,
            statuses: applied.statuses,
            businessService: applied.businessService,
            batch: DS.batch,
            maxItems: applied.maxItems,
          },
          { signal: controller.signal },
        );
      } finally {
        signal.removeEventListener("abort", abort);
        if (request.current === controller) request.current = null;
        if (!controller.signal.aborted)
          setLoadMs(Math.round(performance.now() - started));
      }
    },
    [applied],
    metadataReady && !cleared && !!applied.businessService,
  );
  const [refreshUntil, setRefreshUntil] = useState(0);
  useEffect(() => {
    if (!DS.session || resource.loading || refreshUntil <= Date.now()) return;
    const timer = setTimeout(resource.reload, 1250);
    return () => clearTimeout(timer);
  }, [refreshUntil, resource.loading, resource.reload]);
  const all = resource.data || [];
  const visible = sortRows(
    applyBusinessServiceFilter(all, applied.businessService).visible.filter(
      (row) =>
        Object.entries(columnFilters).every(([key, value]) => {
          const text =
            key === "scheduled_time"
              ? fmtClientTime(row[key])
              : key === "scheduleddatetime"
                ? fmtServerTime(row[key])
                : row[key];
          return (
            !value ||
            String(
              key === "hasdependencies" && text != null && text !== ""
                ? ["1", "true"].includes(String(text).toLowerCase())
                  ? "1"
                  : "0"
                : (text ?? ""),
            )
              .toLowerCase()
              .includes(value.toLowerCase())
          );
        }),
    ),
    sort,
  );
  const services = metadata.data?.services || [];
  const update = (patch) =>
    setFilter((previous) => ({ ...previous, ...patch }));
  async function detail(row) {
    if (detailRequest.current) return;
    detailRequest.current = true;
    let event;
    try {
      event = await API.getDailyScheduleEvent(row.id);
      setDetails((previous) => ({ ...previous, [row.id]: event }));
    } catch (failure) {
      notify(failure.message, "danger");
      return;
    } finally {
      detailRequest.current = false;
    }
    const service = services.find(
      (item) => String(item.id) === String(row.business_service),
    );
    const action = metadata.data?.actions.find(
      (item) =>
        String(item.beanName || "").toLowerCase() ===
        String(row.eventactionbean || "").toLowerCase(),
    );
    dialogs.open({
      title: `Scheduled event · ${row.name || event.name || "Event"}`,
      children: (
        <div className="stack">
          <PropertyTable
            sections={[
              {
                title: "Details",
                entries: [
                  ["Name", event.name || row.name],
                  ["Schedule", row.scheduleday || applied.day],
                  [
                    "Scheduled on",
                    fmtClientTime(event.scheduledTime || row.scheduled_time),
                  ],
                  ["Status", event.status?.name || event.status || row.status],
                  ["Business Service", service?.displayName || service?.name],
                  [
                    "Hidden",
                    event.hidden == null ? "" : event.hidden ? "Yes" : "No",
                  ],
                  [
                    "Action",
                    event.eventAction?.name ||
                      event.eventAction?.displayName ||
                      row.eventaction ||
                      action?.name,
                  ],
                  [
                    "Timeout (seconds)",
                    event.timeoutSeconds ??
                      event.timeout ??
                      event.eventAction?.timeout ??
                      action?.timeout,
                  ],
                  [
                    "Non transactional",
                    (event.nonTransactional ??
                      event.eventAction?.nonTransactional ??
                      action?.nonTransactional) == null
                      ? ""
                      : (event.nonTransactional ??
                          event.eventAction?.nonTransactional ??
                          action?.nonTransactional)
                        ? "Yes"
                        : "No",
                  ],
                ],
              },
              {
                title: "Dependencies",
                entries:
                  Array.isArray(event.dependencies) && event.dependencies.length
                    ? event.dependencies.map((dependency) => [
                        dependency?.name ||
                          dependency?.scheduledEvent?.name ||
                          dependency?.event?.name ||
                          `Event ${dependency?.id ?? dependency}`,
                        "",
                      ])
                    : [
                        [
                          "Dependencies",
                          !Array.isArray(event.dependencies) &&
                          ["1", "true"].includes(
                            String(row.hasdependencies).toLowerCase(),
                          )
                            ? "Relasi dependency tidak disertakan dalam respons detail."
                            : "Tidak ada dependency.",
                        ],
                      ],
              },
            ]}
          />
          <Details value={event} />
        </div>
      ),
    });
  }
  async function run(row, operation) {
    if (
      !can(
        "dailyschedule",
        operation === "FORCED_TRIGGER" ? "approve" : "initiate",
      )
    )
      return;
    if (busyId != null) return;
    setBusyId(row.id);
    try {
      const event = await API.getDailyScheduleEvent(row.id);
      if (operation === "REPEAT") {
        dialogs.form({
          permission: "dailyschedule",
          title: `Repeat: ${event.name || row.name}`,
          note: `Event #${row.id} akan dijadwalkan ulang. Waktu lokal dikirim sebagai ISO UTC.`,
          submitLabel: "Jadwalkan ulang",
          fields: [
            {
              name: "scheduledTime",
              label: "Waktu pengulangan",
              type: "datetime-local",
              required: true,
              value: toDateTimeLocal(new Date(Date.now() + 300000)),
            },
          ],
          onSubmit: async (values) => {
            await API.triggerDailyScheduleEvent(
              {
                ...event,
                operationType: null,
                scheduledTime: new Date(values.scheduledTime).toISOString(),
              },
              "REPEAT",
            );
            resource.reload();
            setRefreshUntil(Date.now() + 5000);
            notify("Repeat berhasil dikirim.");
          },
        });
      } else if (
        await dialogs.confirm({
          title:
            operation === "FORCED_TRIGGER"
              ? "Force run event"
              : "Trigger event",
          message: `Jalankan ${event.name || row.name} (ID ${row.id}) sekarang?`,
          detail:
            operation === "FORCED_TRIGGER"
              ? "Force run dapat menjalankan event meskipun dependency belum terpenuhi."
              : "Aksi menjalankan event pada service Daily Schedule.",
          danger: operation === "FORCED_TRIGGER",
        })
      ) {
        await API.triggerDailyScheduleEvent(
          { ...event, operationType: operation },
          operation,
        );
        resource.reload();
        setRefreshUntil(Date.now() + 5000);
        notify("Aksi event berhasil dikirim.");
      }
    } catch (failure) {
      notify(failure.message, "danger");
    } finally {
      setBusyId(null);
    }
  }
  const filterCell = (key, label) => (
    <input
      aria-label={`Filter ${label}`}
      value={columnFilters[key] || ""}
      placeholder="Filter…"
      onChange={(event) =>
        setColumnFilters((previous) => ({
          ...previous,
          [key]: event.target.value,
        }))
      }
    />
  );
  const table = (
    <DataTable
      caption="Scheduled events"
      rows={visible}
      sort={sort}
      onSort={setSort}
      onRowOpen={detail}
      columns={[
        {
          key: "scheduled_time",
          label: "Scheduled time (client)",
          sortKey: "scheduled_time",
          render: (row) => fmtClientTime(row.scheduled_time),
          filter: filterCell("scheduled_time", "client time"),
        },
        {
          key: "scheduleddatetime",
          label: "Scheduled time (server)",
          sortKey: "scheduleddatetime",
          render: (row) => fmtServerTime(row.scheduleddatetime),
          filter: filterCell("scheduleddatetime", "server time"),
        },
        {
          key: "status",
          label: "Status",
          sortKey: "status",
          filter: filterCell("status", "status"),
          render: (row) => (
            <span
              className={
                row.status === "DONE"
                  ? "positive"
                  : row.status === "FAILED"
                    ? "negative"
                    : "amber"
              }
            >
              {row.status}
            </span>
          ),
        },
        {
          key: "name",
          label: "Name",
          sortKey: "name",
          filter: filterCell("name", "name"),
          render: (row) => (
            <button className="ops-cell-button" onClick={() => detail(row)}>
              {row.name}
            </button>
          ),
        },
        {
          key: "eventaction",
          label: "Event action",
          sortKey: "eventaction",
          filter: filterCell("eventaction", "event action"),
        },
        {
          key: "hasdependencies",
          label: "Depends on event",
          sortKey: "hasdependencies",
          render: (row) => (
            <input
              type="checkbox"
              checked={["1", "true"].includes(
                String(row.hasdependencies).toLowerCase(),
              )}
              disabled
              aria-label={`Dependency ${row.name}`}
            />
          ),
          filter: (
            <select
              aria-label="Filter dependency"
              value={columnFilters.hasdependencies || ""}
              onChange={(event) =>
                setColumnFilters((previous) => ({
                  ...previous,
                  hasdependencies: event.target.value,
                }))
              }
            >
              <option value="">Semua</option>
              <option value="1">Ya</option>
              <option value="0">Tidak</option>
            </select>
          ),
        },
        {
          key: "actions",
          label: "Aksi",
          render: (row) => (
            <RowMenu
              label={`Aksi event ${row.name}`}
              disabled={busyId != null}
              items={[
                { label: "Details…", onSelect: () => detail(row) },
                can("dailyschedule", "initiate") &&
                  String(row.status).toUpperCase() === "AWAITING_TRIGGER" && {
                    label: "Trigger",
                    onSelect: () => run(row, "TRIGGER"),
                  },
                can("dailyschedule", "approve") &&
                  ["AWAITING_TRIGGER", "PENDING_DEPENDENCIES"].includes(String(row.status).toUpperCase()) && {
                    label: "Force run",
                    danger: true,
                    onSelect: () => run(row, "FORCED_TRIGGER"),
                  },
                can("dailyschedule", "initiate") &&
                  ["DONE", "FAILED"].includes(String(row.status).toUpperCase()) && {
                    label: "Repeat",
                    onSelect: () => run(row, "REPEAT"),
                  },
                {
                  label: "Copy",
                  onSelect: async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `${row.name}\t${row.status}\t${fmtClientTime(row.scheduled_time)}`,
                      );
                      notify("Event disalin.");
                    } catch {
                      notify("Event gagal disalin.", "danger");
                    }
                  },
                },
              ]}
            />
          ),
        },
      ]}
    />
  );
  return (
    <>
      <Panel
        title="Filter jadwal"
        className="ops-query-panel"
        actions={
          <>
            <span className="positive">Terhubung · {ping.ms} ms</span>
            <Button
              className="filter-toggle"
              aria-expanded={showFilters}
              aria-controls="search-filters"
              onClick={() => setShowFilters(!showFilters)}
            >
              {showFilters ? "Sembunyikan filter" : "Tampilkan filter"}
            </Button>
          </>
        }
      >
        <form
          id="search-filters"
          hidden={!showFilters}
          className="ops-query"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              !filter.day ||
              !filter.statuses.length ||
              !filter.businessService ||
              !Number.isInteger(Number(filter.maxItems)) ||
              Number(filter.maxItems) < 1
            ) {
              setError(
                "Pilih tanggal, minimal satu status, satu business service, dan maksimum item berupa bilangan bulat positif.",
              );
              return;
            }
            setError("");
            setStopped(false);
            setCleared(false);
            setApplied({ ...filter });
          }}
        >
          <div className="ops-schedule-filters">
            <Field label="Business service">
              <select
                value={filter.businessService}
                onChange={(event) =>
                  update({ businessService: event.target.value, day: services.find(item => String(item.id) === event.target.value)?.operatingDay || filter.day })
                }
              >
                {DS.session && services.length === 0 && <option value="">Tidak ada layanan yang dapat diakses</option>}
                {!DS.session && !services.some(
                  (item) => String(item.id) === String(DS.businessServiceId),
                ) && (
                  <option value={DS.businessServiceId}>
                    Core CSD service (default)
                  </option>
                )}
                {services.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName || item.name || item.id}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Schedule date">
              <DateInput
                label="Tanggal jadwal"
                type="date"
                value={filter.day}
                onChange={(event) => update({ day: event.target.value })}
              />
            </Field>
            <MultiFilter
              label="Status"
              options={DS.statuses}
              values={filter.statuses}
              emptyLabel="Pilih status"
              onChange={(statuses) => update({ statuses })}
            />
            <Field label="Maksimum item">
              <input
                type="number"
                min="1"
                step="1"
                value={filter.maxItems}
                onChange={(event) => update({ maxItems: event.target.value })}
              />
            </Field>
          </div>
          <label className="check ops-gantt-toggle">
            <input
              type="checkbox"
              checked={gantt}
              onChange={(event) => setGantt(event.target.checked)}
            />
            Gantt chart
          </label>
          {error && (
            <p className="negative" role="alert">
              {error}
            </p>
          )}
          <div className="ops-commandbar">
            <div className="actions">
              <Button
                type="submit"
                variant="primary"
                disabled={resource.loading || !metadataReady}
              >
                Cari
              </Button>
              <Button
                disabled={!resource.loading}
                onClick={() => {
                  setStopped(true);
                  request.current?.abort();
                }}
              >
                Hentikan
              </Button>
              <Button
                onClick={() => {
                  request.current?.abort();
                  setCleared(true);
                  setStopped(false);
                  setColumnFilters({});
                  setFilter(defaultFilter());
                  setError("");
                }}
              >
                Bersihkan
              </Button>
              <Button
                onClick={() =>
                  dialogs.open({
                    title: "Query · Daily Schedule",
                    children: (
                      <PropertyTable
                        sections={[
                          {
                            title: "Filter aktif",
                            entries: [
                              ["Schedule date", applied.day],
                              [
                                "Business service",
                                services.find(
                                  (item) =>
                                    String(item.id) === applied.businessService,
                                )?.displayName || applied.businessService,
                              ],
                              ["Status", applied.statuses.join(", ")],
                              ["Maksimum item", applied.maxItems],
                              ["Batch", DS.batch],
                            ],
                          },
                        ]}
                      />
                    ),
                  })
                }
              >
                Query…
              </Button>
            </div>
            <span role="status">
              {stopped
                ? "Pencarian dihentikan."
                : resource.loading
                  ? "Memuat event…"
                  : cleared
                    ? "Hasil dibersihkan."
                    : `${all.length} items loaded${loadMs != null ? ` in ${(loadMs / 1000).toFixed(2)} seconds` : ""}`}
            </span>
          </div>
          {metadata.data?.errors.map((message) => (
            <Notice key={message} tone="warn">
              Metadata tidak lengkap: {message}. Filter ID default dan detail
              event tetap tersedia.
            </Notice>
          ))}
        </form>
      </Panel>
      <Panel
        title={`${visible.length} event`}
        className="ops-schedule-results"
        actions={
          <Button
            disabled={resource.loading || cleared}
            onClick={resource.reload}
          >
            Muat ulang
          </Button>
        }
      >
        {visible.length !== all.length && (
          <p className="ops-filter-note">
            {visible.length} dari {all.length} event sesuai business service dan
            filter kolom.
          </p>
        )}
        <Resource
          resource={{
            ...resource,
            error: stopped ? null : resource.error,
            loading: resource.loading && !stopped,
          }}
        >
          {gantt ? (
            <>
              <ScheduleTimeline
                rows={visible}
                details={details}
                onDetail={detail}
              />
              <details className="ops-raw">
                <summary>Tabel event</summary>
                {table}
              </details>
            </>
          ) : (
            table
          )}
          <div className="ops-raw">
            <Details value={all} />
          </div>
        </Resource>
        <footer className="ops-statusbar">
          <span>Schedule date · {applied.day}</span>
          <span>
            Local time zone · {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </span>
        </footer>
      </Panel>
    </>
  );
}
