import test from "node:test";
import assert from "node:assert/strict";
import { API } from "../src/services/api.js";
import { installPermissionPolicy } from "../src/services/authorization.js";
// Contract fixtures run as an authorized administrator; permission denials have their own suite.
installPermissionPolicy(() => true);
import { Payload } from "../src/utils/payload.js";
import {
  normalizeUser,
  permissionProfileForm,
  userRoleForm,
  provisionUser,
  roleFunctionSelection,
  roleMatchesDraft,
  permissionProfileUpdateForm,
  saveUserChanges,
  userProfilesMatch,
} from "../src/utils/users.js";

const role = {
  identUserRole: 17,
  shortname: "Operator",
  name: "Operator",
  activationStatus: "Active",
};
const values = {
  name: "User Uji",
  username: "user-uji",
  email: "user-uji@example.test",
  password: "test-only-password",
  activationType: 1,
};
const created = () => ({
  ...values,
  id: 91,
  permissionProfiles: [{ identPermissionProfile: 61, userRoles: [role] }],
});

test("role membership uses function IDs and preserves assigned access independently of auth level", () => {
  assert.deepEqual(roleFunctionSelection(), {});
  assert.deepEqual(
    roleFunctionSelection({
      userRoleFunctions: [
        {
          function: { identFunction: "31", authLevel: { identAuthLevel: 8 } },
          accessLevel: { identAccessLevel: "4" },
        },
        { function: { ident: 32 }, accessLevel: { ident: 3 } },
        {
          function: { identFunction: 33 },
          accessLevel: { identAccessLevel: 99 },
        },
        { function: { identFunction: 34 } },
        { function: {} },
      ],
    }),
    { 31: 4, 32: 3, 33: 99, 34: "" },
  );
});

test("all roles and auth levels use their new endpoints and accept raw or wrapped arrays", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return String(url).endsWith("/fetchUserRoles")
      ? Response.json([role])
      : Response.json({ data: [{ identAuthLevel: 8, authLevelName: "Dual" }] });
  };
  assert.deepEqual(await API.getAllUserRoles(), [role]);
  assert.equal((await API.getAuthLevels())[0].authLevelName, "Dual");
  assert.match(urls[0], /\/api\/v2\/user\/fetchUserRoles$/);
  assert.match(urls[1], /\/api\/v2\/user\/getAuthLevels$/);
});

test("role edit serializer preserves identity and API access IDs and permits removing all grants", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), ...options });
    return String(url).endsWith("/getAccessLevels")
      ? Response.json({
          data: [{ identAccessLevel: 44, accessLevelName: "Approve custom" }],
        })
      : Response.json(role);
  };
  assert.equal((await API.getAccessLevels())[0].identAccessLevel, 44);
  const entry = {
    function: { identFunction: 31, functionName: "AccountGroup" },
    accessLevel: { identAccessLevel: 44 },
  };
  await API.updateUserRole({ ...role, internal: true }, [entry]);
  assert.match(requests[1].url, /\/update-user-role$/);
  assert.equal(requests[1].method, "PUT");
  assert.match(requests[1].headers["Content-Type"], /x-www-form-urlencoded/);
  assert.equal(requests[1].body.get("identUserRole"), "17");
  assert.equal(requests[1].body.get("internal"), "true");
  assert.equal(
    requests[1].body.get("userRoleFunctions[0].accessLevel.identAccessLevel"),
    "44",
  );
  assert.equal(
    userRoleForm(role, []).has("userRoleFunctions[0].function.identFunction"),
    false,
  );
  assert.throws(
    () => API.updateUserRole({ shortname: "New", name: "New" }, [entry]),
    /ID role/,
  );
  assert.throws(
    () =>
      userRoleForm(role, [{ ...entry, accessLevel: { identAccessLevel: 0 } }]),
    /tidak valid/,
  );
});

test("uncertain role writes are confirmed only when identity, details and every grant match", () => {
  const entries = [
    { function: { identFunction: 31 }, accessLevel: { identAccessLevel: 4 } },
  ];
  const saved = { ...role, userRoleFunctions: entries };
  assert.equal(roleMatchesDraft(saved, role, entries), true);
  assert.equal(
    roleMatchesDraft({ ...saved, identUserRole: 18 }, role, entries),
    false,
  );
  assert.equal(
    roleMatchesDraft({ ...saved, name: "Old" }, role, entries),
    false,
  );
  assert.equal(
    roleMatchesDraft({ ...saved, applicableForPOA: true }, role, entries),
    false,
  );
  assert.equal(
    roleMatchesDraft(
      { ...saved, activationStatus: "Suspended" },
      role,
      entries,
    ),
    false,
  );
  assert.equal(
    roleMatchesDraft({ ...saved, userRoleFunctions: [] }, role, entries),
    false,
  );
  assert.equal(
    roleMatchesDraft(
      {
        ...saved,
        userRoleFunctions: [
          { ...entries[0], accessLevel: { identAccessLevel: 2 } },
        ],
      },
      role,
      entries,
    ),
    false,
  );
});

test("Users DTO uses lifecycle identity, preserves profiles and excludes credential fields", () => {
  const user = normalizeUser({
    ident: 0,
    lifecycleEntity: {
      identEntity: 91,
      identRevision: 92,
      activationType: { identActivationType: 1 },
    },
    password: "hash",
    salt: "salt",
    pwdHash: "hash",
    permissionProfiles: created().permissionProfiles,
  });
  assert.equal(user.id, 91);
  assert.equal(user.identRevision, 92);
  assert.equal(user.password, undefined);
  const payload = Payload.userUpdate(user, {
    name: "Baru",
    email: values.email,
  });
  assert.deepEqual(payload.permissionProfiles, [
    { identPermissionProfile: 61 },
  ]);
  assert.equal(payload.password, undefined);
  assert.equal(payload.lifecycleEntity.identEntity, 91);
  assert.deepEqual(Payload.userCreate(created()).permissionProfiles, [
    { identPermissionProfile: 61 },
  ]);
  assert.throws(
    () =>
      Payload.userUpdate(
        { ...user, permissionProfiles: [{ identPermissionProfile: 0 }] },
        values,
      ),
    /profile tidak valid/,
  );
});

test("omitted permission profiles are unknown rather than an explicit empty assignment", () => {
  const omitted = normalizeUser({ id: 115, username: "vito" });
  assert.equal(omitted.permissionProfilesLoaded, false);
  assert.equal(normalizeUser(omitted).permissionProfilesLoaded, false);
  assert.equal(
    normalizeUser({ id: 115, permissionProfiles: null })
      .permissionProfilesLoaded,
    false,
  );
  assert.equal(
    normalizeUser({ id: 115, permissionProfiles: [] }).permissionProfilesLoaded,
    true,
  );
  assert.throws(
    () =>
      Payload.userUpdate(omitted, { name: "Vito", email: "vito@example.test" }),
    /belum diterima/,
  );
});

test("a fresh response missing permissions cannot erase known profile assignments", async () => {
  const record = {
    ...created(),
    identActivationType: 1,
    permissionProfilesLoaded: true,
  };
  const api = {
    freshUser: async () =>
      normalizeUser({ id: record.id, username: record.username }),
    updateUser: async () =>
      assert.fail("Unknown permission data must not be written"),
  };
  await assert.rejects(
    saveUserChanges(
      api,
      record,
      { ...values, password: undefined, name: "Updated", activationType: 1 },
      record.permissionProfiles,
      {},
    ),
    /belum mengirim permission/,
  );
});

test("profile and role writers use Spring form binding with selected function access levels", () => {
  const profile = permissionProfileForm(values.username, [role]);
  assert.equal(profile.get("name"), "AKN/user-uji");
  assert.equal(profile.get("userRoles[0].identUserRole"), "17");
  assert.equal(profile.has("userAccount"), false);
  const form = userRoleForm(
    { shortname: "New_Operator", name: "New operator" },
    [
      {
        function: {
          identFunction: 33,
          functionName: "AccountGroup",
          authLevel: { identAuthLevel: 8, authLevelName: "Dual" },
        },
        accessLevel: { identAccessLevel: 4 },
      },
    ],
  );
  assert.equal(form.get("userRoleFunctions[0].function.identFunction"), "33");
  assert.equal(
    form.get("userRoleFunctions[0].accessLevel.identAccessLevel"),
    "4",
  );
  assert.equal(
    form.get("userRoleFunctions[0].function.authLevel.identAuthLevel"),
    "8",
    "auth and access IDs have different meanings",
  );
  assert.throws(() => userRoleForm({ shortname: "New", name: "New" }, []));
});

test("API accepts raw Users arrays and sends form profiles before a JSON user", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), ...options });
    if (String(url).includes("create-permission-profile"))
      return Response.json({ identPermissionProfile: 61 });
    if (String(url).includes("create-user-role")) return Response.json(role);
    if (options.method === "POST") return Response.json({ id: 91 });
    return Response.json([
      { ident: 0, lifecycleEntity: { identEntity: 91 }, email: values.email },
    ]);
  };
  assert.equal((await API.listUsers())[0].id, 91);
  await API.createPermissionProfile(values.username, [role]);
  await API.createUser({
    ...values,
    permissionProfiles: [{ identPermissionProfile: 61 }],
  });
  await API.getUserRoles("Ac_Op");
  assert.match(requests[1].headers["Content-Type"], /x-www-form-urlencoded/);
  assert.ok(requests[1].body instanceof URLSearchParams);
  assert.deepEqual(JSON.parse(requests[2].body).permissionProfiles, [
    { identPermissionProfile: 61 },
  ]);
  assert.match(decodeURIComponent(requests[3].url), /getUserRoles\/\*Ac_Op\*/);
});

function fixture() {
  const calls = [];
  let users = [];
  const api = {
    listUsers: async () => {
      calls.push("lookup");
      return users;
    },
    createPermissionProfile: async () => {
      calls.push("profile");
      return { identPermissionProfile: 61 };
    },
    createUser: async (input) => {
      calls.push("user");
      users = [
        {
          ...created(),
          permissionProfiles: input.permissionProfiles.map((profile) =>
            profile.identPermissionProfile === 0
              ? {
                  ...profile,
                  identPermissionProfile: 61,
                  individual: true,
                  userAccount: { lifecycleEntity: { identEntity: 91 } },
                }
              : {
                  ...created().permissionProfiles[0],
                  identPermissionProfile: profile.identPermissionProfile,
                },
          ),
        },
      ];
    },
  };
  return {
    api,
    calls,
    setUsers: (next) => {
      users = next;
    },
  };
}

test("existing permission profiles can be assigned without creating another profile", async () => {
  const f = fixture(),
    checkpoint = {};
  const user = await provisionUser(f.api, values, [], checkpoint, () => {}, {
    createProfile: false,
    profiles: [{ identPermissionProfile: 61 }],
  });
  assert.equal(user.id, 91);
  assert.equal(f.calls.includes("profile"), false);
});

test("profile edits preserve owner and role IDs while user payloads accept explicit profile assignments", () => {
  const form = permissionProfileUpdateForm({
    identPermissionProfile: 60,
    name: "AKN/tester",
    userRoles: [role],
    userAccount: { ident: 91 },
  });
  assert.equal(form.get("userAccount.ident"), "91");
  assert.equal(form.get("identPermissionProfile"), "60");
  assert.equal(form.get("userRoles[0].identUserRole"), "17");
  assert.throws(
    () =>
      permissionProfileUpdateForm({
        identPermissionProfile: 60,
        name: "Profile",
        userRoles: [],
      }),
    /role wajib/,
  );
  const payload = Payload.userUpdate(created(), {
    ...values,
    permissionProfiles: [{ identPermissionProfile: 62 }],
  });
  assert.deepEqual(payload.permissionProfiles, [
    { identPermissionProfile: 62 },
  ]);
  assert.equal(payload.password, undefined);
});

test("profile-only changes do not write the user and an uncertain profile PUT is verified before continuation", async () => {
  const record = created();
  record.permissionProfiles[0].name = "Before";
  const profile = { ...record.permissionProfiles[0], name: "After" };
  const checkpoint = {};
  let writes = 0,
    visible = false;
  const api = {
    updatePermissionProfile: async () => {
      writes++;
      throw new Error("Connection lost");
    },
    getAuthorizedPermissionProfiles: async () => [
      visible ? profile : record.permissionProfiles[0],
    ],
    updateUser: async () =>
      assert.fail("Profile-only edits must not write user"),
  };
  const input = { ...values, password: undefined, activationType: 1 };
  record.identActivationType = 1;
  await assert.rejects(
    saveUserChanges(api, record, input, [profile], checkpoint),
  );
  await assert.rejects(
    saveUserChanges(api, record, input, [profile], checkpoint),
    /belum terkonfirmasi/,
  );
  visible = true;
  await saveUserChanges(api, record, input, [profile], checkpoint);
  assert.equal(writes, 1);
});

test("user edit preserves password omission and verifies a lost response without repeating PUT", async () => {
  const record = { ...created(), identActivationType: 1 };
  const input = {
    name: "Updated",
    username: values.username,
    email: values.email,
    activationType: 1,
  };
  const checkpoint = {};
  let writes = 0,
    visible = false;
  const api = {
    freshUser: async () => (visible ? { ...record, ...input } : record),
    updateUser: async (_record, fields) => {
      writes++;
      assert.equal(fields.password, undefined);
      throw new Error("Connection lost");
    },
  };
  await assert.rejects(
    saveUserChanges(api, record, input, record.permissionProfiles, checkpoint),
  );
  await assert.rejects(
    saveUserChanges(api, record, input, record.permissionProfiles, checkpoint),
    /belum terkonfirmasi/,
  );
  visible = true;
  await saveUserChanges(
    api,
    record,
    input,
    record.permissionProfiles,
    checkpoint,
  );
  assert.equal(writes, 1);
});

test("password-only edits verify login without a Users PUT or storing passwords in checkpoints", async () => {
  const record = { ...created(), identActivationType: 1 };
  const input = { ...values, password: "new-test-secret", activationType: 1 };
  const checkpoint = {};
  let writes = 0,
    logins = 0;
  const api = {
    freshUser: async () => record,
    updateUser: async () =>
      assert.fail("Password-only edits must not update identity"),
    changeUserPassword: async (id, password) => {
      writes++;
      assert.equal(id, record.id);
      assert.equal(password, input.password);
    },
    verifyUserPassword: async (identity, password) => {
      logins++;
      assert.equal(identity, input.email);
      assert.equal(password, input.password);
    },
  };
  await saveUserChanges(
    api,
    record,
    input,
    record.permissionProfiles,
    checkpoint,
  );
  await saveUserChanges(
    api,
    record,
    input,
    record.permissionProfiles,
    checkpoint,
  );
  assert.equal(writes, 1);
  assert.equal(logins, 1);
  assert.equal(checkpoint.passwordVerified, true);
  assert.doesNotMatch(JSON.stringify(checkpoint), /new-test-secret/);
});

test("unconfirmed password edits verify login again without repeating the password write", async () => {
  const record = { ...created(), identActivationType: 1 };
  const input = { ...values, password: "new-test-secret", activationType: 1 };
  const checkpoint = {};
  let writes = 0,
    canLogin = false;
  const api = {
    freshUser: async () => record,
    changeUserPassword: async () => {
      writes++;
      throw new Error("Response lost");
    },
    verifyUserPassword: async () => {
      if (!canLogin) throw new Error("Login unavailable");
    },
  };
  await assert.rejects(
    saveUserChanges(api, record, input, record.permissionProfiles, checkpoint),
    /Perubahan password belum terverifikasi/,
  );
  canLogin = true;
  await saveUserChanges(
    api,
    record,
    input,
    record.permissionProfiles,
    checkpoint,
  );
  assert.equal(writes, 1);
});

test("invalid profile edits stay editable and never start a write checkpoint", async () => {
  const record = { ...created(), identActivationType: 1 };
  record.permissionProfiles[0].name = "Before";
  const checkpoint = {};
  const api = {
    updatePermissionProfile: async () =>
      assert.fail("Invalid profile must not be sent"),
  };
  await assert.rejects(
    saveUserChanges(
      api,
      record,
      { ...values, password: undefined, activationType: 1 },
      [{ ...record.permissionProfiles[0], userRoles: [] }],
      checkpoint,
    ),
    /role wajib/,
  );
  assert.deepEqual(checkpoint.profileUpdates, {});
});

test("atomic creation saves the individual profile in the same POST and never creates a shared profile", async () => {
  const f = fixture(),
    checkpoint = {};
  const result = await provisionUser(f.api, values, [role], checkpoint);
  assert.equal(result.id, 91);
  assert.equal(result.permissionProfiles[0].individual, true);
  assert.equal(checkpoint.stage, "done");
  assert.deepEqual(f.calls, ["lookup", "user", "lookup"]);
  assert.doesNotMatch(JSON.stringify(checkpoint), /test-only-password/);
});

test("known validation failures leave create fields editable and allow an explicit retry", async () => {
  const f = fixture(),
    checkpoint = {};
  let posts = 0;
  const create = f.api.createUser;
  f.api.createUser = async (input) => {
    if (++posts === 1)
      throw Object.assign(new Error("Invalid name"), { status: 400 });
    return create(input);
  };
  await assert.rejects(provisionUser(f.api, values, [role], checkpoint));
  assert.equal(checkpoint.userAttempted, false);
  await provisionUser(f.api, values, [role], checkpoint);
  assert.equal(posts, 2);
  assert.equal(f.calls.includes("profile"), false);
});

test("uncertain creation only re-reads and does not repeat POST until the user is verified", async () => {
  const f = fixture(),
    checkpoint = {};
  let posts = 0;
  f.api.createUser = async () => {
    posts++;
    throw new Error("Response lost");
  };
  await assert.rejects(
    provisionUser(f.api, values, [role], checkpoint),
    /POST tidak diulang/,
  );
  await assert.rejects(
    provisionUser(f.api, values, [role], checkpoint),
    /POST tidak diulang/,
  );
  f.setUsers([
    {
      ...created(),
      permissionProfiles: [
        {
          identPermissionProfile: 61,
          name: "AKN/USER-UJI",
          individual: true,
          userAccount: { lifecycleEntity: { identEntity: 91 } },
          userRoles: [role],
        },
      ],
    },
  ]);
  assert.equal((await provisionUser(f.api, values, [role], checkpoint)).id, 91);
  assert.equal(posts, 1);
});

test("a lost POST response with a persisted user is verified in the same submission", async () => {
  const f = fixture(),
    checkpoint = {};
  const create = f.api.createUser;
  f.api.createUser = async (input) => {
    await create(input);
    throw new Error("Body interrupted");
  };
  const saved = await provisionUser(f.api, values, [role], checkpoint);
  assert.equal(saved.id, 91);
  assert.equal(f.calls.filter((call) => call === "user").length, 1);
});

test("duplicate identities and unverified role assignments never trigger another write", async () => {
  const duplicate = fixture();
  duplicate.setUsers([created()]);
  await assert.rejects(
    provisionUser(duplicate.api, values, [role], {}),
    /sudah terdaftar/,
  );
  assert.deepEqual(duplicate.calls, ["lookup"]);
  const f = fixture(),
    checkpoint = {};
  f.api.createUser = async () => {
    f.calls.push("user");
    f.setUsers([{ ...created(), permissionProfiles: [] }]);
  };
  await assert.rejects(
    provisionUser(f.api, values, [role], checkpoint),
    /assignment role belum sesuai/,
  );
  await assert.rejects(
    provisionUser(f.api, values, [role], checkpoint),
    /POST tidak diulang/,
  );
  assert.equal(f.calls.filter((call) => call === "user").length, 1);
});

test("JSON payloads create inline individuals and update existing individuals without serializing credentials", () => {
  const individual = {
    identPermissionProfile: 0,
    name: "AKN/CUSTOMER",
    individual: true,
    userRoles: [role],
  };
  const create = Payload.userCreate({
    ...values,
    permissionProfiles: [individual],
  });
  assert.equal(create.permissionProfiles[0].identPermissionProfile, 0);
  assert.equal(create.permissionProfiles[0].userRoles[0].identUserRole, 17);
  assert.equal(create.permissionProfiles[0].userAccount, undefined);
  const profile = {
    ...individual,
    identPermissionProfile: 95,
    userAccount: {
      ident: 0,
      lifecycleEntity: { identEntity: 91 },
      password: "do-not-send",
    },
  };
  const update = Payload.userUpdate(created(), {
    name: values.name,
    username: values.username,
    email: values.email,
    permissionProfiles: [profile],
  });
  assert.deepEqual(update.permissionProfiles[0].userAccount, { ident: 91 });
  assert.equal(update.permissionProfiles[0].identPermissionProfile, 95);
  assert.equal(update.password, undefined);
  assert.doesNotMatch(JSON.stringify(update), /do-not-send/);
});

test("editing individual roles uses PUT Users with the existing profile ID and verifies the copied profile", async () => {
  const original = {
    identPermissionProfile: 95,
    name: "AKN/USER-UJI",
    individual: true,
    userAccount: { lifecycleEntity: { identEntity: 91 } },
    userRoles: [role],
  };
  const record = {
    ...created(),
    identActivationType: 1,
    permissionProfiles: [original],
  };
  const draft = {
    ...original,
    userRoles: [role, { identUserRole: 12, shortname: "Administration" }],
  };
  let current = record,
    writes = 0;
  const api = {
    freshUser: async () => current,
    updatePermissionProfile: async () =>
      assert.fail("Individual edits must use Users"),
    updateUser: async (fresh, fields) => {
      writes++;
      const json = Payload.userUpdate(fresh, fields);
      assert.equal(json.permissionProfiles[0].identPermissionProfile, 95);
      assert.equal(json.lifecycleEntity.identEntity, 91);
      current = {
        ...record,
        permissionProfiles: [{ ...draft, identPermissionProfile: 97 }],
      };
    },
  };
  const result = await saveUserChanges(
    api,
    record,
    {
      name: values.name,
      username: values.username,
      email: values.email,
      activationType: 1,
    },
    [draft],
    {},
  );
  assert.equal(result.permissionProfiles[0].identPermissionProfile, 97);
  assert.equal(writes, 1);
  assert.equal(
    userProfilesMatch(
      {
        ...result,
        permissionProfiles: [
          { ...draft, identPermissionProfile: 98, userRoles: [role] },
        ],
      },
      [draft],
    ),
    false,
  );
  assert.equal(
    userProfilesMatch(
      {
        ...result,
        permissionProfiles: [{ ...draft, userAccount: { ident: 999 } }],
      },
      [draft],
    ),
    false,
  );
});
