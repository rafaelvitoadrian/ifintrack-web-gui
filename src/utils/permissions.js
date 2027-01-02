// Source: Mapping_Menu_GUI_With_Function.xlsx, Sheet1 (21 October 2026).
export const menuFunctions = {
  akun: "AkunKeuangan",
  kategori: "Category",
  transaksi: "Transaction",
  integrasi: "Integration",
  apidocs: "API Documentation",
  ai: "AI Chatbot",
  log: "API Logging",
  audit: "AuditTrail",
  dailyschedule: "DailySchedule",
  fileupload: "FileUpload",
  settlement: "SettlementInstruction",
  pengaturan: "SystemProperties",
  users: "UserAccount",
  userroles: "UserRoleManagement",
};
const ranks = { view: 1, initiate: 2, approve: 3 };
const ids = { 2: 1, 3: 2, 4: 3 };
const key = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();
const active = (record) =>
  record &&
  typeof record === "object" &&
  (!record.activationStatus || key(record.activationStatus) === "active");

export function permissionIndex(profiles = []) {
  const result = Object.create(null);
  for (const profile of profiles) {
    if (!active(profile)) continue;
    for (const role of profile?.userRoles || []) {
      if (!active(role)) continue;
      for (const entry of role.userRoleFunctions || []) {
        if (!entry?.function) continue;
        const name = key(entry.function?.functionName);
        const level = entry.accessLevel;
        const rank =
          ranks[key(level?.accessLevelName)] ||
          ids[level?.identAccessLevel ?? level?.ident] ||
          0;
        if (name && rank) result[name] = Math.max(result[name] || 0, rank);
      }
    }
  }
  return result;
}

export function hasPermission(index, functionOrMenu, level = "view") {
  const name = menuFunctions[functionOrMenu] || functionOrMenu;
  const required = ranks[key(level)];
  // Rust also checks UserAccount on these operations.
  if (
    functionOrMenu === "userroles" &&
    !hasPermission(index, "users", required > 1 ? "approve" : "view")
  )
    return false;
  if (
    (["audit", "fileupload"].includes(functionOrMenu) ||
      (functionOrMenu === "integrasi" && required > 1)) &&
    !hasPermission(index, "users", "approve")
  )
    return false;
  return !!required && (index?.[key(name)] || 0) >= required;
}

export function canViewRoute(index, route) {
  // These summaries read all three financial resources.
  if (["dashboard", "report", "anggaran"].includes(route))
    return ["akun", "kategori", "transaksi"].every((menu) =>
      hasPermission(index, menu),
    );
  return !!menuFunctions[route] && hasPermission(index, route);
}

export const needsAccounts = (index) =>
  ["akun", "kategori", "transaksi"].some((menu) => hasPermission(index, menu));

export const toolMenu = (tool) =>
  ({
    create_account: "akun",
    update_account: "akun",
    create_category: "kategori",
    update_category: "kategori",
    create_transaction: "transaksi",
    update_transaction: "transaksi",
  })[tool];
