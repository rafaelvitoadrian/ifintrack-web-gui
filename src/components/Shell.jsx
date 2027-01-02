import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useApp } from "../store/AppProvider.jsx";
import { routes } from "../utils/tabs.js";
import { AccountPicker } from "./AccountPicker.jsx";
import { AIChat } from "./AIChat.jsx";
import {
  Button,
  DataTable,
  Json,
  KeyValues,
  Notice,
  useDialogs,
} from "./ui.jsx";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { Brand, Icon } from "./Icon.jsx";

const labels = {
  ...routes,
  dashboard: "Beranda",
  akun: "Kantong",
  report: "Laporan & Analitik",
};
const primary = [
  "dashboard",
  "transaksi",
  "akun",
  "kategori",
  "anggaran",
  "report",
  "dailyschedule",
];
const secondary = [
  "integrasi",
  "audit",
  "fileupload",
  "users",
  "userroles",
  "apidocs",
];

function onConnection(listener) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
const isOnline = () => navigator.onLine;

export function Shell({ children }) {
  const online = useSyncExternalStore(onConnection, isOnline);
  const {
    session,
    updateSession,
    tabs,
    account,
    accounts,
    go,
    logout,
    notify,
    logs,
    clearLogs,
    can,
    canRoute,
    permissionsReady,
  } = useApp();
  const visibleTabs = tabs.tabs.filter((tab) => canRoute(tab.route));
  const dialogs = useDialogs();
  const [query, setQuery] = useState("");
  const [chat, setChat] = useState("closed");
  const [logOpen, setLogOpen] = useState(false);
  const searchRef = useRef(null);
  const searchBox = useRef(null);
  const mobileRef = useRef(null);
  const activeTabRef = useRef(null);

  useEffect(() => {
    const keydown = (event) => {
      const editing =
        ["INPUT", "TEXTAREA", "SELECT"].includes(event.target?.tagName) ||
        event.target?.isContentEditable;
      if (
        event.key === "/" &&
        !editing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.target?.closest?.("dialog[open]")
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (
        event.altKey &&
        event.key.toLowerCase() === "t" &&
        permissionsReady &&
        Object.keys(routes).some(canRoute)
      ) {
        event.preventDefault();
        tabs.dispatch({ type: "new" });
      }
      if (event.key === "Escape") setQuery("");
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [tabs.dispatch, permissionsReady, canRoute]);
  // A press anywhere else puts the results away, like every other dropdown.
  useEffect(() => {
    if (!query) return;
    const outside = (event) => {
      if (!searchBox.current?.contains(event.target)) setQuery("");
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [query]);
  const navigate = (route, params) => {
    go(route, params);
    setQuery("");
    mobileRef.current?.close();
  };
  const openChat = () =>
    setChat((value) => (value === "open" ? "minimized" : "open"));
  const confirmLogout = async () => {
    if (
      await dialogs.confirm({
        title: "Keluar",
        message: "Sesi akun ini akan berakhir di semua perangkat.",
      })
    ) {
      mobileRef.current?.close();
      logout(true);
    }
  };
  const openProfile = () =>
    dialogs.open({
      title: "Profil",
      render: (close) => (
        <div className="stack">
          <p>
            Masuk sebagai <strong>{session.identity}</strong>
          </p>
          <div className="actions">
            <Button
              onClick={() => {
                close();
                changePassword();
              }}
            >
              Ganti password
            </Button>
            {canRoute("pengaturan") && (
              <Button
                onClick={() => {
                  close();
                  navigate("pengaturan");
                }}
              >
                Pengaturan
              </Button>
            )}
          </div>
        </div>
      ),
    });
  const changePassword = () =>
    dialogs.form({
      title: "Ganti password",
      submitLabel: "Ganti password",
      fields: [
        ["current", "Password saat ini", "current-password"],
        ["next", "Password baru", "new-password", "Minimal 12 karakter."],
        ["repeat", "Ulangi password baru", "new-password"],
      ].map(([key, label, autocomplete, help]) => ({
        name: key,
        label,
        autocomplete,
        help,
        type: "password",
        required: true,
      })),
      onSubmit: async ({ current, next, repeat }) => {
        if (Array.from(next).length < 12)
          throw new Error("Password baru minimal 12 karakter.");
        if (next !== repeat)
          throw new Error("Ulangi password baru dengan isian yang sama.");
        await API.changeOwnPassword(current, next);
        // The server ends every session of this user.
        logout();
        notify("Password diganti. Masuk dengan password baru.");
      },
    });
  const tabAccountLabel = (tab) => {
    const selected = accounts.data?.find(
      (row) => Number(row.id) === Number(tab.akunId),
    );
    if (!selected) return "Pilih kantong";
    return [selected.name, selected.accountNumber].filter(Boolean).join(" · ");
  };
  const name = session.identity?.split("@")[0] || "Pengguna";
  const last = logs[0];
  // A refusal (4xx) is an answer; only silence or a failing server is a problem.
  const unreachable =
    last && !last.ok && !(last.status >= 400 && last.status < 500);
  const navButton = (key) => (
    <Button
      key={key}
      aria-current={tabs.active.route === key ? "page" : undefined}
      onClick={() => navigate(key)}
    >
      <Icon name={key} />
      <span>{labels[key]}</span>
      {tabs.active.route === key && <span className="fin-nav-dot" />}
    </Button>
  );
  const sidebar = (
    <>
      <Brand />
      <nav aria-label="Navigasi utama">
        <section>
          {primary.filter(canRoute).map(navButton)}
          <Button
            permission="ai"
            aria-expanded={chat === "open"}
            onClick={() => {
              openChat();
              mobileRef.current?.close();
            }}
          >
            <Icon name="ai" />
            <span>Asisten AI</span>
          </Button>
        </section>
        {secondary.some(canRoute) && (
          <section>
            <h2>Operasional</h2>
            {secondary.filter(canRoute).map(navButton)}
          </section>
        )}
        {canRoute("pengaturan") && <section>{navButton("pengaturan")}</section>}
      </nav>
      <div className="fin-sidebar-bottom">
        <Button
          className="fin-theme"
          onClick={() =>
            updateSession({
              theme: session.theme === "dark" ? "light" : "dark",
            })
          }
        >
          <Icon name={session.theme === "dark" ? "sun" : "moon"} />
          <span>{session.theme === "dark" ? "Mode terang" : "Mode gelap"}</span>
          <span className="fin-theme-switch" />
        </Button>
        {can("log") && (
          <Button
            className="fin-mobile-only"
            onClick={() => {
              mobileRef.current?.close();
              setLogOpen(true);
            }}
          >
            <Icon name="server" size={18} />
            <span>Log request API</span>
          </Button>
        )}
        <Button className="fin-mobile-only danger" onClick={confirmLogout}>
          <Icon name="logout" size={18} />
          <span>Keluar</span>
        </Button>
      </div>
    </>
  );

  return (
    <div className="shell fin-shell">
      <a className="skip-link" href="#workspace">
        Lewati ke konten
      </a>
      <aside className="sidebar fin-sidebar">{sidebar}</aside>
      <dialog
        ref={mobileRef}
        className="fin-mobile-nav"
        aria-label="Menu navigasi"
      >
        <Button
          className="fin-menu-close"
          aria-label="Tutup navigasi"
          onClick={() => mobileRef.current.close()}
        >
          <Icon name="close" />
        </Button>
        <div className="sidebar fin-sidebar">{sidebar}</div>
      </dialog>
      <div className="main">
        <header className="topbar fin-topbar">
          <Button
            className="fin-mobile-toggle"
            aria-label="Buka menu"
            onClick={() => mobileRef.current.showModal()}
          >
            <Icon name="menu" />
          </Button>
          <div className="quick-search" ref={searchBox}>
            <Icon name="search" />
            <input
              type="search"
              ref={searchRef}
              aria-label="Pencarian cepat"
              placeholder="Cari transaksi atau menu…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  query.trim() &&
                  account &&
                  canRoute("transaksi")
                )
                  navigate("transaksi", { query: query.trim() });
              }}
            />
            <kbd>/</kbd>
            {query && (
              <div className="popup search-results">
                <Button
                  permission="transaksi"
                  variant="quiet"
                  disabled={!account || !query.trim()}
                  onClick={() => navigate("transaksi", { query: query.trim() })}
                >
                  <Icon name="search" size={16} />
                  <span>Cari transaksi “{query}”</span>
                </Button>
                {Object.keys(labels)
                  .filter(
                    (key) =>
                      canRoute(key) &&
                      labels[key].toLowerCase().includes(query.toLowerCase()),
                  )
                  .map((key) => (
                    <Button
                      key={key}
                      variant="quiet"
                      onClick={() => navigate(key)}
                    >
                      <Icon name={key} size={16} />
                      {labels[key]}
                    </Button>
                  ))}
              </div>
            )}
          </div>
          <div className="topbar-actions">
            <Button
              permission="ai"
              className="fin-ai-toggle"
              aria-label="Buka asisten AI"
              aria-expanded={chat === "open"}
              onClick={openChat}
            >
              <Icon name="ai" />
              <span>Tebby AI</span>
            </Button>
            <span className="fin-topbar-divider" />
            <Button
              className="fin-profile"
              aria-haspopup="dialog"
              onClick={openProfile}
              aria-label={`Profil ${name}`}
            >
              <span className="fin-avatar">
                {name.slice(0, 2).toUpperCase()}
              </span>
              <span>{name}</span>
              <Icon name="down" size={14} />
            </Button>
            <Button
              variant="quiet"
              icon="logout"
              className="fin-logout"
              aria-label="Keluar"
              title="Keluar"
              onClick={confirmLogout}
            />
          </div>
        </header>
        <div className="fin-workbar">
          <div className="fin-context">
            {permissionsReady && accounts.data && <AccountPicker />}
            <div className="fin-context-actions">
              <span className="fin-sync">
                <span className={`status-dot ${unreachable ? "failed" : ""}`} />
                {accounts.loading
                  ? "Memuat kantong"
                  : last
                    ? unreachable
                      ? "Koneksi bermasalah"
                      : "Terhubung"
                    : "Menghubungkan"}
              </span>
              {can("log") && (
                <Button variant="quiet" onClick={() => setLogOpen(!logOpen)}>
                  Log {logs.length}
                </Button>
              )}
            </div>
          </div>
          <div className="tabs fin-tabs" aria-label="Tab workspace">
            <div role="tablist" aria-label="Halaman terbuka">
              {visibleTabs.map((tab, index) => (
                <div
                  className={`tab ${tab.id === tabs.activeId ? "active" : ""}`}
                  key={tab.id}
                >
                  <button
                    ref={tab.id === tabs.activeId ? activeTabRef : undefined}
                    role="tab"
                    tabIndex={tab.id === tabs.activeId ? 0 : -1}
                    aria-selected={tab.id === tabs.activeId}
                    aria-controls="workspace"
                    aria-label={`${labels[tab.route]} · ${tabAccountLabel(tab)}`}
                    title={`${labels[tab.route]} · ${tabAccountLabel(tab)}`}
                    onClick={() =>
                      tabs.dispatch({ type: "activate", id: tab.id })
                    }
                    onKeyDown={(event) => {
                      const move =
                        event.key === "ArrowRight"
                          ? 1
                          : event.key === "ArrowLeft"
                            ? -1
                            : 0;
                      if (move || event.key === "Home" || event.key === "End") {
                        event.preventDefault();
                        const next =
                          event.key === "Home"
                            ? visibleTabs[0]
                            : event.key === "End"
                              ? visibleTabs.at(-1)
                              : visibleTabs[
                                  (index + move + visibleTabs.length) %
                                    visibleTabs.length
                                ];
                        tabs.dispatch({ type: "activate", id: next.id });
                        requestAnimationFrame(() =>
                          activeTabRef.current?.focus(),
                        );
                      }
                    }}
                  >
                    {labels[tab.route]}
                    <small>{tabAccountLabel(tab)}</small>
                  </button>
                  {visibleTabs.length > 1 && (
                    <Button
                      aria-label={`Tutup tab ${labels[tab.route]} · ${tabAccountLabel(tab)}`}
                      onClick={() =>
                        tabs.dispatch({ type: "close", id: tab.id })
                      }
                    >
                      <Icon name="close" size={13} />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <Button
              disabled={
                tabs.tabs.length >= 12 ||
                !permissionsReady ||
                !Object.keys(routes).some(canRoute)
              }
              aria-label="Tab baru"
              title="Tab baru (Alt+T)"
              onClick={() => tabs.dispatch({ type: "new" })}
            >
              <Icon name="plus" size={15} />
            </Button>
          </div>
        </div>
        <main
          id="workspace"
          data-page={tabs.active.route}
          className="workspace"
          tabIndex={-1}
        >
          {!online && (
            <div role="status">
              <Notice tone="warn">
                Anda sedang offline. Data dimuat lagi setelah perangkat
                tersambung.
              </Notice>
            </div>
          )}
          {children}
        </main>
        {chat !== "open" && !logOpen && canRoute("dashboard") && (
          <nav className="mobile-dock" aria-label="Akses cepat">
            {["dashboard", "transaksi", "akun", "report"]
              .filter(canRoute)
              .map((key) => (
                <Button
                  key={key}
                  onClick={() => {
                    navigate(key);
                    window.scrollTo(0, 0);
                  }}
                  aria-current={tabs.active.route === key ? "page" : undefined}
                >
                  <Icon name={key} size={21} />
                  {key === "report" ? "Laporan" : labels[key]}
                </Button>
              ))}
            <Button onClick={() => mobileRef.current.showModal()}>
              <Icon name="menu" size={21} />
              Semua
            </Button>
          </nav>
        )}
      </div>
      {can("log") && logOpen && (
        <aside className="log-drawer" aria-label="Log request API">
          <header className="panel-head">
            <h2>Log request API</h2>
            <div className="actions">
              <Button onClick={clearLogs}>Bersihkan</Button>
              <Button aria-label="Tutup log" onClick={() => setLogOpen(false)}>
                <Icon name="close" size={16} />
              </Button>
            </div>
          </header>
          <DataTable
            rows={logs}
            columns={[
              { key: "method", label: "Method" },
              { key: "path", label: "Path" },
              { key: "status", label: "Status" },
              { key: "ms", label: "ms", numeric: true },
              {
                key: "detail",
                label: "Payload",
                render: (row) => (
                  <Button
                    onClick={() =>
                      dialogs.open({
                        title: `${row.method} ${row.path}`,
                        children: CFG.development ? (
                          <Json value={row} />
                        ) : (
                          <KeyValues
                            entries={[
                              ["Method", row.method],
                              ["Path", row.path],
                              ["Status", row.status],
                              ["Durasi (ms)", row.ms],
                            ]}
                          />
                        ),
                      })
                    }
                  >
                    Detail
                  </Button>
                ),
              },
            ]}
          />
        </aside>
      )}
      {can("ai") && chat !== "closed" && (
        <ErrorBoundary
          className="ai-drawer"
          title="Tebby gagal ditampilkan"
          onClose={() => setChat("closed")}
        >
          <AIChat
            hidden={chat === "minimized"}
            onMinimize={() => setChat("minimized")}
            onClose={() => setChat("closed")}
          />
        </ErrorBoundary>
      )}
    </div>
  );
}
