export const routes = {
  dashboard: "Dashboard",
  report: "Report",
  akun: "Kantong",
  kategori: "Kategori",
  transaksi: "Transaksi",
  anggaran: "Anggaran",
  integrasi: "Integrasi",
  dailyschedule: "Daily Schedule",
  audit: "Audit Trail",
  fileupload: "Upload File",
  users: "Manajemen User",
  userroles: "User Roles",
  apidocs: "Dokumentasi API",
  pengaturan: "Pengaturan",
};
// Authentication permissions, rather than the build mode, decide visibility.
export const isRouteVisible = (route) => Boolean(routes[route]);
export const initialTabs = {
  seq: 2,
  tabs: [{ id: 1, route: "dashboard", params: {}, akunId: null }],
  activeId: 1,
};
export function normalizeTabs(value) {
  if (!value || !Array.isArray(value.tabs)) return initialTabs;
  const ids = new Set();
  const tabs = value.tabs
    .filter(
      (tab) =>
        tab &&
        isRouteVisible(tab.route) &&
        Number.isFinite(tab.id) &&
        !ids.has(tab.id) &&
        ids.add(tab.id),
    )
    .slice(0, 12)
    .map((tab) => ({
      ...tab,
      params: tab.params || {},
      akunId: tab.akunId == null ? null : Number(tab.akunId),
    }));
  if (!tabs.length) return initialTabs;
  return {
    tabs,
    activeId: tabs.some((tab) => tab.id === value.activeId)
      ? value.activeId
      : tabs[0].id,
    seq: Math.max(Number(value.seq) || 1, ...tabs.map((tab) => tab.id + 1)),
  };
}
export function tabsReducer(value, action) {
  const state = normalizeTabs(value);
  switch (action.type) {
    case "reset":
      return initialTabs;
    case "new":
      return state.tabs.length >= 12
        ? state
        : {
            seq: state.seq + 1,
            activeId: state.seq,
            tabs: [
              ...state.tabs,
              { id: state.seq, route: "dashboard", params: {}, akunId: null },
            ],
          };
    case "activate":
      return state.tabs.some((tab) => tab.id === action.id)
        ? { ...state, activeId: action.id }
        : state;
    case "close": {
      const index = state.tabs.findIndex((tab) => tab.id === action.id);
      const tabs = state.tabs.filter((tab) => tab.id !== action.id);
      if (!tabs.length)
        return {
          seq: state.seq + 1,
          activeId: state.seq,
          tabs: [
            { id: state.seq, route: "dashboard", params: {}, akunId: null },
          ],
        };
      return {
        ...state,
        tabs,
        activeId:
          action.id === state.activeId
            ? tabs[Math.min(index, tabs.length - 1)].id
            : state.activeId,
      };
    }
    case "navigate":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === state.activeId
            ? {
                ...tab,
                route: isRouteVisible(action.route) ? action.route : tab.route,
                version: (tab.version || 0) + 1,
                params: action.params || {},
                akunId: action.params?.akunId ?? tab.akunId,
              }
            : tab,
        ),
      };
    case "account":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === state.activeId
            ? {
                ...tab,
                akunId: action.id == null ? null : Number(action.id),
                params: {},
              }
            : tab,
        ),
      };
    default:
      return state;
  }
}
