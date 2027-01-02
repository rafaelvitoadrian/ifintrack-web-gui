import React, { useRef, useState } from "react";
import { API } from "../services/api.js";
import { defaultApi } from "../services/backend.js";
import { CFG } from "../services/config.js";
import { normalizeHost } from "../store/session.js";
import { useApp } from "../store/AppProvider.jsx";
import { errorText } from "../utils/errors.js";
import { Button, ErrorBox, Field } from "../components/ui.jsx";
import { Brand, Icon } from "../components/Icon.jsx";
export default function Login() {
  const { session, updateSession, notify } = useApp();
  const [host, setHost] = useState(() => defaultApi(session.host));
  const [identity, setIdentity] = useState(session.identity);
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pingBusy, setPingBusy] = useState(false);
  const [ping, setPing] = useState("");
  const [error, setError] = useState(null);
  const [errors, setErrors] = useState({});
  const serverRef = useRef(null);
  const passwordRef = useRef(null);
  async function test() {
    if (pingBusy || !host.trim()) {
      setPing("Isi alamat server dahulu.");
      return;
    }
    setPingBusy(true);
    setPing("Menguji koneksi…");
    try {
      const result = await API.ping(normalizeHost(host));
      setPing(`${result.note} · ${result.ms} ms`);
    } catch (failure) {
      setPing(errorText(failure));
    } finally {
      setPingBusy(false);
    }
  }
  async function login(event) {
    event.preventDefault();
    if (busy) return;
    const next = {};
    if (!host.trim()) next.host = "Isi alamat server.";
    if (!identity.trim()) next.identity = "Isi email / username.";
    if (!password) next.password = "Isi password.";
    setErrors(next);
    if (next.host) serverRef.current.open = true;
    if (Object.keys(next).length) return;
    setBusy(true);
    setError(null);
    try {
      const normalized = normalizeHost(host);
      const result = await API.login(normalized, identity.trim(), password);
      updateSession({
        host: normalized,
        identity: identity.trim(),
        token: result.token,
        loginAt: String(Date.now()),
      });
      setPassword("");
      notify("Login berhasil. Selamat datang.");
    } catch (failure) {
      setError(failure);
      if (failure.code === "INVALID_CREDENTIALS") {
        setErrors({ password: "Periksa password Anda." });
        passwordRef.current?.focus();
        passwordRef.current?.select();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="fin-login">
      <section className="login-intro">
        <Brand />
        <div className="login-copy">
          <h1>
            Satu tempat untuk
            <br />
            <span>semua kantongmu.</span>
          </h1>
          <p>
            Catat transaksi, pantau saldo, dan kenali pola pengeluaranmu dari
            hari ke hari.
          </p>
        </div>
      </section>
      <section className="login-card">
        <h2>Selamat datang kembali</h2>
        <p>Masuk untuk melihat ringkasan keuanganmu.</p>
        <form onSubmit={login} noValidate>
          <Field label="Email / Username" error={errors.identity}>
            <input
              value={identity}
              placeholder="Email atau username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => {
                setIdentity(event.target.value);
                setError(null);
                setErrors({});
              }}
            />
          </Field>
          <div className="login-password">
            <Field label="Password" error={errors.password}>
              <input
                ref={passwordRef}
                value={password}
                placeholder="Masukkan password"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                  setErrors({});
                }}
              />
            </Field>
            <Button
              className="login-reveal"
              aria-label={
                visible ? "Sembunyikan password" : "Tampilkan password"
              }
              onClick={() => setVisible(!visible)}
            >
              <Icon name={visible ? "eyeOff" : "eye"} />
            </Button>
          </div>
          {error && (
            <ErrorBox
              error={
                error.code === "INVALID_CREDENTIALS" && !CFG.development
                  ? { message: error.message }
                  : error
              }
            />
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? (
              "Memeriksa…"
            ) : (
              <>
                Masuk ke IFINTRACK <Icon name="arrow" size={18} />
              </>
            )}
          </Button>
          <details className="login-connection" ref={serverRef}>
            <summary title="Pengaturan server">
              <Icon name="server" size={17} />
              <span>{host || "Pengaturan server"}</span>
              <Icon name="down" size={16} />
            </summary>
            <div>
              <Field label="Server API" error={errors.host}>
                <input
                  value={host}
                  autoComplete="off"
                  placeholder="https://server"
                  onChange={(event) => {
                    setHost(event.target.value);
                    setPing("");
                    setErrors({ ...errors, host: null });
                  }}
                />
              </Field>
              <Button onClick={test} disabled={pingBusy || busy}>
                {pingBusy ? "Menguji…" : "Uji koneksi"}
              </Button>
            </div>
            {ping && (
              <p role="status" className="muted">
                {ping}
              </p>
            )}
          </details>
        </form>
      </section>
    </main>
  );
}
