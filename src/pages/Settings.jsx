import React, { useState } from "react";
import { Icon } from "../components/Icon.jsx";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { normalizeHost, tokenInfo } from "../store/session.js";
import { fmtDateTime } from "../utils/format.js";
import {
  Button,
  CopyButton,
  Details,
  ErrorBox,
  Form,
  Json,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
  useDialogs,
} from "../components/ui.jsx";
export default function Settings() {
  const { session, updateSession, logout, reset, notify, refresh } = useApp();
  const dialogs = useDialogs();
  const [busy, setBusy] = useState("");
  const [checkType, setCheckType] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const info = tokenInfo(session);
  async function check(kind) {
    if (busy) return;
    setCheckType(kind);
    setBusy(kind);
    setError(null);
    setResult(null);
    try {
      if (kind === "verify") {
        try {
          const response = await API.whoami();
          setResult({
            message: "Token valid",
            principal: String(response.text || "").replace(/<\/?[^>]+>/g, ""),
          });
        } catch (failure) {
          if (failure.status === 401) {
            logout();
            throw failure;
          }
          const accounts = await API.listAkun();
          setResult({ message: "Token valid", accounts: accounts.length });
        }
      } else
        setResult(
          kind === "health"
            ? await API.health(session.host)
            : await API.ping(session.host),
        );
    } catch (failure) {
      if (kind === "verify" && failure.status === 401) logout();
      setError(failure);
    } finally {
      setBusy("");
    }
  }
  const feedback = (
    <>
      {busy && (
        <p role="status">
          {checkType === "verify" ? "Memeriksa sesi…" : "Memeriksa koneksi…"}
        </p>
      )}
      {error && <ErrorBox error={error} />}
      {result && (
        <>
          <p role="status" className="positive">
            {result.message ||
              `API siap · HTTP ${result.status} · ${result.ms} ms`}
          </p>
          <Json value={result} />
        </>
      )}
    </>
  );
  return (
    <>
      <PageHeader
        title="Pengaturan"
        subtitle="Atur tampilan, periksa koneksi, dan kelola sesi masuk."
      />
      <div className="two-columns">
        <Panel title="Host API">
          <div className="panel-body stack">
            <Notice>
              {API.isProxyMode()
                ? "Koneksi ke API diteruskan melalui server IFINTRACK."
                : "Mode direct memerlukan CORS dari backend."}
            </Notice>
            <Form
              permission="pengaturan"
              key={session.host}
              fields={[
                {
                  name: "host",
                  label: "Alamat server API",
                  value: session.host,
                  required: true,
                },
              ]}
              submitLabel="Simpan host"
              onSubmit={async (values) => {
                const host = normalizeHost(values.host);
                if (
                  host !== session.host &&
                  !(await dialogs.confirm({
                    title: "Ganti host API",
                    message:
                      "Anda perlu masuk kembali di server baru. Lanjutkan?",
                  }))
                )
                  return false;
                if (host !== session.host) logout();
                updateSession({ host });
                refresh();
                notify("Host API disimpan.");
              }}
            />
            <div className="actions">
              <Button disabled={!!busy} onClick={() => check("ping")}>
                Uji koneksi
              </Button>
              <Button disabled={!!busy} onClick={() => check("health")}>
                Status API
              </Button>
            </div>
            {checkType !== "verify" && feedback}
          </div>
        </Panel>
        <Panel title="Preferensi">
          <div className="panel-body stack">
            <div role="group" aria-label="Tema" className="theme-options">
              {["light", "dark"].map((theme) => (
                <Button
                  key={theme}
                  aria-pressed={session.theme === theme}
                  onClick={() => updateSession({ theme })}
                >
                  <span className={`theme-preview ${theme}`} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>
                    <Icon name={theme === "dark" ? "moon" : "sun"} size={17} />
                    {theme === "dark" ? "Gelap" : "Terang"}
                  </span>
                </Button>
              ))}
            </div>
            <p className="muted">
              Tema tersimpan di browser ini. Membersihkan data UI akan menghapus
              preferensi dan mengakhiri sesi.
            </p>
            <div className="actions">
              <Button
                variant="danger"
                onClick={async () => {
                  if (
                    await dialogs.confirm({
                      title: "Reset workspace",
                      message: "Bersihkan preferensi dan sesi login browser?",
                      danger: true,
                    })
                  )
                    reset();
                }}
              >
                Bersihkan data UI
              </Button>
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Sesi">
        <div className="panel-body stack">
          <KeyValues
            entries={[
              ["Identitas", session.identity],
              ["Host", session.host],
              ["Endpoint login", CFG.loginV2Path],
              ["Subject", info?.subject],
              ["Login pada", fmtDateTime(info?.loginAt)],
              ["Kedaluwarsa", fmtDateTime(info?.expiresAt)],
              ["TTL", `${CFG.tokenTtlMinutes} menit`],
            ]}
          />
          {checkType === "verify" && feedback}
          {info?.payload && <Details value={info.payload} />}
          <div className="actions">
            <CopyButton value={session.token}>Salin token</CopyButton>
            <Button disabled={!!busy} onClick={() => check("verify")}>
              Verifikasi token
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (
                  await dialogs.confirm({
                    title: "Keluar",
                    message: "Sesi akun ini akan berakhir di semua perangkat.",
                  })
                )
                  logout(true);
              }}
            >
              Keluar
            </Button>
          </div>
        </div>
      </Panel>
    </>
  );
}
