import React, { useEffect } from "react";
import { AppProvider, useApp } from "./store/AppProvider.jsx";
import {
  Button,
  DialogProvider,
  Empty,
  Panel,
  Resource,
} from "./components/ui.jsx";
import { Shell } from "./components/Shell.jsx";
import { AccountPicker } from "./components/AccountPicker.jsx";
import { fmtMoney } from "./utils/format.js";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import { routes } from "./utils/tabs.js";

const Report = React.lazy(() => import("./pages/Report.jsx"));
const Accounts = React.lazy(() => import("./pages/Accounts.jsx"));
const Categories = React.lazy(() => import("./pages/Categories.jsx"));
const Transactions = React.lazy(() => import("./pages/Transactions.jsx"));
const Budgets = React.lazy(() => import("./pages/Budgets.jsx"));
const Integration = React.lazy(() => import("./pages/Integration.jsx"));
const DailySchedule = React.lazy(() => import("./pages/DailySchedule.jsx"));
const Audit = React.lazy(() => import("./pages/Audit.jsx"));
const FileUpload = React.lazy(() => import("./pages/FileUpload.jsx"));
const Users = React.lazy(() => import("./pages/Users.jsx"));
const UserRoles = React.lazy(() => import("./pages/UserRoles.jsx"));
const ApiDocs = React.lazy(() => import("./pages/ApiDocs.jsx"));
const Settings = React.lazy(() => import("./pages/Settings.jsx"));

class PageBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <Panel title="Halaman belum dapat dimuat">
        <div className="panel-body stack">
          <p role="alert">
            Periksa koneksi lalu muat ulang halaman untuk mencoba kembali.
          </p>
          <Button onClick={() => window.location.reload()}>
            Muat ulang halaman
          </Button>
        </div>
      </Panel>
    ) : (
      this.props.children
    );
  }
}

const pages = {
  dashboard: Dashboard,
  report: Report,
  akun: Accounts,
  kategori: Categories,
  transaksi: Transactions,
  anggaran: Budgets,
  integrasi: Integration,
  dailyschedule: DailySchedule,
  audit: Audit,
  fileupload: FileUpload,
  users: Users,
  userroles: UserRoles,
  apidocs: ApiDocs,
  pengaturan: Settings,
};
function Workspace() {
  const {
    session,
    tabs,
    account,
    accounts,
    selectAccount,
    go,
    permissions,
    permissionsReady,
    canRoute,
    can,
  } = useApp();
  const allowed = Object.keys(routes).filter(canRoute);
  const currentAllowed = canRoute(tabs.active.route);
  useEffect(() => {
    if (permissionsReady && !currentAllowed && allowed[0]) go(allowed[0]);
  }, [
    permissionsReady,
    currentAllowed,
    allowed[0],
    tabs.active.id,
    tabs.active.route,
  ]);
  if (!session.token) return <Login />;
  if (!permissionsReady)
    return (
      <Shell>
        <Panel title="Hak akses workspace">
          <div className="panel-body stack">
            <p>
              {permissions.error
                ? "Hak akses belum dapat diverifikasi dari server. Coba lagi atau hubungi pengelola backend jika gangguan berlanjut."
                : "Memeriksa permission profile sesi…"}
            </p>
            <Resource
              resource={{ ...permissions, loading: !permissions.error }}
            />
          </div>
        </Panel>
      </Shell>
    );
  if (!currentAllowed)
    return (
      <Shell>
        <Panel title="Akses workspace">
          <Empty>
            {allowed.length
              ? "Membuka halaman yang diizinkan…"
              : "Belum ada menu yang dapat diakses dengan permission profile akun ini."}
            <Button onClick={permissions.reload}>Muat ulang permission</Button>
          </Empty>
        </Panel>
      </Shell>
    );
  const Page = pages[tabs.active.route];
  const scoped = [
    "dashboard",
    "report",
    "kategori",
    "transaksi",
    "anggaran",
  ].includes(tabs.active.route);
  return (
    <Shell>
      <PageBoundary key={`${tabs.active.id}:${tabs.active.route}`}>
        <React.Suspense
          fallback={
            <div className="empty" role="status">
              Memuat halaman…
            </div>
          }
        >
          {scoped ? (
            <Resource resource={accounts}>
              {account ? (
                <Page
                  key={`${tabs.active.id}:${tabs.active.route}:${tabs.active.version || 0}:${account.id}:${session.host}`}
                />
              ) : (
                <Panel title="Kantong">
                  <Empty>
                    <h1>
                      {accounts.data?.length
                        ? "Pilih kantong untuk mulai"
                        : "Buat kantong pertama Anda"}
                    </h1>
                    <p>
                      {!accounts.data?.length
                        ? can("akun", "initiate")
                          ? "Kantong menyimpan saldo dan transaksi, misalnya Dompet, Tabungan, atau rekening bank Anda."
                          : "Anda belum punya kantong dan belum diizinkan membuatnya. Hubungi administrator untuk meminta akses."
                        : tabs.active.akunId != null
                          ? "Kantong yang dipilih sudah tidak tersedia. Silakan pilih ulang."
                          : "Setiap tab bisa memakai kantong yang berbeda."}
                    </p>
                    {accounts.data?.length > 0 && (
                      <div className="start-accounts">
                        {accounts.data.slice(0, 3).map((row) => (
                          <button
                            type="button"
                            key={row.id}
                            className="account-option"
                            onClick={() => selectAccount(row.id)}
                          >
                            <span>
                              <strong>{row.name}</strong>
                              <small>{row.accountNumber}</small>
                            </span>
                            <span className="money">{fmtMoney(row.saldo)}</span>
                          </button>
                        ))}
                        {accounts.data.length > 3 && <AccountPicker />}
                      </div>
                    )}
                    {accounts.data?.length ? (
                      <Button permission="akun" onClick={() => go("akun")}>
                        Kelola kantong
                      </Button>
                    ) : (
                      <Button
                        permission="akun"
                        access="initiate"
                        variant="primary"
                        icon="plus"
                        onClick={() => go("akun", { create: true })}
                      >
                        Buat kantong
                      </Button>
                    )}
                  </Empty>
                </Panel>
              )}
            </Resource>
          ) : (
            <Page
              key={`${tabs.active.id}:${tabs.active.route}:${tabs.active.version || 0}:${session.host}`}
            />
          )}
        </React.Suspense>
      </PageBoundary>
    </Shell>
  );
}
export default function App() {
  return (
    <AppProvider>
      <AuthenticatedDialogs />
    </AppProvider>
  );
}
function AuthenticatedDialogs() {
  const { session } = useApp();
  return (
    <DialogProvider key={`${session.token}:${session.host}`}>
      <Workspace />
    </DialogProvider>
  );
}
