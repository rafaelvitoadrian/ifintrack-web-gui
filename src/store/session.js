import { CFG } from "../services/config.js";

export const defaults = {
  host: CFG.defaultHost,
  identity: "",
  token: "",
  loginAt: "",
  selectedAkun: "",
  sidebarCollapsed: "0",
  theme: "light",
  dailyScheduleHost: CFG.dailySchedule.defaultHost,
};
const listeners = new Set();
const read = (key) => {
  if (key === "dailyScheduleHost" && CFG.dailySchedule.session)
    return defaults.dailyScheduleHost;
  try {
    return globalThis.localStorage?.getItem("fintrack." + key) ?? defaults[key];
  } catch {
    return defaults[key];
  }
};
let state = Object.fromEntries(
  Object.keys(defaults).map((key) => [key, read(key)]),
);
// A saved address the site no longer forwards to would fail every request.
const allowedHosts = globalThis.window?.__AKUN_RUNTIME__?.allowedHosts;
if (allowedHosts && !allowedHosts.includes(state.host))
  state = { ...state, host: defaults.host, token: "" };
export const getSnapshot = () => state;
export const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function updateSession(patch) {
  if (CFG.dailySchedule.session && "dailyScheduleHost" in patch)
    patch = { ...patch, dailyScheduleHost: defaults.dailyScheduleHost };
  state = { ...state, ...patch };
  Object.entries(patch).forEach(([key, value]) => {
    try {
      if (value === "" || value == null)
        globalThis.localStorage?.removeItem("fintrack." + key);
      else globalThis.localStorage?.setItem("fintrack." + key, String(value));
    } catch {
      /* Keep in-memory state when storage is unavailable. */
    }
  });
  listeners.forEach((listener) => listener());
}
export function syncSession(event) {
  if (event.key && !event.key.startsWith("fintrack.")) return;
  state = Object.fromEntries(
    Object.keys(defaults).map((key) => [key, read(key)]),
  );
  listeners.forEach((listener) => listener());
}
export function tokenInfo(session = state) {
  if (!session.token) return null;
  let payload = null;
  try {
    const encoded = session.token
      .split(".")[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    payload = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(
          atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
          (c) => c.charCodeAt(0),
        ),
      ),
    );
  } catch {
    /* Non-JWT tokens use the server TTL fallback. */
  }
  const loginAt = Number(session.loginAt);
  return {
    raw: session.token,
    payload,
    subject: payload?.sub,
    loginAt: loginAt ? new Date(loginAt) : null,
    expiresAt: payload?.exp
      ? new Date(payload.exp * 1000)
      : loginAt
        ? new Date(loginAt + CFG.tokenTtlMinutes * 60000)
        : null,
  };
}
export const normalizeHost = (raw, fallback = CFG.defaultHost) => {
  const value = String(raw || fallback).trim();
  const url = new URL(/^https?:\/\//i.test(value) ? value : "http://" + value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Gunakan URL HTTP/HTTPS tanpa kredensial, query, atau fragment.",
    );
  return url.href.replace(/\/+$/, "");
};
export const Store = {
  getHost: () => state.host,
  getIdentity: () => state.identity,
  getToken: () => state.token,
  getDailyScheduleHost: () => state.dailyScheduleHost,
};
