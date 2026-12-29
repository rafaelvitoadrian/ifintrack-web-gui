import React, { useState } from "react";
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
  Field,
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
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const info = tokenInfo(session);
  async function check(kind) {
    if (busy) return;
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
  return (
    <>
      <PageHeader
        title="Pengaturan"
        subtitle="Koneksi, sesi, dan preferensi workspace."
      />
      <div className="two-columns">
        <Panel title="Host API">
          <div className="panel-body stack">
            <Notice>
              {API.isProxyMode()
                ? "Proxy aktif. Request diteruskan melalui server UI."
                : "Mode direct memerlukan CORS dari backend."}
            </Notice>
            <Form
              permission="pengaturan"
              key={session.host}
              fields={[
                {
                  name: "host",
                  label: "Base URL service",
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
                      "Token sesi ini akan dipakai pada host baru. Lanjutkan?",
                  }))
                )
                  return false;
                updateSession({ host });
                refresh();
                notify("Host API disimpan.");
              }}
            />
            <div className="actions">
              <Button disabled={!!busy} onClick={() => check("ping")}>
                Test koneksi
              </Button>
              <Button disabled={!!busy} onClick={() => check("health")}>
                Health check (lambat)
              </Button>
            </div>
            {busy && (
              <p role="status">
                Memeriksa… health check dapat memerlukan satu menit.
              </p>
            )}
            {error && <ErrorBox error={error} />}
            {result && <Json value={result} />}
          </div>
        </Panel>
        <Panel title="Preferensi">
          <div className="panel-body stack">
            <Field label="Tema">
              <select
                value={session.theme}
                onChange={(event) =>
                  updateSession({ theme: event.target.value })
                }
              >
                <option value="dark">Gelap</option>
                <option value="light">Terang</option>
              </select>
            </Field>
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
                    message: "Hapus token dari browser dan kembali ke login?",
                  })
                )
                  logout();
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
