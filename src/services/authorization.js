import { toolMenu } from "../utils/permissions.js";

// No business mutation is allowed before the authenticated application installs its policy.
let policy = () => false;

export function installPermissionPolicy(check) {
  if (typeof check !== "function")
    throw new TypeError("Permission policy wajib berupa function.");
  const previous = policy;
  policy = check;
  return () => {
    if (policy === check) policy = previous;
  };
}

function deny() {
  const error = new Error("Permission profile tidak mengizinkan tindakan ini.");
  error.status = 403;
  error.code = "FRONTEND_PERMISSION_DENIED";
  throw error;
}

function requirePermissions(requirements, context) {
  if (!requirements || !policy({ ...context, requirements })) deny();
}

export function assertRequestPermission(method, rawPath, context) {
  let path;
  try {
    path = decodeURIComponent(String(rawPath).split(/[?#]/)[0])
      .replace(/\/{2,}/g, "/")
      .replace(/\/+$/, "");
  } catch {
    deny();
  }
  const verb = String(method).toUpperCase();
  if (
    verb === "POST" &&
    ["/api/v1/user/loginv2", "/api/v1/user/logout"].includes(path)
  )
    return;
  // The server allows this for the user's own ID; other IDs need UserAccount.
  if (
    context?.ownPassword &&
    verb === "POST" &&
    path === "/api/v2/user/change-password"
  )
    return requirePermissions([], { ...context, path });
  const replay = path === "/api/v1/integration";
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(verb) && !replay) return;
  let menu;
  let level = "initiate";
  if (/^\/api\/v1\/akunkeuangan(?:\/|$)/.test(path)) menu = "akun";
  else if (/^\/api\/v1\/category(?:\/|$)/.test(path)) menu = "kategori";
  else if (
    /^\/api\/v1\/(?:transaksikeuangan|transfer|budget)(?:\/|$)/.test(path)
  )
    menu = "transaksi";
  else if (replay) menu = "integrasi";
  else if (/^\/api\/v2\/user\/(?:create|update|delete)-user-role$/.test(path))
    menu = "userroles";
  else if (/^\/api\/v2\/user(?:\/|$)/.test(path)) menu = "users";
  else if (/^\/fileupload(?:\/|$)/.test(path)) menu = "fileupload";
  else if (/^\/dailyschedule(?:\/|$)/.test(path)) {
    menu = "dailyschedule";
    if (/\/forcedRun$/i.test(path)) level = "approve";
  }
  if (menu === "users") level = "approve";
  const required = menu ? [[menu, level]] : null;
  if (["userroles", "integrasi", "fileupload"].includes(menu))
    required.push(["users", "approve"]);
  requirePermissions(required, { ...context, path });
}

export function assertToolPermission(tool, context) {
  const menu = toolMenu(tool);
  requirePermissions(
    menu
      ? [
          ["ai", "initiate"],
          [menu, "initiate"],
        ]
      : null,
    context,
  );
}
