import React, { useId, useRef, useState } from "react";
import { API } from "../services/api.js";
import { useResource } from "../hooks/useResource.js";
import { useApp } from "../store/AppProvider.jsx";
import { assignedRoles, userMatchesSearch } from "../utils/user-search.js";
import {
  roleId,
  functionId,
  accessLevelId,
  roleFunctionSelection,
  roleMatchesDraft,
} from "../utils/users.js";
import {
  Button,
  DataTable,
  ErrorBox,
  Field,
  Notice,
  PageHeader,
  Panel,
  RefreshButton,
  Resource,
  useDialogBusy,
  useDialogs,
} from "../components/ui.jsx";

function RoleEditor({ role, onSaved, onCancel }) {
  const { can } = useApp();
  const readOnly = !can("userroles", "initiate");
  const editing = !!role;
  const [tab, setTab] = useState("details");
  const id = useId();
  const [values, setValues] = useState(
    role || {
      shortname: "",
      name: "",
      description: "",
      activationStatus: "Active",
      applicableForPOA: false,
    },
  );
  const [selected, setSelected] = useState(() => roleFunctionSelection(role));
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(null);
  const lock = useRef(false);
  const tabRefs = useRef({});
  const setDialogBusy = useDialogBusy();
  const functions = useResource(async (signal) => {
    const [entries, accessLevels] = await Promise.all([
      API.getPermissionFunctions({ signal }),
      API.getAccessLevels({ signal }),
    ]);
    if (
      !accessLevels.some(
        (level) =>
          level.accessLevelName?.toLowerCase() === "view" &&
          accessLevelId(level),
      )
    )
      throw new Error(
        "Level akses View belum tersedia dari API. Periksa data level akses lalu coba lagi.",
      );
    return { entries, accessLevels };
  }, []);
  const entries = functions.data?.entries || [];
  const accessLevels = functions.data?.accessLevels || [];
  const defaultAccess = accessLevelId(
    accessLevels.find(
      (level) => level.accessLevelName?.toLowerCase() === "view",
    ),
  );
  const rows = entries.filter((entry) =>
    `${entry.function?.functionName || ""} ${entry.function?.description || ""}`
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const fnId = functionId;
  const included = (entry) => Object.hasOwn(selected, fnId(entry));
  const change = (field, value) =>
    setValues((previous) => ({ ...previous, [field]: value }));
  async function submit(event) {
    event.preventDefault();
    if (readOnly || lock.current || functions.loading || functions.error)
      return;
    lock.current = true;
    setBusy(true);
    setDialogBusy?.(true);
    setError(null);
    try {
      const chosen = entries
        .filter((entry) => included(entry))
        .map((entry) => ({
          ...entry,
          accessLevel: { identAccessLevel: selected[fnId(entry)] },
        }));
      if (unknown) {
        const matches = (await API.getAllUserRoles()).filter((item) =>
          roleMatchesDraft(item, values, chosen),
        );
        if (matches.length !== 1)
          throw new Error(
            "Hasil penyimpanan role belum sesuai atau belum terkonfirmasi. Verifikasi lagi melalui backend; perubahan tidak dikirim ulang.",
          );
        onSaved(matches[0]);
        return;
      }
      if (!values.shortname.trim() || !values.name.trim()) {
        setTab("details");
        throw new Error("Short name dan nama role wajib diisi.");
      }
      if (chosen.length !== Object.keys(selected).length)
        throw new Error(
          "Ada function role yang tidak tersedia di katalog terbaru. Muat ulang role sebelum menyimpan.",
        );
      if (
        chosen.some(
          (entry) =>
            !accessLevels.some(
              (level) => accessLevelId(level) === selected[fnId(entry)],
            ),
        )
      ) {
        setTab("content");
        throw new Error(
          "Pilih level akses yang tersedia dari API untuk setiap function yang dicentang.",
        );
      }
      if (!chosen.length && !editing) {
        setTab("content");
        throw new Error("Pilih sedikitnya satu function pada Role content.");
      }
      try {
        const created = await (
          editing ? API.updateUserRole : API.createUserRole
        )(values, chosen);
        if (!roleId(created))
          throw new Error(
            "ID role belum diterima; verifikasi hasil sebelum membuat ulang.",
          );
        onSaved(created);
      } catch (failure) {
        if (
          !failure.status ||
          failure.code === "INVALID_API_RESPONSE" ||
          failure.status >= 500 ||
          failure.status === 408
        )
          setUnknown(true);
        throw failure;
      }
    } catch (failure) {
      setError(failure);
    } finally {
      lock.current = false;
      setBusy(false);
      setDialogBusy?.(false);
    }
  }
  return (
    <form className="stack role-editor" onSubmit={submit} noValidate>
      <div role="tablist" aria-label="Bagian user role" className="role-tabs">
        {[
          ["details", "Details"],
          ["content", "Role content"],
        ].map(([key, label]) => (
          <Button
            key={key}
            id={`${id}-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls={`${id}-${key}-panel`}
            tabIndex={tab === key ? 0 : -1}
            ref={(element) => {
              tabRefs.current[key] = element;
            }}
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                return;
              event.preventDefault();
              const next =
                event.key === "Home"
                  ? "details"
                  : event.key === "End"
                    ? "content"
                    : key === "details"
                      ? "content"
                      : "details";
              setTab(next);
              tabRefs.current[next]?.focus();
            }}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      <section
        role="tabpanel"
        id={`${id}-details-panel`}
        aria-labelledby={`${id}-details`}
        hidden={tab !== "details"}
      >
        <fieldset className="form-grid" disabled={readOnly || busy || unknown}>
          {[
            ["shortname", "Short name"],
            ["name", "Nama role"],
          ].map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                value={values[key] || ""}
                required
                onChange={(event) => change(key, event.target.value)}
              />
            </Field>
          ))}
          <Field label="Deskripsi" className="field-wide">
            <textarea
              value={values.description || ""}
              rows={3}
              onChange={(event) => change("description", event.target.value)}
            />
          </Field>
          <Field label="Status role">
            <select
              value={values.activationStatus || "Active"}
              onChange={(event) =>
                change("activationStatus", event.target.value)
              }
            >
              {["Active", "Suspended", "Deactivated"].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={!!values.applicableForPOA}
              onChange={(event) =>
                change("applicableForPOA", event.target.checked)
              }
            />
            Applicable for PoA
          </label>
        </fieldset>
      </section>
      <section
        role="tabpanel"
        id={`${id}-content-panel`}
        aria-labelledby={`${id}-content`}
        hidden={tab !== "content"}
        className="stack"
      >
        <Field label="Cari function">
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </Field>
        <small className="muted">
          {Object.keys(selected).length} dari {entries.length} function dipilih.
          Function yang belum dicentang menampilkan View dan tidak dimasukkan ke
          role.
        </small>
        <Resource resource={functions}>
          <div className="role-permissions">
            <div className="role-permission-head" aria-hidden="true">
              <span>Include</span>
              <span>Function / Description</span>
              <span>Authorization level</span>
            </div>
            <ul className="role-permission-list" aria-label="Role content">
              {rows.map((entry) => (
                <li className="role-permission-row" key={fnId(entry)}>
                  <label className="role-permission-include">
                    <input
                      type="checkbox"
                      aria-label={`Include ${entry.function?.functionName}`}
                      disabled={readOnly || busy || unknown}
                      checked={included(entry)}
                      onChange={(event) =>
                        setSelected((previous) => {
                          const next = { ...previous };
                          if (event.target.checked)
                            next[fnId(entry)] = defaultAccess;
                          else delete next[fnId(entry)];
                          return next;
                        })
                      }
                    />
                    <span className="sr-only">
                      Include {entry.function?.functionName}
                    </span>
                  </label>
                  <div className="role-permission-description">
                    <strong>{entry.function?.functionName}</strong>
                    <p>{entry.function?.description || ""}</p>
                  </div>
                  <div className="role-permission-access">
                    <label htmlFor={`${id}-access-${fnId(entry)}`}>
                      Authorization level
                    </label>
                    <select
                      id={`${id}-access-${fnId(entry)}`}
                      aria-label={`Level akses ${entry.function?.functionName}`}
                      value={
                        included(entry)
                          ? selected[fnId(entry)]
                          : defaultAccess || ""
                      }
                      disabled={readOnly || busy || unknown || !included(entry)}
                      onChange={(event) =>
                        setSelected((previous) => ({
                          ...previous,
                          [fnId(entry)]: Number(event.target.value),
                        }))
                      }
                    >
                      {included(entry) && !selected[fnId(entry)] && (
                        <option value="">Pilih level akses</option>
                      )}
                      {included(entry) &&
                        selected[fnId(entry)] &&
                        !accessLevels.some(
                          (level) =>
                            accessLevelId(level) === selected[fnId(entry)],
                        ) && (
                          <option value={selected[fnId(entry)]}>
                            Level {selected[fnId(entry)]}
                          </option>
                        )}
                      {accessLevels.map((level) => (
                        <option
                          key={accessLevelId(level)}
                          value={accessLevelId(level)}
                        >
                          {level.accessLevelName}
                        </option>
                      ))}
                    </select>
                  </div>
                </li>
              ))}
            </ul>
            {!rows.length && (
              <div className="empty">Tidak ada function yang cocok.</div>
            )}
          </div>
        </Resource>
      </section>
      {error && <ErrorBox error={error} />}
      {unknown && (
        <Notice tone="warn">
          Hasil penyimpanan belum terkonfirmasi. Verifikasi tidak akan mengirim
          ulang role.
        </Notice>
      )}
      <div className="form-actions">
        <Button disabled={busy} onClick={onCancel}>
          Tutup
        </Button>
        <Button
          permission="userroles"
          access="initiate"
          type="submit"
          variant="primary"
          disabled={busy || functions.loading || !!functions.error}
        >
          {busy ? "Memproses…" : unknown ? "Verifikasi role" : "Simpan role"}
        </Button>
      </div>
    </form>
  );
}

export default function UserRoles() {
  const { session, notify, can } = useApp();
  const dialogs = useDialogs();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [searchBy, setSearchBy] = useState("all");
  const [queryBy, setQueryBy] = useState("all");
  const resource = useResource(
    (signal) => API.getAllUserRoles({ signal }),
    [session.host],
  );
  const byUser = !!query && ["username", "email"].includes(queryBy);
  const usersAllowed = can("users");
  const members = useResource(
    (signal) => API.listUsers({ signal }),
    [session.host],
    byUser && usersAllowed,
  );
  const matchingMembers = (members.data || []).filter((user) =>
    userMatchesSearch(user, query, queryBy),
  );
  const matchingRoleIds = new Set(
    matchingMembers.flatMap(assignedRoles).map(roleId).filter(Boolean),
  );
  const assignmentsUnknown = matchingMembers.some(
    (user) => user.permissionProfilesLoaded === false,
  );
  const roles = (resource.data || []).filter((role) =>
    byUser
      ? usersAllowed && matchingRoleIds.has(roleId(role))
      : `${role.shortname || ""} ${role.name || ""} ${queryBy === "all" ? role.description || "" : ""}`
          .toLowerCase()
          .includes(query.toLowerCase()),
  );
  const results = {
    ...resource,
    loading:
      resource.loading ||
      (byUser &&
        usersAllowed &&
        (members.loading || (!members.data && !members.error))),
    error:
      resource.error ||
      (byUser &&
        (!usersAllowed
          ? new Error("Anda tidak memiliki akses pencarian user.")
          : members.error ||
            (assignmentsUnknown
              ? new Error(
                  "Permission profile user belum diterima dari server. Muat ulang data untuk mencari assignment role.",
                )
              : null))),
    reload: () => {
      resource.reload();
      if (byUser) members.reload();
    },
  };
  const open = (role) =>
    dialogs.open({
      title: role
        ? `User role · ${role.shortname || role.name || ""}`
        : "Tambah role",
      render: (close) => (
        <RoleEditor
          role={role}
          onCancel={close}
          onSaved={(created) => {
            setInput(created.shortname);
            setQuery(created.shortname);
            setSearchBy("all");
            setQueryBy("all");
            resource.reload();
            close();
            notify(
              "Role berhasil disimpan. Periksa rincian hak akses sebelum digunakan.",
            );
          }}
        />
      ),
    });
  return (
    <div className="management-page">
      <PageHeader
        title="User Roles"
        subtitle="Tinjau peran dan hak akses untuk setiap fungsi."
      >
        <Button
          permission="userroles"
          access="initiate"
          variant="primary"
          icon="plus"
          onClick={() => open()}
        >
          Tambah role
        </Button>
        <RefreshButton disabled={results.loading} onClick={results.reload} />
      </PageHeader>
      <Panel title="Daftar user roles" className="management-list roles-list">
        <form
          className="toolbar management-toolbar management-search-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            if (byUser && query === input.trim() && queryBy === searchBy)
              members.reload();
            setQuery(input.trim());
            setQueryBy(searchBy);
          }}
        >
          <Field label="Cari berdasarkan" className="management-search-by">
            <select
              value={searchBy}
              onChange={(event) => setSearchBy(event.target.value)}
            >
              <option value="all">Semua field role</option>
              <option value="name">Role name</option>
              <option value="username" disabled={!usersAllowed}>
                Username
              </option>
              <option value="email" disabled={!usersAllowed}>
                Email
              </option>
            </select>
          </Field>
          <Field label="Cari role" className="management-search-query">
            <input
              type="search"
              value={input}
              placeholder={
                searchBy === "username"
                  ? "Username pemilik role"
                  : searchBy === "email"
                    ? "Email pemilik role"
                    : "Nama atau short name role"
              }
              onChange={(event) => setInput(event.target.value)}
            />
          </Field>
          <div className="management-toolbar-actions">
            <Button type="submit" disabled={resource.loading}>
              Cari
            </Button>
            {(query || input || searchBy !== "all") && (
              <Button
                disabled={resource.loading}
                onClick={() => {
                  setInput("");
                  setQuery("");
                  setSearchBy("all");
                  setQueryBy("all");
                  resource.reload();
                }}
              >
                Hapus filter
              </Button>
            )}
          </div>
        </form>
        {["username", "email"].includes(searchBy) && (
          <p className="management-filter-help">
            Hasil menampilkan role yang terpasang pada user yang cocok.
          </p>
        )}
        {!usersAllowed && (
          <p className="management-filter-help">
            Filter username dan email memerlukan akses Manajemen User.
          </p>
        )}
        {!results.loading && !results.error && (
          <p className="management-count" role="status">
            Total: <strong>{resource.data?.length || 0}</strong> role
            {query && <span> · {roles.length} ditampilkan</span>}
          </p>
        )}
        <Resource resource={results}>
          <DataTable
            empty={query ? "Tidak ada peran yang cocok." : "Belum ada peran."}
            rows={roles}
            rowKey={roleId}
            columns={[
              {
                key: "id",
                label: "ID",
                className: "identifier",
                render: roleId,
              },
              { key: "shortname", label: "Short name" },
              { key: "name", label: "Name" },
              { key: "description", label: "Description" },
              { key: "activationStatus", label: "Status" },
              {
                key: "actions",
                label: "Aksi",
                render: (role) => (
                  <div className="management-row-actions single-action">
                    <Button variant="quiet" onClick={() => open(role)}>
                      Detail
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </Resource>
      </Panel>
    </div>
  );
}
