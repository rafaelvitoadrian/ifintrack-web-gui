import React, {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { fmtMoney } from "../utils/format.js";
import { CFG } from "../services/config.js";
import { Icon } from "./Icon.jsx";
import { DateInput } from "./DateInput.jsx";
import { useApp } from "../store/AppProvider.jsx";
import { errorText } from "../utils/errors.js";
import { ErrorBoundary } from "./ErrorBoundary.jsx";

export const visibleDataKey = (key) =>
  CFG.development ||
  !/(^id$|^_?id[A-Z_]|Id$|^ident|Ident$|eventId$)/i.test(key);

export function Button({
  children,
  variant = "",
  className = "",
  icon,
  permission,
  access = "view",
  ...props
}) {
  const app = useApp();
  if (permission && !app?.can(permission, access)) return null;
  const classes = [
    "button",
    variant,
    icon && !children && "icon-button",
    className,
  ];
  return (
    <button
      type="button"
      className={classes.filter(Boolean).join(" ")}
      {...props}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}
export function RefreshButton({ label = "Muat ulang", ...props }) {
  return <Button icon="refresh" aria-label={label} title={label} {...props} />;
}
/** Opens the record it names; in a narrow list the whole row is the target. */
export function RowLink({ children, ...props }) {
  return (
    <button type="button" className="row-link" {...props}>
      {children}
    </button>
  );
}
export function Panel({ title, actions, children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      <header className="panel-head">
        <h2>{title}</h2>
        <div className="actions">{actions}</div>
      </header>
      {children}
    </section>
  );
}
export function PageHeader({ title, subtitle, children }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {children && <div className="actions">{children}</div>}
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}
export function Notice({ children, tone = "info" }) {
  return <div className={`notice ${tone}`}>{children}</div>;
}
export function ErrorBox({ error, retry }) {
  return (
    <div className="notice danger error-box" role="alert">
      <strong>
        {CFG.development && error?.status ? `HTTP ${error.status} · ` : ""}
        {errorText(error)}
      </strong>
      {error?.hint && <p>{error.hint}</p>}
      {CFG.development && error?.detail && <p>{error.detail}</p>}
      {!CFG.development && error?.status >= 500 && (
        <small>Kode untuk pengelola: {error.status}</small>
      )}
      {CFG.development && error?.body && (
        <details>
          <summary>Detail respons</summary>
          <Json value={error.body} />
        </details>
      )}
      {retry && <Button onClick={retry}>Coba lagi</Button>}
    </div>
  );
}
export function Resource({ resource, children }) {
  if (resource.loading)
    return (
      <div role="status" className="empty loading-data">
        <Icon name="refresh" size={18} />
        Memuat data…
      </div>
    );
  if (resource.error)
    return <ErrorBox error={resource.error} retry={resource.reload} />;
  return children;
}
/** Previous / next for lists the server splits into pages. */
export function Pager({ page, pages, onPage, busy }) {
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Halaman daftar">
      <Button disabled={page <= 1 || busy} onClick={() => onPage(page - 1)}>
        Sebelumnya
      </Button>
      <span role="status">
        Halaman {page} dari {pages}
      </span>
      <Button disabled={page >= pages || busy} onClick={() => onPage(page + 1)}>
        Berikutnya
      </Button>
    </nav>
  );
}
export function Empty({ children = "Belum ada data." }) {
  return (
    <div className="empty">
      <Icon name="search" size={22} />
      {children}
    </div>
  );
}
export function Money({ value, direction, signed = false }) {
  const income = direction === 1 || (direction == null && Number(value) >= 0);
  return (
    <span
      className={`money ${signed || direction ? (income ? "positive" : "negative") : ""}`}
    >
      {signed || direction ? (income ? "+" : "−") : ""}
      {fmtMoney(signed || direction ? Math.abs(Number(value || 0)) : value)}
    </span>
  );
}
export function Direction({ value, transfer }) {
  if (transfer)
    return (
      <span>
        {Number(value) === 1 ? "+ Transfer masuk" : "− Transfer keluar"}
      </span>
    );
  return (
    <span className={Number(value) === 1 ? "positive" : "negative"}>
      {Number(value) === 1
        ? "+ Pemasukan"
        : Number(value) === 2
          ? "− Pengeluaran"
          : "Tidak diketahui"}
    </span>
  );
}
export function Json({ value }) {
  if (!CFG.development) return null;
  return (
    <pre className="json">
      {JSON.stringify(
        value,
        (_, item) => (typeof item === "bigint" ? String(item) : item),
        2,
      )}
    </pre>
  );
}
export function Details({ value }) {
  if (!CFG.development) return null;
  return (
    <details>
      <summary>Raw JSON</summary>
      <Json value={value} />
    </details>
  );
}
export function KeyValues({ entries }) {
  return (
    <dl className="key-values">
      {entries
        .filter((entry) => entry && visibleDataKey(entry[0]))
        .map(([key, value]) => (
          <React.Fragment key={key}>
            <dt>{key}</dt>
            <dd>{value ?? ""}</dd>
          </React.Fragment>
        ))}
    </dl>
  );
}
export function CopyButton({ value, children = "Salin" }) {
  const [status, setStatus] = useState("");
  return (
    <>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(String(value ?? ""));
            setStatus("Disalin");
          } catch {
            setStatus("Gagal menyalin");
          }
        }}
      >
        {children}
      </Button>
      <span role="status">{status}</span>
    </>
  );
}
export function DataTable({
  columns,
  rows = [],
  rowKey = (row) => row.id ?? row.eventId ?? row.month ?? row.name,
  sort,
  onSort,
  empty,
  caption,
  selectedRowKey,
  onRowSelect,
  onRowOpen,
}) {
  const rowRefs = useRef(new Map());
  const hasSelectedRow =
    selectedRowKey != null &&
    rows.some((row) => rowKey(row) === selectedRowKey);
  function rowKeydown(event, row, index) {
    if (event.target !== event.currentTarget) return;
    const move =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (move || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next =
        event.key === "Home"
          ? rows[0]
          : event.key === "End"
            ? rows.at(-1)
            : rows[Math.max(0, Math.min(rows.length - 1, index + move))];
      if (next) {
        onRowSelect?.(next);
        rowRefs.current.get(rowKey(next))?.focus();
      }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowSelect?.(row);
      if (event.key === "Enter") onRowOpen?.(row);
    }
  }
  return (
    <div
      className="table-scroll"
      tabIndex={0}
      aria-label={caption || "Tabel data"}
    >
      <table>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns
              .filter((column) => visibleDataKey(column.key))
              .map((column) => (
                <th
                  key={column.key}
                  className={[column.numeric ? "numeric" : "", column.className]
                    .filter(Boolean)
                    .join(" ")}
                  aria-sort={
                    onSort && column.sortKey
                      ? sort?.key === column.sortKey
                        ? sort.dir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                      : undefined
                  }
                >
                  {onSort && column.sortKey ? (
                    <button
                      onClick={() =>
                        onSort({
                          key: column.sortKey,
                          dir:
                            sort?.key === column.sortKey && sort.dir === "asc"
                              ? "desc"
                              : "asc",
                        })
                      }
                    >
                      {column.label}{" "}
                      {sort?.key === column.sortKey
                        ? sort.dir === "asc"
                          ? "↑"
                          : "↓"
                        : "↕"}
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
          </tr>
          {columns.some((column) => column.filter) && (
            <tr className="ops-column-filters">
              {columns
                .filter((column) => visibleDataKey(column.key))
                .map((column) => (
                  <th key={column.key}>{column.filter || null}</th>
                ))}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={rowKey(row)}
              ref={(element) => {
                if (element) rowRefs.current.set(rowKey(row), element);
                else rowRefs.current.delete(rowKey(row));
              }}
              tabIndex={
                onRowSelect
                  ? hasSelectedRow
                    ? rowKey(row) === selectedRowKey
                      ? 0
                      : -1
                    : index === 0
                      ? 0
                      : -1
                  : undefined
              }
              onKeyDown={
                onRowSelect
                  ? (event) => rowKeydown(event, row, index)
                  : undefined
              }
              aria-selected={
                onRowSelect ? rowKey(row) === selectedRowKey : undefined
              }
              onClick={onRowSelect ? () => onRowSelect(row) : undefined}
              onDoubleClick={onRowOpen ? () => onRowOpen(row) : undefined}
            >
              {columns
                .filter((column) => visibleDataKey(column.key))
                .map((column) => (
                  <td
                    key={column.key}
                    data-field={column.key}
                    data-label={
                      typeof column.label === "string"
                        ? column.label
                        : undefined
                    }
                    className={[
                      column.numeric ? "numeric" : "",
                      column.className,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {column.render
                      ? column.render(row)
                      : row[column.key] == null
                        ? ""
                        : typeof row[column.key] === "object"
                          ? CFG.development
                            ? JSON.stringify(row[column.key])
                            : (row[column.key]?.name ??
                              row[column.key]?.displayName ??
                              "—")
                          : row[column.key]}
                  </td>
                ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty>{empty || "Belum ada data."}</Empty>}
    </div>
  );
}

const DialogContext = createContext(null);
const BusyContext = createContext(null);
export const useDialogBusy = () => useContext(BusyContext);
export const useDialogs = () => useContext(DialogContext);
export function DialogProvider({ children }) {
  const [dialogs, setDialogs] = useState([]);
  const open = (spec) => {
    const id = crypto.randomUUID();
    const close = () =>
      setDialogs((previous) => previous.filter((dialog) => dialog.id !== id));
    setDialogs((previous) => [...previous, { ...spec, id, close }]);
    return close;
  };
  const confirm = (spec) =>
    new Promise((resolve) => {
      let done = false;
      const finish = (result) => {
        if (!done) {
          done = true;
          resolve(result);
        }
      };
      const close = open({
        title: spec.title || "Konfirmasi",
        onClose: () => finish(false),
        render: () => (
          <>
            <Notice tone={spec.danger ? "warn" : "info"}>{spec.message}</Notice>
            {spec.detail && <p>{spec.detail}</p>}
            <div className="form-actions">
              <Button
                onClick={() => {
                  finish(false);
                  close();
                }}
              >
                Batal
              </Button>
              <Button
                variant={spec.danger ? "danger" : "primary"}
                onClick={() => {
                  finish(true);
                  close();
                }}
              >
                {spec.confirmLabel || "Ya, lanjutkan"}
              </Button>
            </div>
          </>
        ),
      });
    });
  const form = (spec) =>
    open({
      title: spec.title,
      render: (close) => (
        <Form
          {...spec}
          onSubmit={async (values) => {
            const result = await spec.onSubmit(values);
            if (result !== false) close();
          }}
          onCancel={close}
        />
      ),
    });
  return (
    <DialogContext.Provider value={{ open, confirm, form }}>
      {children}
      {dialogs.map((dialog) => (
        <Dialog
          key={dialog.id}
          title={dialog.title}
          onClose={() => {
            dialog.onClose?.();
            dialog.close();
          }}
        >
          <ErrorBoundary title="Isi dialog gagal ditampilkan">
            <DialogContent dialog={dialog} />
          </ErrorBoundary>
        </Dialog>
      ))}
    </DialogContext.Provider>
  );
}
/** Rendered by a component of its own, so that the boundary above can catch it. */
const DialogContent = ({ dialog }) =>
  dialog.render ? dialog.render(dialog.close) : dialog.children;
function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    // Native dialog supplies focus containment, Escape and focus restoration.
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="panel-head">
        <h2 id={titleId}>{title}</h2>
        <Button disabled={busy} aria-label="Tutup dialog" onClick={onClose}>
          <Icon name="close" size={18} />
        </Button>
      </header>
      <div className="dialog-body">
        <BusyContext.Provider value={setBusy}>{children}</BusyContext.Provider>
      </div>
    </dialog>
  );
}
export function Field({ label, error, help, children, className = "" }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {React.cloneElement(children, {
        id,
        "aria-invalid": !!error,
        "aria-describedby": error || help ? `${id}-help` : undefined,
      })}
      {(error || help) && (
        <small id={`${id}-help`} className={error ? "negative" : "muted"}>
          {error || help}
        </small>
      )}
    </div>
  );
}
export function Form({
  fields,
  permission,
  onSubmit,
  onCancel,
  note,
  submitLabel = "Simpan",
  initial = {},
}) {
  const app = useApp();
  const allowed = !permission || app?.can(permission, "initiate");
  const setDialogBusy = useContext(BusyContext);
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      fields.map((field) => [
        field.name,
        initial[field.name] ?? field.value ?? "",
      ]),
    ),
  );
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submit = async (event) => {
    event.preventDefault();
    if (!allowed) return;
    if (lock.current) return;
    const nextErrors = {};
    const collected = { ...values };
    fields.forEach((field) => {
      const value = values[field.name];
      if (field.required && !String(value ?? "").trim())
        nextErrors[field.name] = `${field.label} wajib diisi.`;
      if (field.type === "number" && value !== "") {
        const number = Number(value);
        if (
          !Number.isFinite(number) ||
          (field.min != null && number < field.min) ||
          (field.max != null && number > field.max) ||
          (field.step === 1 && !Number.isInteger(number))
        )
          nextErrors[field.name] = "Masukkan angka valid sesuai batas field.";
        collected[field.name] = number;
      }
      if (
        field.type === "datetime-local" &&
        value &&
        Number.isNaN(new Date(value).getTime())
      )
        nextErrors[field.name] = "Tanggal tidak valid.";
    });
    setErrors(nextErrors);
    setFailure(null);
    if (Object.keys(nextErrors).length) return;
    lock.current = true;
    setBusy(true);
    setDialogBusy?.(true);
    try {
      await onSubmit(collected);
    } catch (error) {
      setFailure(error);
    } finally {
      lock.current = false;
      setBusy(false);
      setDialogBusy?.(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="stack">
      {note && <Notice tone="warn">{note}</Notice>}
      <fieldset disabled={busy || !allowed} className="form-grid">
        {fields.map((field) => (
          <Field
            key={field.name}
            className={field.type === "textarea" ? "field-wide" : ""}
            label={field.label}
            error={errors[field.name]}
            help={
              field.help ||
              (field.readonly ? "Nilai ini tidak dapat diubah." : undefined)
            }
          >
            {field.type === "static" ? (
              <output>{values[field.name]}</output>
            ) : field.type === "select" ? (
              <select
                value={values[field.name]}
                required={field.required}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    [field.name]: event.target.value,
                  }))
                }
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.type === "textarea" ? (
              <textarea
                rows={field.rows || 3}
                value={values[field.name]}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    [field.name]: event.target.value,
                  }))
                }
              />
            ) : ["date", "datetime-local"].includes(field.type) ? (
              <DateInput
                type={field.type}
                label={field.label}
                value={values[field.name]}
                min={field.min}
                max={field.max}
                step={field.step}
                required={field.required}
                readOnly={field.readonly}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    [field.name]: event.target.value,
                  }))
                }
              />
            ) : (
              <input
                type={field.type || "text"}
                value={values[field.name]}
                required={field.required}
                readOnly={field.readonly}
                min={field.min}
                max={field.max}
                step={field.step}
                placeholder={field.placeholder}
                autoComplete={field.autocomplete}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    [field.name]: event.target.value,
                  }))
                }
              />
            )}
          </Field>
        ))}
      </fieldset>
      {failure && <ErrorBox error={failure} />}
      <div className="form-actions">
        {onCancel && (
          <Button disabled={busy} onClick={onCancel}>
            Batal
          </Button>
        )}
        <Button
          permission={permission}
          access="initiate"
          type="submit"
          variant="primary"
          disabled={busy}
        >
          {busy ? "Menyimpan… mohon tunggu" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
