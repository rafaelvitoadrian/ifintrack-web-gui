import React from "react";
import { isStaleFile } from "../utils/errors.js";

/** Keeps a mistake in one part of the screen from blanking the rest of it. */
export class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleFile(error);
    const {
      title = "Bagian ini gagal ditampilkan",
      className = "",
      onClose,
      theme,
    } = this.props;
    return (
      <section
        className={`error-boundary ${className}`}
        data-theme={theme}
        role="alert"
      >
        <h2>{stale ? "Halaman belum dapat dimuat" : title}</h2>
        <p>
          {stale
            ? "Periksa koneksi Anda, lalu muat ulang untuk mengambil versi terbaru."
            : "Data Anda tidak berubah. Coba lagi, atau muat ulang halaman jika masih gagal."}
        </p>
        <div className="actions">
          {onClose && (
            <button type="button" className="button" onClick={onClose}>
              Tutup
            </button>
          )}
          {!stale && (
            <button
              type="button"
              className="button"
              onClick={() => this.setState({ error: null })}
            >
              Coba lagi
            </button>
          )}
          <button
            type="button"
            className="button primary"
            onClick={() => window.location.reload()}
          >
            Muat ulang halaman
          </button>
        </div>
      </section>
    );
  }
}
