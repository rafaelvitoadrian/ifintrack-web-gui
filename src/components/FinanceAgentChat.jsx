import React, { useEffect, useMemo, useRef, useState } from "react";
import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useApp } from "../store/AppProvider.jsx";
import { Button, Notice, ErrorBox } from "./ui.jsx";
import { ChatComposer, ChatStarters } from "./ChatComposer.jsx";
import { RichText } from "./RichText.jsx";
import { FinanceProposal } from "./FinanceProposal.jsx";
import {
  agentFetch,
  readAgentResponse,
  uploadDocument,
  validateDocument,
} from "../services/finance-agent.js";
import { AgentProgress } from "./AgentProgress.jsx";

const prefix = "/__akun/agent";

export function FinanceAgentChat({ hidden, onClose, onMinimize, onLegacy }) {
  const { session } = useApp();
  const [thread, setThread] = useState(null);
  const [threads, setThreads] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const storageKey = `fintrack.ai.thread:${session.host}:${session.identity}`;
  const requestRef = useRef(null);
  const mounted = useRef(true);
  const openThread = async (id, signal) => {
    const result = await agentFetch(session, `/threads/${id}`, { signal });
    if (!mounted.current || signal?.aborted) return;
    if (!Array.isArray(result.messages))
      throw new Error(
        "Riwayat percakapan belum dapat dibaca. Coba muat ulang.",
      );
    setThread({
      id,
      stage2: !!result.approvalMode,
      messages: result.messages,
      revision: crypto.randomUUID(),
    });
    try {
      localStorage.setItem(storageKey, id);
    } catch {
      /* Storage is optional. */
    }
  };
  async function load(newThread = false, selected) {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await agentFetch(session, "/threads", {
        signal: controller.signal,
      });
      if (!Array.isArray(result.threads))
        throw new Error(
          "Daftar percakapan belum dapat dibaca. Coba muat ulang.",
        );
      let saved;
      try {
        saved = localStorage.getItem(storageKey);
      } catch {
        /* Optional. */
      }
      let id =
        selected ||
        (!newThread && result.threads.find((item) => item.id === saved)?.id) ||
        (!newThread && result.threads[0]?.id);
      if (!id)
        id = (
          await agentFetch(session, "/threads", {
            method: "POST",
            body: "{}",
            signal: controller.signal,
          })
        ).threadId;
      await openThread(id, controller.signal);
      if (!mounted.current || controller.signal.aborted) return;
      setThreads(
        result.threads.some((item) => item.id === id)
          ? result.threads
          : [{ id, title: "Percakapan baru" }, ...result.threads].slice(0, 20),
      );
    } catch (cause) {
      if (!controller.signal.aborted && mounted.current) setError(cause);
    } finally {
      if (!controller.signal.aborted && mounted.current) setLoading(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      requestRef.current?.abort();
    };
  }, []);
  return (
    <aside className="ai-drawer" hidden={hidden} aria-label="Tanya AI">
      <header className="panel-head">
        <h2>{thread?.stage2 ? "Tebby AI" : "Analisis AI · baca saja"}</h2>
        <div className="actions">
          <Button onClick={onLegacy} disabled={busy}>
            Chat lama
          </Button>
          <Button
            icon="minus"
            onClick={onMinimize}
            aria-label="Minimalkan chat"
          />
          <Button icon="close" onClick={onClose} aria-label="Tutup chat" />
        </div>
      </header>
      <div className="agent-thread-toolbar">
        <label htmlFor="agent-thread">Percakapan</label>
        <div className="agent-thread-select">
          <select
            id="agent-thread"
            value={thread?.id || ""}
            disabled={busy || loading}
            onChange={(event) => void load(false, event.target.value)}
          >
            {!threads.length && <option value="">Memuat…</option>}
            {threads.map((item, index) => (
              <option key={item.id} value={item.id}>
                {item.title || "Percakapan"} · {index + 1}
              </option>
            ))}
          </select>
          <svg
            className="agent-thread-chevron"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </div>
        <Button onClick={() => void load(true)} disabled={busy || loading}>
          Baru
        </Button>
      </div>
      {error && (
        <div className="agent-notice">
          <ErrorBox error={error} />
          <Button onClick={() => void load()}>Coba muat ulang</Button>
        </div>
      )}
      {loading ? (
        <div className="chat-body agent-history-loading" aria-busy="true">
          <div className="agent-history-status" role="status">
            <span className="agent-progress-orbit" aria-hidden="true" />
            <div>
              <strong>Memulihkan percakapan…</strong>
              <small>Menyiapkan riwayat pesan Anda.</small>
            </div>
            <span className="agent-history-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="agent-history-skeleton" aria-hidden="true">
            <div className="agent-history-bubble">
              <span />
              <span />
              <span />
            </div>
            <div className="agent-history-bubble is-user">
              <span />
              <span />
            </div>
            <div className="agent-history-bubble">
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      ) : (
        thread && (
          <AgentThread
            key={thread.revision}
            thread={thread}
            session={session}
            hidden={hidden}
            setBusy={setBusy}
            onNew={() => void load(true)}
            onHistory={() => {
              if (!busy) void load();
            }}
          />
        )
      )}
    </aside>
  );
}

function AgentThread({ thread, session, hidden, setBusy, onNew, onHistory }) {
  const [question, setQuestion] = useState("");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const active = useRef(true);
  const inputRef = useRef(null);
  const bodyRef = useRef(null);
  const chat = useMemo(
    () =>
      new Chat({
        id: thread.id,
        messages: thread.messages,
        transport: new DefaultChatTransport({
          api: prefix + "/chat",
          credentials: "omit",
          headers: {
            Authorization: `Bearer ${session.token}`,
            "x-akun-target": session.host,
          },
          prepareSendMessagesRequest: ({ messages, trigger, messageId }) => ({
            body: {
              threadId: thread.id,
              attachmentId: messages.findLast((m) => m.role === "user")
                ?.metadata?.attachment?.id,
              messages: [
                messages.findLast((message) => message.role === "user"),
              ],
              trigger,
              messageId,
            },
          }),
          fetch: async (url, options) => {
            const response = await fetch(url, options);
            if (!response.ok) await readAgentResponse(response);
            return response;
          },
        }),
        onError: () => {},
      }),
    [thread.id, session.host, session.token],
  );
  const { messages, sendMessage, status, error, stop, regenerate } = useChat({
    chat,
  });
  const busy = uploading || status === "submitted" || status === "streaming";
  const submitLock = useRef(false);
  useEffect(() => {
    setBusy(busy);
  }, [busy, setBusy]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      void chat.stop();
      setBusy(false);
    };
  }, [chat, setBusy]);
  useEffect(() => {
    bodyRef.current?.scrollTo({
      top: bodyRef.current.scrollHeight,
      behavior: "instant",
    });
  }, [messages, status]);
  function attach(document) {
    setUploadError(null);
    try {
      validateDocument(document);
      setFile(document);
    } catch (failure) {
      setFile(null);
      setUploadError(failure);
    }
  }
  const submit = async () => {
    const text = question.trim() || (file ? "Ringkas dokumen ini." : "");
    if (!text || busy || submitLock.current) return;
    submitLock.current = true;
    setUploadError(null);
    try {
      setUploading(!!file);
      const attachment = file
        ? await uploadDocument(session, thread.id, file)
        : null;
      if (!active.current) {
        if (attachment)
          await agentFetch(
            session,
            `/threads/${thread.id}/attachments/${attachment.id}`,
            { method: "DELETE" },
          );
        return;
      }
      setUploading(false);
      setFile(null);
      setQuestion("");
      await sendMessage({
        text,
        metadata: attachment ? { attachment } : undefined,
      });
    } catch (failure) {
      if (active.current) setUploadError(failure);
    } finally {
      if (active.current) setUploading(false);
      submitLock.current = false;
    }
  };
  return (
    <>
      <div className="chat-body" ref={bodyRef}>
        <Notice>
          {thread.stage2
            ? "Periksa usulan sebelum menyetujui perubahan. Lampiran JPG, PNG atau PDF teks hingga 5 MB diproses AI. Teks lampiran disimpan hingga 7 hari."
            : "Mode baca saja. Asisten dapat merangkum data kantong Anda."}
        </Notice>
        {!messages.length && !question && !busy && (
          <ChatStarters inputRef={inputRef} setQuestion={setQuestion} />
        )}
        <div role="log" aria-live="polite" aria-relevant="additions text">
          {messages.map((message) => (
            <article
              className={`chat-message ${message.role}`}
              key={message.id}
            >
              <strong>{message.role === "user" ? "Anda" : "AI"}</strong>
              {message.metadata?.attachment?.name && (
                <p>Lampiran · {message.metadata.attachment.name}</p>
              )}
              {message.parts.map((part, index) =>
                part.type === "text" ? (
                  <RichText key={index} text={part.text} />
                ) : part.type === "tool-prepare_finance_change" &&
                  part.output?.proposalId ? (
                  <FinanceProposal
                    key={part.output.proposalId}
                    proposal={part.output}
                    threadId={thread.id}
                    busy={busy}
                  />
                ) : part.type.startsWith("tool-") ? (
                  <p key={index} className="muted">
                    {part.state === "output-available"
                      ? "✓ Data berhasil diambil"
                      : part.state === "output-error"
                        ? "Data belum berhasil diambil"
                        : "Mengambil data…"}
                    {part.type === "tool-get_spending_summary"
                      ? " · Ringkasan pengeluaran"
                      : part.type === "tool-prepare_finance_change"
                        ? " · Usulan perubahan"
                        : " · Data keuangan"}
                  </p>
                ) : null,
              )}
            </article>
          ))}
        </div>
        {uploading && <p role="status">Memproses lampiran…</p>}
        {uploadError && <ErrorBox error={uploadError} />}
        {busy && !uploading && (
          <AgentProgress status={status} messages={messages} hidden={hidden} />
        )}
        {error && <ErrorBox error={error} />}
        <div className="actions agent-chat-actions">
          {busy
            ? !uploading && (
                <Button onClick={() => void stop()}>Hentikan jawaban</Button>
              )
            : messages.some((message) => message.role === "assistant") && (
                <Button onClick={() => void regenerate()}>
                  Ulangi jawaban
                </Button>
              )}
        </div>
      </div>
      <ChatComposer
        question={question}
        setQuestion={setQuestion}
        inputRef={inputRef}
        hidden={hidden}
        busy={busy}
        hasPending={false}
        accountsLoading={false}
        enabled
        visionEnabled={thread.stage2}
        documentMode={thread.stage2}
        accounts={[]}
        attachment={file}
        attachReceipt={attach}
        removeAttachment={() => {
          setFile(null);
          setUploadError(null);
        }}
        toolApprovals={[]}
        examples={[
          "Berapa pengeluaran bulan lalu?",
          "Tampilkan 10 transaksi bulan ini.",
          "Beri saran penghematan berdasarkan pengeluaran bulan lalu.",
        ]}
        onSubmit={submit}
        onClear={onNew}
        onHistory={onHistory}
      />
    </>
  );
}
