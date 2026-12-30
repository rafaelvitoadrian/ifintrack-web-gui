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

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
export function AppProvider({ children }) {
  const session = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const tabs = useTabs();
  const [revision, setRevision] = useState(0);
  const [logs, setLogs] = useState([]);
  const [notice, setNotice] = useState(null);
  const [lastReplay, setLastReplay] = useState(null);
  const [toolPermissionState, setToolPermissionState] = useState({
    session: "",
    scopes: [],
  });
  const toolSession = `${session.host}\n${session.token}`;
  const liveChatSession = useRef(toolSession);
  liveChatSession.current = toolSession;
  const [chatState, setChatState] = useState({
    session: "",
    messages: [],
    history: [],
  });
  const setChatMessages = useCallback(
    (update) =>
      setChatState((previous) => {
        if (liveChatSession.current !== toolSession) return previous;
        const current =
          previous.session === toolSession
            ? previous
            : { session: toolSession, messages: [], history: [] };
        const messages =
          typeof update === "function" ? update(current.messages) : update;
        return { ...current, messages: messages.slice(-80) };
      }),
    [toolSession],
  );
  const setChatHistory = useCallback(
    (update) =>
      setChatState((previous) => {
        if (liveChatSession.current !== toolSession) return previous;
        const current =
          previous.session === toolSession
            ? previous
            : { session: toolSession, messages: [], history: [] };
        const history =
          typeof update === "function" ? update(current.history) : update;
        return { ...current, history: history.slice(-40) };
      }),
    [toolSession],
  );
  const toolApprovals =
    toolPermissionState.session === toolSession
      ? toolPermissionState.scopes
      : [];
  const grantToolApproval = (scope) =>
    setToolPermissionState((previous) => ({
      session: toolSession,
      scopes: [
        ...new Set([
          ...(previous.session === toolSession ? previous.scopes : []),
          scope,
        ]),
      ],
    }));
  const revokeToolApprovals = () =>
    setToolPermissionState({ session: "", scopes: [] });
  const permissions = useResource(
    async (signal) => ({
      session: toolSession,
      index: permissionIndex(
        await API.getAuthorizedPermissionProfiles({ signal }),
      ),
    }),
    [toolSession, revision],
    !!session.token,
  );
  const permissionsReady =
    !permissions.loading &&
    !permissions.error &&
    permissions.data?.session === toolSession;
  const access = permissionsReady ? permissions.data.index : null;
  const can = (name, level = "view") =>
    permissionsReady && hasPermission(access, name, level);
  const canRoute = (route) => permissionsReady && canViewRoute(access, route);
  const liveAccess = useRef(null);
  liveAccess.current = {
    session: toolSession,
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
    (message, tone = "success") => setNotice({ message, tone, id: Date.now() }),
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
      setToolPermissionState({ session: "", scopes: [] });
      setChatState({ session: "", messages: [], history: [] });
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
        notify(error.validation.join("\n"), "danger"),
      ),
    [notify],
  );
  useEffect(() => {
    setLogs([]);
    setLastReplay(null);
    setChatState({ session: toolSession, messages: [], history: [] });
  }, [session.token, session.host]);
  useEffect(() => {
    if (!notice) return;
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
        toolApprovals,
        grantToolApproval,
        revokeToolApprovals,
        chatMessages:
          chatState.session === toolSession ? chatState.messages : [],
        chatHistory: chatState.session === toolSession ? chatState.history : [],
        setChatMessages,
        setChatHistory,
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
