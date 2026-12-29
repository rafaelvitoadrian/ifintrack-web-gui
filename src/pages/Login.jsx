import React, { useRef, useState } from "react";
import { API } from "../services/api.js";
import { defaultApi } from "../services/backend.js";
import { CFG } from "../services/config.js";
import { normalizeHost } from "../store/session.js";
import { useApp } from "../store/AppProvider.jsx";
import { Button, ErrorBox, Field } from "../components/ui.jsx";
import { Brand, BrandMark, Icon } from "../components/Icon.jsx";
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
      setPing(failure.message);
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
    <main className="login fin-login">
      <section className="login-intro">
        <Brand />
        <div className="eyebrow">KEUANGAN YANG LEBIH TERARAH</div>
        <h1>
          Kelola keuanganmu
          <br />
          dengan lebih mudah,
          <br />
          setiap hari.
        </h1>
        <p>
          Catat, pantau, dan pahami perjalanan finansialmu. Langkah baik dimulai
          dari sini.
        </p>
        <div className="login-lines" aria-hidden="true">
          <span>
            <Icon name="akun" size={18} /> Semua kantong dalam satu tempat
          </span>
          <span>
            <Icon name="transaksi" size={18} /> Setiap transaksi lebih tertata
          </span>
          <span>
            <Icon name="report" size={18} /> Kenali kebiasaan, rencanakan
            langkah
          </span>
        </div>
        <div className="fin-login-art" aria-hidden="true">
          <div>
            <BrandMark />
          </div>
          <span>
            Lebih sadar hari ini.
            <br />
            Lebih siap esok hari.
          </span>
        </div>
      </section>
      <section className="login-card">
        <div className="panel-head">
          <h2>Selamat datang kembali</h2>
        </div>
        <form onSubmit={login} noValidate className="panel-body stack">
          <Field label="Server API" error={errors.host}>
            <input
              value={host}
              autoComplete="off"
              placeholder="host:port"
              onChange={(event) => setHost(event.target.value)}
            />
          </Field>
          <Button onClick={test} disabled={pingBusy || busy}>
            {pingBusy ? "Menguji…" : "Test koneksi"}
          </Button>
          {ping && (
            <p role="status" className="muted">
              {ping}
            </p>
          )}
          <Field
            label="Email / Username"
            error={errors.identity}
            help="Gunakan identitas email yang terdaftar di service."
          >
            <input
              value={identity}
              autoComplete="username"
              onChange={(event) => {
                setIdentity(event.target.value);
                setError(null);
                setErrors({});
              }}
            />
          </Field>
          <Field label="Password" error={errors.password}>
            <input
              ref={passwordRef}
              value={password}
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              onChange={(event) => {
                setPassword(event.target.value);
                setError(null);
                setErrors({});
              }}
            />
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
            />
            Tampilkan password
          </label>
          {error && (
            <>
              <ErrorBox
                error={
                  error.code === "INVALID_CREDENTIALS" && !CFG.development
                    ? { message: error.message }
                    : error
                }
              />
            </>
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Memeriksa…" : "Masuk ke IFINTRACK →"}
          </Button>
          <p className="muted">Sesi mengikuti masa berlaku token server.</p>
        </form>
      </section>
    </main>
  );
}
