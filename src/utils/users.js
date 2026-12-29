const positive = (...values) =>
  values.map(Number).find((value) => Number.isSafeInteger(value) && value > 0);
export const roleId = (role) =>
  positive(role?.identUserRole, role?.ident, role?.id);
export const profileId = (profile) =>
  positive(profile?.identPermissionProfile, profile?.ident, profile?.id);
export const isIndividualProfile = (profile) =>
  profile?.individual === true || !!profile?.userAccount;
export const profileOwnerId = (profile) =>
  positive(
    profile?.userAccount?.lifecycleEntity?.identEntity,
    profile?.userAccount?.id,
    profile?.userAccount?.ident,
  );

export const functionId = (entry) =>
  positive(entry?.function?.identFunction, entry?.function?.ident);
export const accessLevelId = (level) =>
  positive(level?.identAccessLevel, level?.ident);

// The catalog defines functions; the role defines membership and access only.
export function roleFunctionSelection(role) {
  return Object.fromEntries(
    (role?.userRoleFunctions || [])
      .filter((entry) => functionId(entry))
      .map((entry) => [
        functionId(entry),
        positive(
          entry.accessLevel?.identAccessLevel,
          entry.accessLevel?.ident,
        ) || "",
      ]),
  );
}

export function roleMatchesDraft(role, values, entries) {
  if (!role) return false;
  if (roleId(values) && roleId(role) !== roleId(values)) return false;
  for (const field of ["shortname", "name", "description"])
    if ((role[field] || "").trim() !== (values[field] || "").trim())
      return false;
  if (
    (role.activationStatus || "Active") !==
      (values.activationStatus || "Active") ||
    !!role.applicableForPOA !== !!values.applicableForPOA
  )
    return false;
  const actual = roleFunctionSelection(role);
  const expected = roleFunctionSelection({ userRoleFunctions: entries });
  return (
    Object.keys(actual).length === Object.keys(expected).length &&
    Object.keys(expected).every((id) => actual[id] === expected[id])
  );
}

export function normalizeUser(record) {
  if (!record || typeof record !== "object") return null;
  const { password, salt, pwdHash, ...user } = record;
  const lifecycle = user.lifecycleEntity || {};
  return {
    ...user,
    id: positive(lifecycle.identEntity, user.id, user.ident),
    identRevision: positive(lifecycle.identRevision, user.identRevision),
    identActivationType: positive(
      lifecycle.activationType?.identActivationType,
      user.identActivationType,
    ),
    permissionProfilesLoaded:
      user.permissionProfilesLoaded ?? Array.isArray(user.permissionProfiles),
    permissionProfiles: Array.isArray(user.permissionProfiles)
      ? user.permissionProfiles
      : [],
  };
}

export function permissionProfileForm(username, roles) {
  if (!username?.trim() || !roles.length || roles.some((role) => !roleId(role)))
    throw new Error("Isi username dan pilih role yang sudah tersimpan.");
  const form = new URLSearchParams({ name: `AKN/${username.trim()}` });
  roles.forEach((role, index) => {
    const prefix = `userRoles[${index}].`;
    form.set(prefix + "identUserRole", String(roleId(role)));
    for (const field of ["shortname", "name", "activationStatus"])
      if (role[field] != null) form.set(prefix + field, String(role[field]));
  });
  return form;
}

export function permissionProfileUpdateForm(profile) {
  if (
    !profileId(profile) ||
    !profile.name?.trim() ||
    !profile.userRoles?.length
  )
    throw new Error("Nama profile dan sedikitnya satu role wajib diisi.");
  const form = permissionProfileForm("profile", profile.userRoles);
  form.set("identPermissionProfile", String(profileId(profile)));
  form.set("name", profile.name.trim());
  if (profile.deactivationDate)
    form.set("deactivationDate", profile.deactivationDate);
  if (profile.userAccount) {
    const owner = positive(
      profile.userAccount.ident,
      profile.userAccount.id,
      profile.userAccount.lifecycleEntity?.identEntity,
    );
    if (!owner)
      throw new Error(
        "Identitas pemilik profile tidak valid. Muat ulang data profile.",
      );
    form.set("userAccount.ident", String(owner));
  }
  return form;
}

const sameIds = (left, right, identify) => {
  const a = [...new Set(left.map(identify))].sort((x, y) => x - y);
  const b = [...new Set(right.map(identify))].sort((x, y) => x - y);
  return a.length === b.length && a.every((id, index) => id === b[index]);
};
export const profileMatchesDraft = (actual, draft) =>
  !!actual &&
  profileId(actual) === profileId(draft) &&
  (actual.name || "").trim() === (draft.name || "").trim() &&
  sameIds(actual.userRoles || [], draft.userRoles || [], roleId);

// Individual profiles are copied by the backend, so their saved ID can change.
export function userProfilesMatch(user, expected) {
  const actual = user?.permissionProfiles || [];
  return (
    user?.permissionProfilesLoaded !== false &&
    actual.length === expected.length &&
    expected.every((profile) =>
      actual.some((saved) =>
        isIndividualProfile(profile)
          ? isIndividualProfile(saved) &&
            profileOwnerId(saved) === user.id &&
            saved.name?.toUpperCase() === profile.name?.toUpperCase() &&
            sameIds(saved.userRoles || [], profile.userRoles || [], roleId)
          : profileId(saved) === profileId(profile),
      ),
    )
  );
}
const uncertainWrite = (error) =>
  !error.status ||
  error.code === "INVALID_API_RESPONSE" ||
  error.status >= 500 ||
  error.status === 408;

async function commitPasswordChange(api, record, values, checkpoint) {
  if (checkpoint.passwordVerified) return record;
  if (!checkpoint.passwordAttempted) {
    try {
      checkpoint.passwordAttempted = true;
      await api.changeUserPassword(record.id, values.password, {
        currentPassword: values.currentPassword,
      });
      checkpoint.passwordSaved = true;
    } catch (error) {
      if (!uncertainWrite(error)) {
        checkpoint.passwordAttempted = false;
        throw error;
      }
      // A lost response may still mean the password was committed. Check login.
    }
  }
  try {
    await api.verifyUserPassword(values.email.trim(), values.password);
    checkpoint.passwordVerified = true;
  } catch {
    throw new Error(
      "Perubahan password belum terverifikasi untuk login. Gunakan Verifikasi ulang; perubahan password tidak dikirim dua kali.",
    );
  }
  return record;
}

// Each checkpoint is set before a write; verification never blindly repeats it.
export async function saveUserChanges(
  api,
  record,
  values,
  profiles,
  checkpoint,
) {
  if (record.permissionProfilesLoaded === false)
    throw new Error(
      "Backend belum mengirim permission profile user. Muat data dari backend terbaru sebelum menyimpan assignment.",
    );
  if (!profiles.length || profiles.some((profile) => !profileId(profile)))
    throw new Error("Pilih sedikitnya satu permission profile yang valid.");
  if (
    profiles.some(
      (profile) =>
        isIndividualProfile(profile) &&
        (!profile.name?.trim() ||
          !profile.userRoles?.length ||
          profile.userRoles.some((role) => !roleId(role))),
    )
  )
    throw new Error(
      "Nama profile individual dan sedikitnya satu role valid wajib diisi.",
    );
  checkpoint.profileUpdates ||= {};
  const passwordChanged = !!values.password;
  if (
    passwordChanged &&
    (typeof api.verifyUserPassword !== "function" ||
      typeof api.changeUserPassword !== "function")
  )
    throw new Error(
      "Verifikasi login untuk password baru belum tersedia. Penyimpanan dibatalkan.",
    );
  for (const profile of profiles) {
    if (isIndividualProfile(profile)) continue;
    const previous = record.permissionProfiles.find(
      (item) => profileId(item) === profileId(profile),
    );
    if (previous && profileMatchesDraft(previous, profile)) continue;
    // Adding a stored profile to a user must not edit that shared profile.
    if (!previous) continue;
    const state = checkpoint.profileUpdates[profileId(profile)];
    if (state === "saved") continue;
    if (state === "unknown") {
      const latest = (await api.getAuthorizedPermissionProfiles()).find(
        (item) => profileId(item) === profileId(profile),
      );
      if (!profileMatchesDraft(latest, profile))
        throw new Error(
          "Perubahan permission profile belum terkonfirmasi. Verifikasi ulang; perubahan tidak dikirim dua kali.",
        );
    } else {
      permissionProfileUpdateForm(profile);
      try {
        checkpoint.profileUpdates[profileId(profile)] = "unknown";
        const saved = await api.updatePermissionProfile(profile);
        if (!profileMatchesDraft(saved, profile))
          throw new Error(
            "Respons permission profile belum sesuai dengan perubahan.",
          );
      } catch (error) {
        if (!uncertainWrite(error))
          delete checkpoint.profileUpdates[profileId(profile)];
        throw error;
      }
    }
    checkpoint.profileUpdates[profileId(profile)] = "saved";
  }
  const detailsChanged =
    ["name", "username", "email"].some(
      (field) => (values[field] || "").trim() !== (record[field] || "").trim(),
    ) ||
    Number(values.activationType) !== Number(record.identActivationType || 1);
  const assignmentChanged = !sameIds(
    profiles,
    record.permissionProfiles,
    profileId,
  );
  const individualChanged = profiles.some(
    (profile) =>
      isIndividualProfile(profile) &&
      !record.permissionProfiles.some((previous) =>
        profileMatchesDraft(previous, profile),
      ),
  );
  if (!detailsChanged && !assignmentChanged && !individualChanged)
    return passwordChanged
      ? commitPasswordChange(api, record, values, checkpoint)
      : record;
  const matches = (user) =>
    user &&
    user.id === record.id &&
    ["name", "username", "email"].every(
      (field) => (user[field] || "").trim() === (values[field] || "").trim(),
    ) &&
    Number(user.identActivationType) === Number(values.activationType) &&
    userProfilesMatch(user, profiles);
  if (!checkpoint.userAttempted) {
    const fresh = await api.freshUser(record.id);
    if (fresh.permissionProfilesLoaded === false)
      throw new Error(
        "Backend belum mengirim permission profile terbaru. Penyimpanan dibatalkan agar assignment tidak tertimpa.",
      );
    try {
      checkpoint.userAttempted = true;
      const {
        password: _password,
        currentPassword: _current,
        ...identityValues
      } = values;
      await api.updateUser(fresh, {
        ...identityValues,
        permissionProfiles: profiles,
      });
    } catch (error) {
      if (!uncertainWrite(error)) checkpoint.userAttempted = false;
      throw error;
    }
  }
  const saved = await api.freshUser(record.id);
  if (!matches(saved))
    throw new Error(
      "Perubahan user belum terkonfirmasi. Verifikasi ulang; penyimpanan tidak diulang.",
    );
  checkpoint.userSaved = true;
  return passwordChanged
    ? commitPasswordChange(api, saved, values, checkpoint)
    : saved;
}

export function userRoleForm(values, entries) {
  if (!values.shortname?.trim() || !values.name?.trim())
    throw new Error("Short name dan nama role wajib diisi.");
  if (!entries.length && !roleId(values))
    throw new Error("Pilih sedikitnya satu function.");
  const form = new URLSearchParams({
    shortname: values.shortname.trim(),
    name: values.name.trim(),
    description: values.description?.trim() || "",
    activationStatus: values.activationStatus || "Active",
    applicableForPOA: String(!!values.applicableForPOA),
    internal: String(!!values.internal),
  });
  if (roleId(values)) form.set("identUserRole", String(roleId(values)));
  entries.forEach((entry, index) => {
    const fn = entry.function;
    const id = positive(fn?.identFunction, fn?.ident);
    const access = Number(entry.accessLevel?.identAccessLevel);
    if (!id || !positive(access))
      throw new Error("Function atau level akses tidak valid.");
    const prefix = `userRoleFunctions[${index}].`;
    form.set(prefix + "function.identFunction", String(id));
    form.set(prefix + "function.functionName", fn.functionName);
    const auth = positive(fn.authLevel?.identAuthLevel, fn.authLevel?.ident);
    if (auth)
      form.set(prefix + "function.authLevel.identAuthLevel", String(auth));
    if (fn.authLevel?.authLevelName)
      form.set(
        prefix + "function.authLevel.authLevelName",
        fn.authLevel.authLevelName,
      );
    form.set(prefix + "accessLevel.identAccessLevel", String(access));
  });
  return form;
}

// One POST creates the user and its individual profile in the same transaction.
export async function provisionUser(
  api,
  values,
  roles,
  checkpoint,
  onProgress = () => {},
  { profiles = [], createProfile = true } = {},
) {
  const publish = (stage) => {
    checkpoint.stage = stage;
    onProgress({ ...checkpoint });
  };
  if (
    profiles.some((profile) => !profileId(profile)) ||
    (!createProfile && !profiles.length)
  )
    throw new Error("Pilih permission profile yang valid.");
  if (createProfile && (!roles.length || roles.some((role) => !roleId(role))))
    throw new Error("Pilih sedikitnya satu role valid.");
  const expected = [
    ...profiles,
    ...(createProfile
      ? [
          {
            identPermissionProfile: 0,
            individual: true,
            name: `AKN/${values.username.trim().toUpperCase()}`,
            userRoles: roles,
          },
        ]
      : []),
  ];
  if (expected.filter(isIndividualProfile).length > 1)
    throw new Error(
      "Gunakan satu permission profile individual untuk setiap user.",
    );
  const findUser = async () => {
    const users = await api.listUsers();
    const matches = users.filter(
      (user) =>
        user.email?.toLowerCase() === values.email.trim().toLowerCase() ||
        user.username?.toLowerCase() === values.username.trim().toLowerCase(),
    );
    if (matches.length > 1)
      throw new Error(
        "Ada beberapa user dengan identitas yang sama. Periksa data sebelum melanjutkan.",
      );
    return matches[0];
  };
  const matchesDraft = (user) =>
    user &&
    user.name === values.name.trim() &&
    user.username === values.username.trim() &&
    user.email === values.email.trim() &&
    userProfilesMatch(user, expected);
  publish("verify");
  const existing = await findUser();
  if (checkpoint.userAttempted) {
    if (!matchesDraft(existing))
      throw new Error(
        "Hasil pembuatan user belum terkonfirmasi atau assignment role belum sesuai. Verifikasi ulang; POST tidak diulang.",
      );
    publish("done");
    return existing;
  }
  if (existing)
    throw new Error(
      "Username atau email sudah terdaftar. User dan profile tidak dibuat ulang.",
    );
  publish("user");
  checkpoint.userAttempted = true;
  try {
    await api.createUser({ ...values, permissionProfiles: expected });
    checkpoint.userSaved = true;
  } catch (error) {
    if (!uncertainWrite(error)) {
      checkpoint.userAttempted = false;
      publish("user-failed");
      throw error;
    }
    checkpoint.userUnknown = true;
  }
  publish("verify");
  const saved = await findUser();
  if (!matchesDraft(saved))
    throw new Error(
      "Hasil pembuatan user belum terkonfirmasi atau assignment role belum sesuai. Verifikasi ulang; POST tidak diulang.",
    );
  publish("done");
  return saved;
}
