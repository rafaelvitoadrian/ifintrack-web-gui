import React, { useRef, useState } from "react";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useResource } from "../hooks/useResource.js";
import { useApp } from "../store/AppProvider.jsx";
import { fmtDateTime } from "../utils/format.js";
import { Payload } from "../utils/payload.js";
import {
  Button,
  DataTable,
  Field,
  Notice,
  PageHeader,
  Panel,
  RefreshButton,
  Resource,
  useDialogs,
} from "../components/ui.jsx";
import { UserCreateForm } from "../components/UserCreateForm.jsx";
import { UserAccountForm } from "../components/UserAccountForm.jsx";
import { userMatchesSearch } from "../utils/user-search.js";

const userLabel = (user) => user.email || user.username || user.name || "";

export default function Users() {
  const { session, notify, can } = useApp();
  const resource = useResource(
    (signal) => API.listUsers({ signal }),
    [session.host],
  );
  const dialogs = useDialogs();
  const [search, setSearch] = useState("");
  const [searchBy, setSearchBy] = useState("all");
  const rows = (resource.data || []).filter((user) =>
    userMatchesSearch(user, search, searchBy),
  );
  const draft = useRef({ values: {}, roles: [], checkpoint: {} });
  const create = () =>
    dialogs.open({
      title: "Tambah User",
      onClose: () => {
        draft.current.values.password = "";
      },
      render: (close) => (
        <UserCreateForm
          draft={draft.current}
          onCancel={close}
          onSaved={() => {
            close();
            resource.reload();
            notify(
              "User, permission profile, dan assignment role telah terverifikasi.",
            );
          }}
        />
      ),
    });
  async function edit(row) {
    if (!can("users", "approve")) return;
    try {
      const record = await API.freshUser(row.id);
      if (!record?.id)
        throw new Error(
          "Identitas user belum dapat dibaca. Muat ulang data sebelum mengedit.",
        );
      dialogs.open({
        title: `Edit user · ${userLabel(record)}`,
        render: (close) => (
          <UserAccountForm
            record={record}
            onCancel={close}
            confirmSave={({ passwordChanged }) =>
              dialogs.confirm({
                title: "Simpan perubahan user?",
                message: `Simpan perubahan untuk ${userLabel(record)}?`,
                detail: passwordChanged
                  ? "Password baru akan diperbarui dari form ini dan diuji untuk login."
                  : "Perubahan hak akses akan disimpan. Profile individual dapat memperoleh ID baru setelah penyimpanan.",
                danger: true,
                confirmLabel: "Ya, simpan",
              })
            }
            onSaved={() => {
              close();
              resource.reload();
              notify("Perubahan user berhasil disimpan dan diverifikasi.");
            }}
          />
        ),
      });
    } catch (error) {
      notify(error.message, "danger");
    }
  }
  async function remove(row) {
    if (!can("users", "approve")) return;
    if (
      !(await dialogs.confirm({
        title: "Hapus user",
        message: `Hapus user ${userLabel(row)}?`,
        detail: CFG.notes.userDeleteNote,
        danger: true,
        confirmLabel: "Hapus",
      }))
    )
      return;
    try {
      await API.deleteUser(row.id);
      resource.reload();
      notify("User dihapus.");
    } catch (error) {
      dialogs.open({
        title: "Penghapusan ditolak backend",
        children: <Notice tone="danger">{error.message}</Notice>,
      });
    }
  }
  async function detail(row) {
    let record = row;
    try {
      record = (await API.getUser(row.id)) || row;
    } catch {
      notify("Detail gagal dimuat; menampilkan data daftar.", "warn");
    }
    dialogs.open({
      title: `User · ${userLabel(row)}`,
      render: (close) => (
        <UserAccountForm record={record} readOnly onCancel={close} />
      ),
    });
  }
  return (
    <div className="management-page">
      <PageHeader
        title="Manajemen User"
        subtitle="Kelola identitas, profil akses, dan peran pengguna."
      >
        <Button
          permission="users"
          access="approve"
          variant="primary"
          icon="plus"
          onClick={create}
        >
          Tambah user
        </Button>
        <RefreshButton disabled={resource.loading} onClick={resource.reload} />
      </PageHeader>
      {!can("users", "approve") && (
        <Notice>
          Untuk mengubah pengguna, diperlukan izin UserAccount Approve.
        </Notice>
      )}
      <Panel title="Daftar pengguna" className="management-list users-list">
        <div className="toolbar management-toolbar management-search-toolbar">
          <Field label="Cari berdasarkan" className="management-search-by">
            <select
              value={searchBy}
              onChange={(event) => setSearchBy(event.target.value)}
            >
              <option value="all">Semua field</option>
              <option value="role">Role name</option>
              <option value="name">Nama</option>
              <option value="username">Username</option>
              <option value="email">Email</option>
            </select>
          </Field>
          <Field label="Cari user" className="management-search-query">
            <input
              type="search"
              placeholder={
                searchBy === "all"
                  ? "Role, nama, username, atau email"
                  : `Cari ${searchBy === "role" ? "role name" : searchBy === "name" ? "nama" : searchBy}`
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
          {(search || searchBy !== "all") && (
            <Button
              onClick={() => {
                setSearch("");
                setSearchBy("all");
              }}
            >
              Hapus filter
            </Button>
          )}
        </div>
        {!resource.loading && !resource.error && (
          <p className="management-count" role="status">
            Total: <strong>{resource.data?.length || 0}</strong> pengguna
            {search && <span> · {rows.length} ditampilkan</span>}
          </p>
        )}
        <Resource resource={resource}>
          <DataTable
            empty={
              search
                ? "Pengguna tidak ditemukan. Coba ubah pencarian."
                : "Belum ada pengguna."
            }
            rows={rows}
            rowKey={(row) => row.id || row.email || row.username}
            columns={[
              { key: "id", label: "ID", className: "identifier" },
              { key: "name", label: "Nama" },
              { key: "email", label: "Email" },
              { key: "username", label: "Username" },
              {
                key: "status",
                label: "Status",
                render: (row) =>
                  Payload.ACTIVATION_TYPES.find(
                    (type) => type.value === row.identActivationType,
                  )?.label.replace(/^\d+ - /, "") || "",
              },
              {
                key: "profiles",
                label: "Permission profiles",
                render: (row) =>
                  row.permissionProfilesLoaded === false
                    ? "Belum diterima dari server"
                    : row.permissionProfiles
                        .map(
                          (profile) =>
                            profile.name ||
                            `Profile ${profile.identPermissionProfile || profile.ident || ""}`.trim(),
                        )
                        .join(", ") || "Belum ada profile",
              },
              {
                key: "roles",
                label: "Roles",
                render: (row) =>
                  row.permissionProfilesLoaded === false
                    ? "Belum diterima dari server"
                    : [
                        ...new Set(
                          row.permissionProfiles.flatMap((profile) =>
                            (profile.userRoles || []).map(
                              (role) => role.shortname || role.name,
                            ),
                          ),
                        ),
                      ].join(", ") || "Belum ada role",
              },
              {
                key: "createdDate",
                label: "Dibuat",
                render: (row) => fmtDateTime(row.createdDate, ""),
              },
              {
                key: "actions",
                label: "Aksi",
                render: (row) => (
                  <div className="management-row-actions">
                    <Button
                      variant="quiet"
                      disabled={!row.id}
                      onClick={() => detail(row)}
                    >
                      Detail
                    </Button>
                    <Button
                      permission="users"
                      access="approve"
                      variant="quiet"
                      disabled={!row.id}
                      onClick={() => edit(row)}
                    >
                      Edit
                    </Button>
                    <Button
                      permission="users"
                      access="approve"
                      disabled={!row.id}
                      variant="quiet danger"
                      onClick={() => remove(row)}
                    >
                      Hapus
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
