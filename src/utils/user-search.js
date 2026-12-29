const text = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
export const assignedRoles = (user) =>
  (user?.permissionProfiles || [])
    .flatMap((profile) => profile?.userRoles || [])
    .filter(Boolean);

export function userMatchesSearch(user, query, field = "all") {
  const needle = text(query);
  if (!needle) return true;
  const values = {
    name: user.name,
    username: user.username,
    email: user.email,
    role: assignedRoles(user)
      .map((role) => `${role.shortname || ""} ${role.name || ""}`)
      .join(" "),
  };
  return text(
    field === "all"
      ? Object.values(values)
          .filter((v) => v != null)
          .join(" ")
      : values[field],
  ).includes(needle);
}
