import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button, Field, Notice } from "./ui.jsx";
import { Icon } from "./Icon.jsx";
import { suggestions } from "../services/ai.js";

function ComposerIcon({ name }) {
  const paths = {
    attach: <path d="M12 5v14M5 12h14" />,
    send: <path d="M12 19V5m-6 6 6-6 6 6" />,
    mic: (
      <>
        <rect x="9" y="3" width="6" height="12" rx="3" />
        <path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8" />
      </>
    ),
    stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    image: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="m3 16 5-5 5 5 3-3 5 5" />
        <circle cx="15" cy="8" r="1" />
      </>
    ),
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function useDictation({ question, setQuestion, disabled, hidden }) {
  const [language, setLanguage] = useState("id-ID");
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const recognition = useRef(null);
  const Recognition =
    globalThis.window?.SpeechRecognition ||
    globalThis.window?.webkitSpeechRecognition;
  const supported =
    typeof Recognition === "function" &&
    globalThis.window?.isSecureContext !== false;
  const cancel = useCallback(() => {
    const instance = recognition.current;
    recognition.current = null;
    if (instance) {
      instance.onresult =
        instance.onend =
        instance.onerror =
        instance.onstart =
          null;
      try {
        instance.abort();
      } catch {
        /* Already stopped. */
      }
    }
  }, []);
  useEffect(() => () => cancel(), [cancel]);
  useEffect(() => {
    if (disabled || hidden) {
      cancel();
      setListening(false);
    }
  }, [disabled, hidden, cancel]);
  function toggle() {
    if (disabled || hidden || !supported) return;
    if (recognition.current) {
      try {
        recognition.current.stop();
      } catch {
        cancel();
        setListening(false);
      }
      return;
    }
    let instance;
    try {
      instance = new Recognition();
      const base = question.trimEnd();
      instance.lang = language;
      instance.interimResults = true;
      instance.continuous = false;
      recognition.current = instance;
      setVoiceError("");
      setListening(true);
      instance.onresult = (event) => {
        if (recognition.current !== instance) return;
        // Results are the whole current utterance, including revised interim
        // words. Replace the utterance rather than repeatedly appending it.
        const transcript = Array.from(event.results)
          .map((result) => result[0]?.transcript || "")
          .join(" ")
          .trim();
        setQuestion(
          (base + (base && transcript ? " " : "") + transcript).slice(0, 2000),
        );
      };
      instance.onend = () => {
        if (recognition.current !== instance) return;
        recognition.current = null;
        setListening(false);
      };
      instance.onerror = (event) => {
        if (recognition.current !== instance) return;
        cancel();
        setListening(false);
        setVoiceError(
          event.error === "not-allowed" || event.error === "service-not-allowed"
            ? "Izinkan mikrofon di browser untuk menggunakan suara."
            : event.error === "audio-capture"
              ? "Mikrofon belum tersedia. Periksa perangkat Anda."
              : event.error === "no-speech"
                ? "Suara belum terdengar. Silakan coba lagi."
                : "Suara belum dapat dibaca. Coba lagi atau ketik pesan Anda.",
        );
      };
      instance.start();
    } catch {
      cancel();
      setListening(false);
      setVoiceError(
        "Mikrofon belum dapat dimulai. Coba lagi atau ketik pesan Anda.",
      );
    }
  }
  return { language, setLanguage, listening, voiceError, supported, toggle };
}

export function ChatComposer({
  question,
  setQuestion,
  inputRef,
  hidden,
  busy,
  hasPending,
  accountsLoading,
  enabled,
  visionEnabled,
  documentMode = false,
  accounts,
  attachment,
  attachReceipt,
  removeAttachment,
  receiptAccountId,
  setReceiptAccountId,
  onSubmit,
  onClear,
  onHistory,
  toolApprovals,
  revokeToolApprovals,
  examples = suggestions,
}) {
  const fileInput = useRef(null);
  const [dragging, setDragging] = useState(false);
  const disabled = busy || hasPending;
  const voice = useDictation({ question, setQuestion, disabled, hidden });
  const canSend =
    enabled &&
    !disabled &&
    !accountsLoading &&
    !voice.listening &&
    (question.trim() || attachment) &&
    (!attachment || (visionEnabled && (documentMode || receiptAccountId)));
  useLayoutEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = Math.min(128, textarea.scrollHeight) + "px";
  }, [question, inputRef, hidden]);
  const receiveFile = (file) => {
    if (visionEnabled && !disabled && !voice.listening && file)
      attachReceipt(file);
  };
  return (
    <form
      className={`chat-composer${hasPending ? " awaiting-approval" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSubmit();
      }}
    >
      {hasPending && (
        <Notice tone="warn">
          Setujui atau tolak usulan di atas sebelum mengirim pesan berikutnya.
        </Notice>
      )}
      {toolApprovals.length > 0 && (
        <Button className="chat-revoke" onClick={revokeToolApprovals}>
          Cabut izin otomatis ({toolApprovals.length})
        </Button>
      )}
      {!hasPending && (
        <>
          <details className="chat-examples">
            <summary>Contoh pertanyaan</summary>
            <div className="stack">
              {examples.map((suggestion) => (
                <Button
                  key={suggestion}
                  disabled={disabled || voice.listening}
                  onClick={() => {
                    setQuestion(suggestion);
                    inputRef.current?.focus();
                  }}
                >
                  {suggestion}
                </Button>
              ))}
            </div>
          </details>
          <div
            className={`chat-input-shell${voice.listening ? " is-listening" : ""}${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files")) {
                event.preventDefault();
                if (visionEnabled && !disabled && !voice.listening)
                  setDragging(true);
              }
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              receiveFile(event.dataTransfer.files?.[0]);
            }}
          >
            {attachment && (
              <div className="chat-attachment">
                {!documentMode && (
                  <img src={attachment.data} alt="Pratinjau struk" />
                )}
                <div className="chat-attachment-info">
                  <strong>{attachment.name}</strong>
                  <small>
                    {documentMode
                      ? "Periksa hasil bacaan sebelum menyimpan"
                      : "Struk gambar · periksa hasil bacaan sebelum menyimpan"}
                  </small>
                </div>
                <button
                  className="chat-icon-button"
                  type="button"
                  aria-label="Lepas struk"
                  title="Lepas struk"
                  disabled={disabled || voice.listening}
                  onClick={removeAttachment}
                >
                  <ComposerIcon name="close" />
                </button>
                {!documentMode && (
                  <Field label="Rekening untuk struk">
                    <select
                      value={receiptAccountId}
                      disabled={disabled || voice.listening}
                      onChange={(event) =>
                        setReceiptAccountId(event.target.value)
                      }
                    >
                      <option value="">Pilih rekening</option>
                      {accounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
            )}
            <textarea
              ref={inputRef}
              aria-label="Pertanyaan"
              placeholder={
                voice.listening
                  ? "Mendengarkan suara Anda…"
                  : "Tanya atau ceritakan kebutuhan keuangan Anda…"
              }
              rows={2}
              maxLength={2000}
              value={question}
              disabled={disabled}
              readOnly={voice.listening}
              onChange={(event) => setQuestion(event.target.value)}
              onPaste={(event) => {
                const file = Array.from(event.clipboardData.files || []).find(
                  (file) => file.type.startsWith("image/"),
                );
                if (file && visionEnabled) {
                  event.preventDefault();
                  receiveFile(file);
                }
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.keyCode !== 229
                ) {
                  event.preventDefault();
                  if (canSend) onSubmit();
                }
              }}
            />
            <div className="chat-input-toolbar">
              <div className="chat-input-options">
                <input
                  ref={fileInput}
                  hidden
                  type="file"
                  aria-label="Lampirkan struk"
                  accept={
                    documentMode
                      ? "image/png,image/jpeg,application/pdf"
                      : "image/png,image/jpeg,image/webp"
                  }
                  disabled={!visionEnabled || disabled || voice.listening}
                  onChange={(event) => {
                    receiveFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <button
                  className="chat-icon-button"
                  type="button"
                  aria-label={
                    documentMode ? "Lampirkan dokumen" : "Lampirkan gambar"
                  }
                  title={
                    documentMode
                      ? "PDF teks, JPG atau PNG · maks. 5 MB"
                      : visionEnabled
                        ? "Lampirkan atau seret struk · PNG, JPEG, WebP, maks. 2 MB"
                        : "Lampiran gambar belum diaktifkan"
                  }
                  disabled={!visionEnabled || disabled || voice.listening}
                  onClick={() => fileInput.current?.click()}
                >
                  <ComposerIcon name="attach" />
                </button>
                <span className="chat-toolbar-divider" aria-hidden="true" />
                <select
                  className="chat-language"
                  aria-label="Bahasa suara"
                  title="Bahasa untuk dikte suara"
                  value={voice.language}
                  disabled={disabled || voice.listening}
                  onChange={(event) => voice.setLanguage(event.target.value)}
                >
                  <option value="id-ID">Indonesia</option>
                  <option value="en-US">English</option>
                </select>
              </div>
              <div className="chat-input-options">
                <button
                  className={`chat-icon-button${voice.listening ? " voice-active" : ""}`}
                  type="button"
                  aria-label={
                    voice.listening ? "Hentikan dikte" : "Gunakan suara"
                  }
                  title={
                    voice.supported
                      ? "Dikte suara menjadi teks"
                      : "Input suara memerlukan browser yang mendukung dan HTTPS atau localhost"
                  }
                  aria-pressed={voice.listening}
                  disabled={!voice.supported || disabled}
                  onClick={voice.toggle}
                >
                  <ComposerIcon name={voice.listening ? "stop" : "mic"} />
                </button>
                <button
                  className="chat-send-button"
                  type="submit"
                  aria-label="Tanya ↵"
                  title="Kirim pesan"
                  disabled={!canSend}
                >
                  <ComposerIcon name="send" />
                </button>
              </div>
            </div>
            {voice.listening && (
              <div className="chat-voice-status" role="status">
                <span className="chat-voice-wave" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                Mendengarkan ·{" "}
                {voice.language === "id-ID" ? "Indonesia" : "English"}
                <small>Periksa teks sebelum mengirim</small>
              </div>
            )}
            {dragging && (
              <div className="chat-drop-hint">
                <ComposerIcon name="image" />
                Lepaskan file di sini
              </div>
            )}
          </div>
          {voice.voiceError && (
            <p className="chat-composer-note" role="status">
              {voice.voiceError}
            </p>
          )}
          <div className="chat-composer-footer">
            <div>
              <button
                type="button"
                disabled={disabled || voice.listening}
                onClick={onClear}
              >
                Bersihkan
              </button>
              <button type="button" onClick={onHistory}>
                Riwayat
              </button>
            </div>
            <small>{question.length}/2000</small>
          </div>
          <p className="chat-composer-note">
            {voice.listening
              ? "Suara ditranskripsi melalui layanan browser Anda."
              : !voice.supported
                ? "Input suara belum tersedia di browser ini."
                : "Enter untuk kirim · Shift+Enter untuk baris baru"}
            {!visionEnabled && " · Gambar belum aktif"}
          </p>
        </>
      )}
    </form>
  );
}

export function ChatStarters({ setQuestion, inputRef }) {
  return (
    <section className="chat-starters">
      <Icon name="ai" size={30} />
      <h3>Apa yang ingin kamu cek?</h3>
      <p>Pilih pertanyaan, lalu sesuaikan sebelum mengirim.</p>
      {[
        ["report", "Bandingkan pengeluaran bulan ini dan bulan lalu."],
        [
          "kategori",
          "Kategori apa yang paling banyak menghabiskan uang bulan ini?",
        ],
        ["transaksi", "Tampilkan lima transaksi terakhir saya."],
      ].map(([icon, text]) => (
        <Button
          key={text}
          onClick={() => {
            setQuestion(text);
            inputRef.current?.focus();
          }}
        >
          <Icon name={icon} size={18} />
          <span>{text}</span>
          <Icon name="arrow" size={16} />
        </Button>
      ))}
    </section>
  );
}
