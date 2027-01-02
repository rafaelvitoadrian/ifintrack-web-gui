import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useRef,
  useSyncExternalStore,
} from "react";
import { API } from "../services/api.js";
import { installPermissionPolicy } from "../services/authorization.js";
import {
  defaults,
  getSnapshot,
  subscribe,
  syncSession,
  tokenInfo,
  normalizeHost,
  updateSession,
} from "./session.js";
import { useResource } from "../hooks/useResource.js";
import { useTabs } from "../hooks/useTabs.js";
import {
  canViewRoute,
  hasPermission,
  needsAccounts,
  permissionIndex,
} from "../utils/permissions.js";
import { Icon } from "../components/Icon.jsx";
import { errorText } from "../utils/errors.js";

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
export function AppProvider({ children }) {
  const session = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const tabs = useTabs();
  const [revision, setRevision] = useState(0);
  const [logs, setLogs] = useState([]);
  const [notice, setNotice] = useState(null);
  const [lastReplay, setLastReplay] = useState(null);
  const sessionKey = `${session.host}\n${session.token}`;
  const permissions = useResource(
    async (signal) => ({
      session: sessionKey,
      index: permissionIndex(
        await API.getAuthorizedPermissionProfiles({ signal }),
      ),
    }),
    [sessionKey, revision],
    !!session.token,
  );
  const permissionsReady =
    !permissions.loading &&
    !permissions.error &&
    permissions.data?.session === sessionKey;
  const access = permissionsReady ? permissions.data.index : null;
  const can = (name, level = "view") =>
    permissionsReady && hasPermission(access, name, level);
  const canRoute = (route) => permissionsReady && canViewRoute(access, route);
  const liveAccess = useRef(null);
  liveAccess.current = {
    session: sessionKey,
    ready: permissionsReady,
    index: access,
  };
  useEffect(
    () =>
      installPermissionPolicy(({ requirements, host, token, path }) => {
        const current = getSnapshot();
        const snapshot = liveAccess.current;
        if (
          !snapshot.ready ||
          snapshot.session !== `${current.host}\n${current.token}` ||
          !current.token ||
          token !== current.token
        )
          return false;
        const target = path?.startsWith("/dailyschedule")
          ? current.dailyScheduleHost
          : current.host;
        if (normalizeHost(host) !== normalizeHost(target)) return false;
        return requirements.every(([menu, level]) =>
          hasPermission(snapshot.index, menu, level),
        );
      }),
    [],
  );
  const accounts = useResource(
    (signal) => API.listAkun({ signal }),
    [session.token, session.host, revision],
    !!session.token && permissionsReady && needsAccounts(access),
  );
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const notify = useCallback(
    (message, tone = "success", brief = tone !== "danger") =>
      setNotice({
        message: message instanceof Error ? errorText(message) : message,
        tone,
        brief,
        id: Date.now(),
      }),
    [],
  );
  // `endSession` also ends the session on the server, for a user who leaves.
  const logout = useCallback(
    (endSession = false) => {
      if (endSession === true) API.logout();
      updateSession({ token: "", loginAt: "", selectedAkun: "" });
      tabs.dispatch({ type: "reset" });
      setLogs([]);
      setLastReplay(null);
    },
    [tabs.dispatch],
  );
  useEffect(
    () =>
      API.onSessionExpired(() => {
        logout();
        notify("Sesi berakhir. Silakan masuk kembali.", "warn");
      }),
    [logout, notify],
  );
  useEffect(() => {
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, []);
  useEffect(
    () =>
      API.onLog((entry) =>
        setLogs((previous) =>
          [
            { ...entry, id: crypto.randomUUID(), at: Date.now() },
            ...previous,
          ].slice(0, 60),
        ),
      ),
    [],
  );
  useEffect(
    () =>
      API.onValidation((error) =>
        // The form that was refused keeps the message; this is only a pointer.
        notify(error.validation.join("\n"), "danger", true),
      ),
    [notify],
  );
  // The last net under every button: no failure may pass in silence.
  useEffect(() => {
    const rejected = ({ reason }) => {
      if (reason instanceof Error && reason.name !== "AbortError")
        notify(reason, "danger");
    };
    window.addEventListener("unhandledrejection", rejected);
    return () => window.removeEventListener("unhandledrejection", rejected);
  }, [notify]);
  // Back online: load what could not be loaded.
  useEffect(() => {
    window.addEventListener("online", refresh);
    return () => window.removeEventListener("online", refresh);
  }, [refresh]);
  useEffect(() => {
    setLogs([]);
    setLastReplay(null);
  }, [session.token, session.host]);
  useEffect(() => {
    // A failure stays until it is read: closed, or replaced by a later notice.
    if (!notice?.brief) return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.tone === "success" ? 4000 : 12000,
    );
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!session.token) return;
    const check = () => {
      const info = tokenInfo();
      if (info?.expiresAt && info.expiresAt.getTime() <= Date.now()) {
        logout();
        notify("Sesi kedaluwarsa. Silakan masuk kembali.", "warn");
      }
    };
    check();
    const timer = setInterval(check, 15000);
    return () => clearInterval(timer);
  }, [session.token, logout, notify]);
  const account = permissionsReady
    ? accounts.data?.find(
        (row) => Number(row.id) === Number(tabs.active.akunId),
      ) || null
    : null;
  const go = (route, params) => {
    if (canRoute(route)) tabs.dispatch({ type: "navigate", route, params });
  };
  const selectAccount = (id) => {
    tabs.dispatch({ type: "account", id });
    updateSession({ selectedAkun: id == null ? "" : String(id) });
  };
  const reset = () => {
    updateSession(defaults);
    logout();
  };
  return (
    <AppContext.Provider
      value={{
        session,
        permissions,
        permissionsReady,
        can,
        canRoute,
        updateSession,
        tabs,
        accounts,
        account,
        go,
        selectAccount,
        refresh,
        revision,
        logout,
        reset,
        notify,
        logs,
        clearLogs: () => setLogs([]),
        lastReplay,
        setLastReplay,
      }}
    >
      <div
        data-theme={session.theme === "light" ? "light" : "dark"}
        className="terminal"
      >
        {children}
        {notice && (
          <div
            className={"toast " + notice.tone}
            role={notice.tone === "danger" ? "alert" : "status"}
          >
            <span style={{ whiteSpace: "pre-line" }}>{notice.message}</span>
            <button
              aria-label="Tutup notifikasi"
              onClick={() => setNotice(null)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
