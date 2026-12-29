/*
 * payload.js - Pembentuk body request untuk endpoint yang menulis data.
 *
 * ---------------------------------------------------------------------
 * PENTING: semua aturan di file ini DIBUKTI dari kode backend
 * akunkeuangan-service-v2 dan dari probe langsung ke server, bukan
 * dari tebakan. Ringkasnya:
 *
 * 1. LifecycleWAJIB ada di body, tapi hanya lewat key "lifecycleEntity".
 *    LifecycleEntityConverter.mergeWithPersistentOrNew() membaca
 *      lifecycleEntity.getIdentEntity()
 *    Kalau nilainya 0 / tidak ada, backend membuat objek BARU tanpa
 *    primary key. Untuk UPDATE itu langsung berarti:
 *      - akun  : AkunKeuanganConverter.resolveAccountNumber() memanggil
 *                 findById(0) lalu .getAccountNumber()  -> NullPointerException
 *      - user  : UserPersister.updateUsers() memanggil findById(0)
 *                 lalu current.getSalt()               -> NullPointerException
 *    Hasilnya HTTP 500. Field "ident"/"id" di level atas TIDAK influential
 *    sama sekali - AkunKeuangan model hanya punya field "ident" milik Base,
 *    dan Users juga tidak punya setter "id". Keduanya tidak pernah dibaca.
 *
 * 2. lifecycleEntity.activationType WAJIB diisi. Name-nyamenya:
 *      "identActivationType" (bukan "ident", bukan "typeName").
 *    LifecycleEntityConverter.convertModifiableFields() menimpa
 *    activationType dari request:
 *        setActivationType(resolveActivationType(request.getActivationType()))
 *    Kalau null, revision barunya dibuat dengan activationType null, lalu
 *    JPALifecycleEntityPersister.createRevision() memanggil
 *        master.getActivationType().isInActive()
 *    -> NullPointerException -> HTTP 500.
 *    Bentuk yang aman & eksplisit: { "identActivationType": 1 }.
 *    (Bentuk singkat "activationType": 1 kebetulan jalan juga karena
 *     Jackson memakai constructor ActivationType(long) - tapi jangan
 *     bergantung pada itu.)
 *
 * 3. accountType WAJIB pada create akun.
 *    AccountIdentifierGenerator.createAccountNumber() memanggil
 *        getAccountTypeNumberAsString(akunKeuangan.getAccountType())
 *    dan parameternya long (bukan Long) -> null memicu unboxing NPE.
 *
 * 4. lifecycleEntity.identEntity TIDAK BOLEH dikirim saat create.
 *    JPALifecycleEntityPersister.createMasterAndRevision() melempar
 *    IllegalStateException kalau primary key sudah terisi.
 *
 * 5. Field yang SELALU diabaikan backend (mengganggu bila dikirim karena
 *    menyesatkan, jadi sengaja dihilangkan dari payload):
 *      - saldo       : AkunKeuanganConverter memaksa BigDecimal.ZERO
 *      - idUser      : ditimpa ExecutingContext -> id user yang login
 *      - accountNumber: create = dibangkitkan server; update = diambil
 *                       lagi dari baris tersimpan (resolveAccountNumber)
 *
 * 6. Format tanggal. LifecycleEntity memakai @JsonFormat:
 *      revisionEffectiveFrom / lastUpdateTime : "yyyy-MM-dd HH:mm:ss"
 *      requestedActivationDate               : "yyyy-MM-dd"
 *    Mengirim format ISO ("2026-02-28T18:30:00") menghasilkan HTTP 400.
 *    Field-nya sendiri tidak dipakai backend saat write, jadi UI tidak
 *    mengirimnya sama sekali - cukup tidak mengirim format yang salah.
 *
 * =====================================================================
 */

/* ActivationTypePO - IActivationType.java
 *   1 = Active, 2 = Deactivated, 4 = Suspended, 5 = InActive
 * createMasterAndRevision() selalu memaksa master jadi 5 (InActive);
 * nilai yang kita kirim dipakai untuk revision-nya. */
const ACTIVATION_TYPES = [
  { value: 1, label: "1 - Active", tone: "success" },
  { value: 5, label: "5 - InActive", tone: "muted" },
  { value: 4, label: "4 - Suspended", tone: "warn" },
  { value: 2, label: "2 - Deactivated", tone: "danger" },
];
const DEFAULT_ACTIVATION = 1;

/** Buang key yang null/undefined agar tidak dikirim sebagai null. */
function compact(obj) {
  const out = {};
  Object.keys(obj).forEach((k) => {
    const v = obj[k];
    if (v !== null && v !== undefined && v !== "") out[k] = v;
  });
  return out;
}

/** LocalDateTime -> "yyyy-MM-dd HH:mm:ss" (format @JsonFormat di backend). */
function toBackendDateTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  const p = (n, w) => String(n).padStart(w || 2, "0");
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  );
}

/** LocalDate -> "yyyy-MM-dd". */
function toBackendDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Bentuk activationType yang dibaca LifecycleEntityConverter. */
function activationType(value) {
  const id = Number(value);
  return {
    identActivationType:
      Number.isFinite(id) && id > 0 ? id : DEFAULT_ACTIVATION,
  };
}

/** lifecycleEntity untuk CREATE (tanpa identEntity - akan ditolak). */
function lifecycleForCreate(opts = {}) {
  return compact({
    activationType: activationType(opts.activationType),
    requestedActivationDate: toBackendDate(opts.requestedActivationDate),
  });
}

/** lifecycleEntity untuk UPDATE (identEntity wajib). */
function lifecycleForUpdate(record, opts = {}) {
  if (!record || !record.id) {
    throw new Error(
      "Record tanpa id tidak bisa di-update: lifecycleEntity.identEntity wajib diisi.",
    );
  }
  return compact({
    identEntity: Number(record.id),
    identRevision: record.identRevision
      ? Number(record.identRevision)
      : undefined,
    activationType: activationType(opts.activationType),
  });
}

/* ----------------------------- Akun Keuangan ----------------------------- */

/**
 * POST /api/v1/akunkeuangan
 * Saldo & idUser sengaja tidak dikirim - backend menimpanya sendiri.
 */
function akunCreate(v = {}) {
  const accountType = Number(v.accountType);
  if (!Number.isFinite(accountType)) {
    throw new Error(
      "accountType wajib diisi (dipakai server untuk menyusun nomor rekening).",
    );
  }
  return compact({
    name: (v.name || "").trim(),
    description: v.description ? String(v.description).trim() : null,
    accountType,
    lifecycleEntity: lifecycleForCreate(v),
  });
}

/**
 * PUT /api/v1/akunkeuangan
 * accountNumber tidak ikut dikirim: resolveAccountNumber() mengambilnya
 * sendiri dari baris tersimpan.
 */
function akunUpdate(record, v = {}) {
  return compact({
    name: (v.name || "").trim(),
    description: v.description ? String(v.description).trim() : null,
    lifecycleEntity: lifecycleForUpdate(record, v),
  });
}

/* --------------------------------- User --------------------------------- */

function profileReferences(profiles = [], { inline = false, ownerId } = {}) {
  return profiles.map((profile) => {
    const id = Number(
      profile.identPermissionProfile ?? profile.ident ?? profile.id,
    );
    const individual = profile.individual === true || !!profile.userAccount;
    if (
      inline &&
      individual &&
      (id === 0 || (ownerId && Number.isSafeInteger(id) && id > 0))
    ) {
      if (!profile.name?.trim() || !profile.userRoles?.length)
        throw new Error(
          "Nama profile individual dan sedikitnya satu role wajib diisi.",
        );
      return {
        identPermissionProfile: id,
        name: profile.name.trim(),
        ...(id > 0 ? { userAccount: { ident: Number(ownerId) } } : {}),
        userRoles: profile.userRoles.map((role) => {
          const roleIdent = Number(role.identUserRole || role.ident || role.id);
          if (!Number.isSafeInteger(roleIdent) || roleIdent <= 0)
            throw new Error("ID role tidak valid.");
          return compact({
            identUserRole: roleIdent,
            shortname: role.shortname,
            name: role.name,
            activationStatus: role.activationStatus,
          });
        }),
      };
    }
    if (!Number.isSafeInteger(id) || id <= 0)
      throw new Error(
        "ID permission profile tidak valid. Muat ulang user sebelum menyimpan.",
      );
    return { identPermissionProfile: id };
  });
}

/**
 * POST /api/v2/user
 * Password dikirim plaintext; UserPersister.createUsers() yang meng-hash
 * (SHA-1) plus membuat salt & pwdHash.
 */
function userCreate(v = {}) {
  const password = v.password == null ? "" : String(v.password);
  if (!password) throw new Error("Password wajib diisi.");
  return compact({
    name: v.name ? String(v.name).trim() : null,
    username: v.username ? String(v.username).trim() : null,
    email: (v.email || "").trim(),
    password,
    lifecycleEntity: lifecycleForCreate(v),
    ...(v.permissionProfiles
      ? {
          permissionProfiles: profileReferences(v.permissionProfiles, {
            inline: true,
          }),
        }
      : {}),
  });
}

/**
 * PUT /api/v2/user
 * Identitas/profile tidak mengirim password. Backend saat ini mengabaikan
 * field tersebut; form edit memproses perubahan password secara terpisah.
 */
function userUpdate(record, v = {}) {
  if (record?.permissionProfilesLoaded === false)
    throw new Error(
      "Permission profile user belum diterima dari backend. Muat ulang dari backend terbaru sebelum menyimpan user.",
    );
  return compact({
    name: v.name ? String(v.name).trim() : null,
    username: v.username ? String(v.username).trim() : null,
    email: (v.email || "").trim(),
    lifecycleEntity: lifecycleForUpdate(record, v),
    permissionProfiles: profileReferences(
      v.permissionProfiles ?? record.permissionProfiles,
      { inline: v.permissionProfiles !== undefined, ownerId: record.id },
    ),
  });
}

export const Payload = {
  ACTIVATION_TYPES,
  DEFAULT_ACTIVATION,
  activationType,
  toBackendDateTime,
  toBackendDate,
  akunCreate,
  akunUpdate,
  userCreate,
  userUpdate,
  compact,
};
