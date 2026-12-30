import React, { useId, useRef, useState } from "react";
import { tokenInfo } from "../store/session.js";
import { API } from "../services/api.js";
import { Payload } from "../utils/payload.js";
import {
  profileId,
  isIndividualProfile,
  profileOwnerId,
  provisionUser,
  saveUserChanges,
} from "../utils/users.js";
import { fmtDateTime } from "../utils/format.js";
import { useApp } from "../store/AppProvider.jsx";
import { useResource } from "../hooks/useResource.js";
import {
  Button,
  ErrorBox,
  Field,
  Notice,
  Resource,
  useDialogBusy,
} from "./ui.jsx";
import { RoleSearch } from "./RoleSearch.jsx";

const sections = [
  ["details", "Details"],
  ["profiles", "Permission profiles"],
  ["profile", "Permission profile"],
  ["roles", "Roles"],
];

export function UserAccountForm({
  record,
  draft,
  readOnly = false,
  onSaved,
  onCancel,
  confirmSave,
}) {
  const creating = !record;
  const { can, session, logout, notify } = useApp();
  const principal = tokenInfo(session)?.subject || session.identity;
  const self =
    !!record?.email && record.email.toLowerCase() === principal?.toLowerCase();
  const profilesLoaded = creating || record.permissionProfilesLoaded !== false;
  const id = useId();
  const [tab, setTab] = useState("details");
  const tabs = useRef({});
  const [values, setValues] = useState(() =>
    creating
      ? { activationType: 1, ...draft.values }
      : {
          name: record.name || "",
          username: record.username || "",
          email: record.email || "",
          activationType: record.identActivationType || 1,
        },
  );
  const [confirmation, setConfirmation] = useState("");
  const [profiles, setProfiles] = useState(
    () => record?.permissionProfiles || draft?.profiles || [],
  );
  const [individual, setIndividual] = useState(
    () => creating && (draft.createProfile ?? true),
  );
  const [roles, setRoles] = useState(() => draft?.roles || []);
  const [active, setActive] = useState(() =>
    creating ? "new" : profileId(record.permissionProfiles[0]),
  );
  const [picker, setPicker] = useState(false);
  const [profileFilter, setProfileFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const checkpoint = useRef(draft?.checkpoint || {});
  const [progress, setProgress] = useState({ ...checkpoint.current });
  const lock = useRef(false);
  const setDialogBusy = useDialogBusy();
  const storedProfiles = useResource(
    (signal) => API.getAuthorizedPermissionProfiles({ signal }),
    [],
    picker,
  );
  const locked =
    progress.userAttempted ||
    progress.passwordAttempted ||
    Object.keys(progress.profileUpdates || {}).length > 0;
  const verifyOnly = creating
    ? progress.userUnknown || progress.userSaved
    : progress.userAttempted ||
      progress.passwordAttempted ||
      Object.values(progress.profileUpdates || {}).includes("unknown");
  const disabled = readOnly || busy || !!locked || !profilesLoaded;
  const pending = {
    name: `AKN/${values.username?.trim().toUpperCase() || "<username>"}`,
    individual: true,
    userRoles: roles,
  };
  const current =
    active === "new" && individual
      ? pending
      : profiles.find((profile) => profileId(profile) === active);
  const profileLocked =
    disabled ||
    (creating && active !== "new") ||
    (!creating &&
      !record.permissionProfiles.some(
        (profile) => profileId(profile) === active,
      )) ||
    (!creating &&
      isIndividualProfile(current) &&
      profileOwnerId(current) &&
      profileOwnerId(current) !== record.id);
  const allProfiles = [...profiles, ...(individual ? [pending] : [])];

  function change(field, value) {
    setValues((previous) => {
      const next = { ...previous, [field]: value };
      if (draft) draft.values = next;
      return next;
    });
  }
  function changeProfiles(next) {
    setProfiles(next);
    if (draft) draft.profiles = next;
  }
  function changeProfile(field, value) {
    if (active === "new") {
      setRoles(value);
      if (draft) draft.roles = value;
    } else
      changeProfiles(
        profiles.map((profile) =>
          profileId(profile) === active
            ? { ...profile, [field]: value }
            : profile,
        ),
      );
  }
  function validateDetails() {
    if (
      !values.name?.trim() ||
      !values.username?.trim() ||
      !values.email?.trim()
    )
      throw new Error("Isi nama, username, dan email user.");
    if (/\s/.test(values.email.trim()))
      throw new Error("Identitas login tidak boleh mengandung spasi.");
    if (values.password && Array.from(values.password).length < 12)
      throw new Error("Password baru minimal 12 karakter.");
    if (
      self &&
      values.password &&
      !values.currentPassword &&
      !progress.passwordAttempted
    )
      throw new Error("Isi password saat ini.");
    if (self && values.email.trim() !== record.email && values.password)
      throw new Error(
        "Ubah email dan password secara terpisah. Login ulang setelah mengubah email.",
      );
    if (creating && !verifyOnly && !values.password)
      throw new Error("Password wajib diisi.");
    if (
      !(creating ? verifyOnly : progress.passwordAttempted) &&
      (creating || values.password || confirmation) &&
      values.password !== confirmation
    )
      throw new Error("Konfirmasi password tidak sama.");
  }
  function next() {
    setError(null);
    try {
      if (tab === "details") validateDetails();
      const index = sections.findIndex(([key]) => key === tab);
      if (tab === "profiles" && !allProfiles.length)
        throw new Error("Pilih sedikitnya satu permission profile.");
      setTab(sections[Math.min(index + 1, sections.length - 1)][0]);
    } catch (failure) {
      setError(failure);
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (!can("users", "approve")) return;
    if (readOnly || lock.current) return;
    if (!profilesLoaded) {
      setError(
        new Error(
          "Backend belum mengirim permission profile user. Gunakan backend terbaru lalu muat ulang data sebelum menyimpan.",
        ),
      );
      return;
    }
    setError(null);
    try {
      validateDetails();
    } catch (failure) {
      setTab("details");
      setError(failure);
      return;
    }
    if (!allProfiles.length) {
      setTab("profiles");
      setError(new Error("Pilih sedikitnya satu permission profile."));
      return;
    }
    if (allProfiles.filter(isIndividualProfile).length > 1) {
      setTab("profiles");
      setError(
        new Error(
          "Gunakan satu permission profile individual untuk setiap user.",
        ),
      );
      return;
    }
    if (creating && individual && !roles.length) {
      setActive("new");
      setTab("roles");
      setError(new Error("Pilih sedikitnya satu role untuk profile baru."));
      return;
    }
    lock.current = true;
    setBusy(true);
    setDialogBusy?.(true);
    try {
      if (
        !creating &&
        !verifyOnly &&
        confirmSave &&
        !(await confirmSave({ passwordChanged: !!values.password }))
      )
        return;
      const saved = creating
        ? await provisionUser(
            API,
            values,
            roles,
            checkpoint.current,
            setProgress,
            { profiles, createProfile: individual },
          )
        : await saveUserChanges(
            API,
            record,
            self ? values : { ...values, currentPassword: undefined },
            profiles,
            checkpoint.current,
          );
      if (draft) {
        draft.values = {};
        draft.roles = [];
        draft.profiles = [];
        draft.checkpoint = {};
        delete draft.createProfile;
      }
      setValues((previous) => ({ ...previous, password: "" }));
      setConfirmation("");
      if (self && (values.password || values.email.trim() !== record.email)) {
        onCancel();
        logout();
        notify("Kredensial berubah. Silakan masuk kembali.", "warn");
        return;
      }
      onSaved(saved);
    } catch (failure) {
      setError(failure);
    } finally {
      setProgress({ ...checkpoint.current });
      lock.current = false;
      setBusy(false);
      setDialogBusy?.(false);
    }
  }
  const index = sections.findIndex(([key]) => key === tab);
  return (
    <form
      className={`user-account-form ${creating ? "user-wizard" : ""}`}
      onSubmit={submit}
      noValidate
    >
      {!profilesLoaded && (
        <Notice tone="warn">
          Permission profile user belum dikirim oleh server. Data permission
          belum dapat ditampilkan; ini tidak berarti user tidak memiliki
          permission. Muat ulang setelah backend terbaru berjalan.
        </Notice>
      )}
      <div className="user-account-layout">
        <div
          role="tablist"
          aria-label="Pengaturan user"
          aria-orientation={creating ? "vertical" : "horizontal"}
          className="user-account-tabs"
        >
          {sections.map(([key, label], position) => (
            <Button
              key={key}
              ref={(element) => {
                tabs.current[key] = element;
              }}
              role="tab"
              id={`${id}-${key}`}
              aria-controls={`${id}-${key}-panel`}
              aria-selected={tab === key}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => {
                setTab(key);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (
                  ![
                    "ArrowUp",
                    "ArrowDown",
                    "ArrowLeft",
                    "ArrowRight",
                    "Home",
                    "End",
                  ].includes(event.key)
                )
                  return;
                event.preventDefault();
                const direction = ["ArrowUp", "ArrowLeft"].includes(event.key)
                  ? -1
                  : 1;
                const nextIndex =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? sections.length - 1
                      : (position + direction + sections.length) %
                        sections.length;
                setTab(sections[nextIndex][0]);
                tabs.current[sections[nextIndex][0]]?.focus();
              }}
            >
              {creating && (
                <span className="user-step-number" aria-hidden="true">
                  {position + 1}
                </span>
              )}
              {label}
            </Button>
          ))}
        </div>
        <div className="user-account-content">
          <section
            role="tabpanel"
            id={`${id}-details-panel`}
            aria-labelledby={`${id}-details`}
            hidden={tab !== "details"}
            className="stack"
          >
            <fieldset
              className="form-grid user-fieldset"
              disabled={readOnly || busy}
            >
              <legend>User account details</legend>
              {[
                ["username", "Username"],
                ["name", "Nama"],
                ["email", "Email"],
              ].map(([field, label]) => (
                <Field
                  key={field}
                  label={label}
                  help={
                    field === "email"
                      ? "Email atau identitas login, misalnya CUSTOMER4."
                      : undefined
                  }
                >
                  <input
                    type="text"
                    value={values[field] || ""}
                    required
                    readOnly={!!locked}
                    autoComplete="off"
                    onChange={(event) => change(field, event.target.value)}
                  />
                </Field>
              ))}
              {record && (
                <Field label="Internal reference">
                  <input
                    className="identifier-input"
                    readOnly
                    value={record.id || ""}
                  />
                </Field>
              )}
              {(creating || !readOnly) && (
                <>
                  {self && (
                    <Field
                      label="Password saat ini"
                      help="Isi saat mengganti password sendiri."
                    >
                      <input
                        type="password"
                        autoComplete="current-password"
                        disabled={busy || !!progress.passwordAttempted}
                        value={values.currentPassword || ""}
                        onChange={(event) =>
                          change("currentPassword", event.target.value)
                        }
                      />
                    </Field>
                  )}
                  <Field
                    label={creating ? "Password" : "Password baru"}
                    help={
                      !creating
                        ? "Minimal 12 karakter. Kosongkan jika tidak diubah."
                        : "Minimal 12 karakter."
                    }
                  >
                    <input
                      type="password"
                      autoComplete="new-password"
                      required={creating && !verifyOnly}
                      disabled={
                        creating ? !!verifyOnly : !!progress.passwordAttempted
                      }
                      value={values.password || ""}
                      onChange={(event) =>
                        change("password", event.target.value)
                      }
                    />
                  </Field>
                  <Field
                    label={
                      creating ? "Retype password" : "Ulangi password baru"
                    }
                  >
                    <input
                      type="password"
                      autoComplete="new-password"
                      required={!verifyOnly && (creating || !!values.password)}
                      disabled={
                        creating ? !!verifyOnly : !!progress.passwordAttempted
                      }
                      value={confirmation}
                      onChange={(event) => setConfirmation(event.target.value)}
                    />
                  </Field>
                </>
              )}
            </fieldset>
            <fieldset className="form-grid user-fieldset" disabled={disabled}>
              <legend>Revision information</legend>
              <Field label="Status">
                <select
                  value={values.activationType}
                  onChange={(event) =>
                    change("activationType", Number(event.target.value))
                  }
                >
                  {Payload.ACTIVATION_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label.replace(/^\d+ - /, "")}
                    </option>
                  ))}
                </select>
              </Field>
              {record && (
                <Field label="Effective from">
                  <input
                    readOnly
                    value={fmtDateTime(
                      record.lifecycleEntity?.revisionEffectiveFrom ||
                        record.revisionEffectiveFrom,
                    )}
                  />
                </Field>
              )}
              <Field label="Implementation">
                <input readOnly value="Implement revision immediately" />
              </Field>
            </fieldset>
          </section>
          <section
            role="tabpanel"
            id={`${id}-profiles-panel`}
            aria-labelledby={`${id}-profiles`}
            hidden={tab !== "profiles"}
            className="stack"
          >
            <h3>Permission profiles</h3>
            <ul
              className="user-profile-list"
              aria-label="Assigned permission profiles"
            >
              {allProfiles.map((profile) => {
                const key = profileId(profile) || "new";
                return (
                  <li key={key}>
                    <label className="user-profile-choice">
                      <input
                        type="radio"
                        name={`${id}-profile`}
                        aria-label={`Pilih profile ${profile.name}`}
                        checked={active === key}
                        onChange={() => setActive(key)}
                      />
                      <span>
                        <strong>{profile.name || `Profile ${key}`}</strong>
                        <small>
                          {profile.userRoles?.length || 0} roles
                          {key === "new" ? " · Profile baru" : ""}
                        </small>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {profilesLoaded && !allProfiles.length && (
              <div className="empty">
                Belum ada permission profile. Tambahkan profile untuk user ini.
              </div>
            )}
            {!readOnly && (
              <div className="actions">
                <Button disabled={disabled} onClick={() => setPicker(!picker)}>
                  Tambah profil izin
                </Button>
                <Button
                  disabled={disabled || !current || active === "new"}
                  onClick={() => {
                    const next = profiles.filter(
                      (profile) => profileId(profile) !== active,
                    );
                    changeProfiles(next);
                    setActive(individual ? "new" : profileId(next[0]));
                  }}
                >
                  Hapus
                </Button>
                {creating && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={individual}
                      disabled={disabled}
                      onChange={(event) => {
                        setIndividual(event.target.checked);
                        draft.createProfile = event.target.checked;
                        setActive(
                          event.target.checked ? "new" : profileId(profiles[0]),
                        );
                      }}
                    />
                    Create individual permission profile
                  </label>
                )}
              </div>
            )}
            {picker && (
              <div className="user-profile-picker stack">
                <Field label="Cari permission profile">
                  <input
                    value={profileFilter}
                    onChange={(event) => setProfileFilter(event.target.value)}
                  />
                </Field>
                <Resource resource={storedProfiles}>
                  <ul
                    className="user-profile-list"
                    aria-label="Permission profile tersedia"
                  >
                    {(storedProfiles.data || [])
                      .filter(
                        (profile) =>
                          profile.name
                            ?.toLowerCase()
                            .includes(profileFilter.toLowerCase()) &&
                          !profile.deactivationDate,
                      )
                      .map((profile) => (
                        <li key={profileId(profile)}>
                          <label className="user-profile-choice">
                            <input
                              type="checkbox"
                              aria-label={`Tambahkan profile ${profile.name}`}
                              checked={profiles.some(
                                (item) =>
                                  profileId(item) === profileId(profile),
                              )}
                              disabled={
                                disabled ||
                                profiles.some(
                                  (item) =>
                                    profileId(item) === profileId(profile),
                                )
                              }
                              onChange={() => {
                                changeProfiles([...profiles, profile]);
                                setActive(profileId(profile));
                              }}
                            />
                            <span>{profile.name}</span>
                          </label>
                        </li>
                      ))}
                  </ul>
                  {storedProfiles.data?.length === 0 && (
                    <div className="empty">Tidak ada profile tersedia.</div>
                  )}
                </Resource>
                <Button onClick={() => setPicker(false)}>
                  Selesai memilih
                </Button>
              </div>
            )}
          </section>
          <section
            role="tabpanel"
            id={`${id}-profile-panel`}
            aria-labelledby={`${id}-profile`}
            hidden={tab !== "profile"}
            className="stack"
          >
            <h3>Permission profile</h3>
            {current ? (
              <fieldset
                className="form-grid user-fieldset"
                disabled={profileLocked}
              >
                <legend>Details</legend>
                <Field label="Profile name" className="field-wide">
                  <input
                    value={current.name || ""}
                    readOnly={active === "new"}
                    onChange={(event) =>
                      changeProfile("name", event.target.value)
                    }
                  />
                </Field>
                <Field label="Profile type">
                  <input
                    readOnly
                    value={
                      isIndividualProfile(current)
                        ? "Individual"
                        : active === "new"
                          ? "Profile baru"
                          : "Shared"
                    }
                  />
                </Field>
                <Field label="Assigned roles">
                  <input readOnly value={current.userRoles?.length || 0} />
                </Field>
              </fieldset>
            ) : (
              <div className="empty">
                Pilih permission profile pada tab Permission profiles.
              </div>
            )}
          </section>
          <section
            role="tabpanel"
            id={`${id}-roles-panel`}
            aria-labelledby={`${id}-roles`}
            hidden={tab !== "roles"}
            className="stack"
          >
            <h3>Roles{current?.name ? ` · ${current.name}` : ""}</h3>
            {current ? (
              <>
                {!creating && !readOnly && !isIndividualProfile(current) && (
                  <Notice>
                    Profile ini digunakan bersama. Perubahan roles berlaku untuk
                    semua user yang memakai profile ini.
                  </Notice>
                )}
                <RoleSearch
                  all
                  selected={current.userRoles || []}
                  disabled={profileLocked}
                  onChange={(nextRoles) =>
                    changeProfile("userRoles", nextRoles)
                  }
                />
              </>
            ) : (
              <div className="empty">
                Pilih permission profile sebelum mengatur roles.
              </div>
            )}
          </section>
        </div>
      </div>
      {error && <ErrorBox error={error} />}
      {error &&
        progress.userSaved &&
        values.password &&
        !progress.passwordVerified && (
          <Notice tone="warn">
            Perubahan identitas dan permission profile sudah tersimpan. Password
            baru belum terverifikasi; selesaikan verifikasi sebelum menggunakan
            password baru.
          </Notice>
        )}
      <div className="user-account-footer">
        <small role="status" className="muted">
          {busy
            ? "Menyimpan dan memverifikasi data…"
            : creating
              ? `Langkah ${index + 1} dari ${sections.length}`
              : readOnly
                ? "Rincian user account"
                : "Periksa detail dan hak akses sebelum menyimpan."}
        </small>
        <div className="form-actions">
          {creating && (
            <Button
              disabled={busy || index === 0}
              onClick={() => setTab(sections[index - 1][0])}
            >
              Kembali
            </Button>
          )}
          {creating && (
            <Button
              disabled={busy || index === sections.length - 1}
              onClick={next}
            >
              Lanjut
            </Button>
          )}
          <Button
            disabled={busy}
            onClick={() => {
              if (draft) draft.values = { ...values, password: "" };
              onCancel();
            }}
          >
            {readOnly ? "Tutup" : "Batal"}
          </Button>
          {!readOnly && (
            <Button
              type="submit"
              variant="primary"
              disabled={busy || !profilesLoaded}
            >
              {verifyOnly
                ? "Verifikasi ulang"
                : creating
                  ? "Buat user"
                  : "Simpan"}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
