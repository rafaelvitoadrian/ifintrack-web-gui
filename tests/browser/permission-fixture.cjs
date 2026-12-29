const names = [
  "AkunKeuangan",
  "Category",
  "Transaction",
  "Integration",
  "API Documentation",
  "AI Chatbot",
  "API Logging",
  "AuditTrail",
  "DailySchedule",
  "FileUpload",
  "SettlementInstruction",
  "SystemProperties",
  "UserAccount",
  "UserRoleManagement",
];
exports.permissionProfiles = (
  grants = Object.fromEntries(names.map((name) => [name, "Approve"])),
) => [
  {
    identPermissionProfile: 900,
    name: "Fixture Authorization",
    userRoles: [
      {
        activationStatus: "Active",
        userRoleFunctions: Object.entries(grants).map(([name, level]) => ({
          function: { functionName: name },
          accessLevel: { accessLevelName: level },
        })),
      },
    ],
  },
];
