import React, { useEffect, useRef, useState } from "react";
import { aiStatus, askAI } from "../services/ai.js";
import { resolveChatRequest } from "../services/ai-recovery.js";
import {
  prepareToolAction,
  executeToolAction,
  canAutoApprove,
} from "../services/mcp.js";
import { useResource } from "../hooks/useResource.js";
import { useStorage } from "../hooks/useStorage.js";
import { useApp } from "../store/AppProvider.jsx";
import { toolMenu } from "../utils/permissions.js";
import {
  Button,
  ErrorBox,
  Notice,
  Resource,
  useDialogs,
  KeyValues,
} from "./ui.jsx";
import { RichText } from "./RichText.jsx";
import { ChatComposer, ChatStarters } from "./ChatComposer.jsx";
const FinanceAgentChat = React.lazy(() =>
  import("./FinanceAgentChat.jsx").then((module) => ({
    default: module.FinanceAgentChat,
  })),
);
import { agentEnabled } from "../services/finance-agent.js";
import {
  AIActivity,
  beginActivity,
  activityStep,
  endActivity,
} from "./AIActivity.jsx";
export function AIChat({ hidden, onMinimize, onClose }) {
  const { session } = useApp();
  const [mode, setMode] = useStorage("fintrack.ai.mode", "agent");
  const enabled = agentEnabled();
  const props = { hidden, onMinimize, onClose };
  return enabled && mode !== "legacy" ? (
    <React.Suspense
      fallback={
        <aside className="ai-drawer" hidden={hidden} aria-label="Tanya AI">
          <p role="status">Memuat asisten…</p>
        </aside>
      }
    >
      <FinanceAgentChat
        {...props}
        key={`${session.host}\n${session.token}`}
        onLegacy={() => setMode("legacy")}
      />
    </React.Suspense>
  ) : (
    <LegacyAIChat
      {...props}
      onAgent={enabled ? () => setMode("agent") : undefined}
    />
  );
}
function LegacyAIChat({ hidden, onMinimize, onClose, onAgent }) {
  const {
    accounts,
    session,
    refresh,
    toolApprovals,
    grantToolApproval,
    revokeToolApprovals,
    chatMessages: messages,
    chatHistory: history,
    setChatMessages: setMessages,
    setChatHistory: setHistory,
    can,
  } = useApp();
  const canExecute = (preview) =>
    can("ai", "initiate") &&
    !!toolMenu(preview.tool) &&
    can(toolMenu(preview.tool), "initiate");
  const status = useResource(aiStatus, []);
  const dialogs = useDialogs();
  const [question, setQuestion] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [receiptAccountId, setReceiptAccountId] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState(null);
  const activityRef = useRef(null);
  const publishActivity = (next) => {
    activityRef.current = next;
    setActivity(next);
    return next;
  };
  const recordActivity = (key, label, detail) =>
    publishActivity(activityStep(activityRef.current, key, label, detail));
  const showProgress = (text) =>
    text.startsWith("Menyiapkan rekening")
      ? recordActivity("context", "Membaca data kantong", text)
      : recordActivity(
          "provider",
          "Menunggu respons AI",
          "Permintaan telah dikirim ke gateway AI.",
        );
  const changeMessageActivity = (id, update) =>
    setMessages((previous) =>
      previous.map((message) =>
        message.id === id
          ? {
              ...message,
              activity: update(message.activity || beginActivity()),
            }
          : message,
      ),
    );
  const [last, setLast] = useStorage(
    `fintrack.ai.last:${session.host}:${session.identity}`,
    null,
  );
  const controller = useRef(null);
  const input = useRef(null);
  const bodyRef = useRef(null);
  const approvalPanel = useRef(null);
  const submitLock = useRef(false);
  const actionLocks = useRef(new Set());
  async function attachReceipt(file) {
    if (!file || busy || hasPending) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      setError(new Error("Pilih struk PNG, JPEG, atau WebP maksimal 2 MB."));
      return;
    }
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setAttachment({ name: file.name, data });
      setError(null);
    } catch {
      setError(new Error("Gambar belum terbaca. Pilih ulang berkas struk."));
    }
  }
  const hasPending = messages.some(
    (message) => message.action?.status === "pending",
  );
  const isExecuting = messages.some(
    (message) => message.action?.status === "executing",
  );
  const updateAction = (id, patch) =>
    setMessages((previous) =>
      previous.map((message) =>
        message.id === id
          ? {
              ...message,
              metadata:
                {
                  done: "Tindakan selesai",
                  denied: "Usulan ditolak",
                  failed: "Tindakan tidak terkonfirmasi",
                  executing: "Menyimpan perubahan…",
                }[patch.status] || message.metadata,
              action: { ...message.action, ...patch },
            }
          : message,
      ),
    );
  async function executeAction(
    id,
    preview,
    requestId,
    always = false,
    automatic = false,
  ) {
    if (actionLocks.current.has(id)) return;
    if (!canExecute(preview)) {
      updateAction(id, {
        status: "denied",
        result: "Permission profile tidak mengizinkan tindakan ini.",
      });
      return;
    }
    actionLocks.current.add(id);
    if (always) grantToolApproval(preview.scope);
    setBusy(true);
    changeMessageActivity(id, (current) =>
      activityStep(
        current,
        "write",
        "Menyimpan perubahan melalui MCP",
        preview.title,
      ),
    );
    updateAction(id, { status: "executing", automatic });
    try {
      const result = await executeToolAction(preview, requestId);
      changeMessageActivity(id, (current) =>
        endActivity(current, "done", "Perubahan tersimpan"),
      );
      updateAction(id, { status: "done", result: result.message });
      setHistory((previous) =>
        [
          ...previous,
          {
            role: "assistant",
            content: `[Hasil tool terverifikasi] ${JSON.stringify(result)}; ${JSON.stringify(preview.entries)}`,
          },
        ].slice(-40),
      );
      refresh();
    } catch (failure) {
      changeMessageActivity(id, (current) =>
        endActivity(
          current,
          "unconfirmed",
          "Hasil penyimpanan belum terkonfirmasi",
        ),
      );
      console.error("[akun-ai] tool.result_unconfirmed", {
        tool: preview.tool,
        requestId,
        name: failure.name,
      });
      const message =
        /HTTP|JSON|provider|api[- ]?key|stack|\/api\/|JWT|MCP/i.test(
          failure.message,
        )
          ? "Hasil penyimpanan belum terkonfirmasi. Periksa data sebelum mengulang."
          : failure.message;
      updateAction(id, { status: "failed", result: message });
      setHistory((previous) =>
        [
          ...previous,
          {
            role: "assistant",
            content: `[Hasil tool] Tindakan tidak terkonfirmasi berhasil. ${message}`,
          },
        ].slice(-40),
      );
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }
  function denyAction(message) {
    if (actionLocks.current.has(message.id)) return;
    actionLocks.current.add(message.id);
    updateAction(message.id, {
      status: "denied",
      result: "Usulan ditolak. Tidak ada perubahan yang disimpan.",
    });
    changeMessageActivity(message.id, (current) => ({
      ...current,
      status: "done",
      label: "Usulan ditolak · tidak disimpan",
    }));
    setHistory((previous) =>
      [
        ...previous,
        {
          role: "assistant",
          content: `[Keputusan pengguna] ${message.action.title} ditolak; jangan jalankan usulan ini.`,
        },
      ].slice(-40),
    );
  }
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!hidden) input.current?.focus();
  }, [hidden]);
  useEffect(() => {
    if (hidden || busy) return;
    if (hasPending) approvalPanel.current?.focus();
    else input.current?.focus();
  }, [hasPending, busy, hidden]);
  useEffect(() => {
    if (!hidden && bodyRef.current)
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [messages, busy, hidden]);
  useEffect(() => {
    const revealApproval = () => {
      if (hasPending && !hidden && bodyRef.current)
        bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    };
    window.addEventListener("resize", revealApproval);
    return () => window.removeEventListener("resize", revealApproval);
  }, [hasPending, hidden]);
  async function submit(event) {
    event?.preventDefault();
    if (
      submitLock.current ||
      busy ||
      accounts.loading ||
      hasPending ||
      (!question.trim() && !attachment) ||
      (attachment && !receiptAccountId) ||
      !status.data?.enabled
    )
      return;
    submitLock.current = true;
    const submittedText =
      question.trim() ||
      "Baca struk ini dan siapkan transaksi dari totalnya. Tanyakan bila ada rincian yang tidak jelas.";
    const request = attachment
      ? {
          question: submittedText,
          image: attachment,
          receiptAccountId: Number(receiptAccountId),
        }
      : resolveChatRequest(submittedText, messages);
    const text = request.question;
    const image = request.image;
    publishActivity(
      activityStep(
        beginActivity(),
        "request",
        "Menyiapkan permintaan",
        image
          ? "Struk gambar dan kantong tujuan dipilih."
          : "Menyiapkan konteks percakapan.",
      ),
    );
    setBusy(true);
    setError(null);
    setQuestion("");
    setMessages((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "user",
        text: submittedText,
        ...(image ? { metadata: `Struk: ${image.name}` } : {}),
      },
    ]);
    controller.current = new AbortController();
    try {
      const data = await askAI(
        text,
        history,
        controller.current.signal,
        (accounts.data || []).map((account) => account.id),
        showProgress,
        image
          ? { image: image.data, receiptAccountId: request.receiptAccountId }
          : {},
      );
      recordActivity("response", "Respons AI diterima");
      if (data.actions?.[0])
        recordActivity(
          "preview",
          "Memeriksa usulan melalui MCP",
          "Memvalidasi kantong, isian, dan data terbaru sebelum persetujuan.",
        );
      const metadata = data.stats?.contextOnly
        ? ""
        : `${data.stats?.total ?? "?"} transaksi dibaca${data.stats?.partial ? " · Data sebagian; total belum lengkap" : ""}`;
      const preview = data.actions?.[0]
        ? await prepareToolAction(
            {
              tool: data.actions[0].tool,
              arguments: data.actions[0].arguments,
            },
            controller.current.signal,
          )
        : null;
      const messageId = crypto.randomUUID();
      const requestId = crypto.randomUUID();
      const incompleteAnalysis =
        data.stats?.partial && !data.stats?.contextOnly;
      const completedActivity = endActivity(
        activityRef.current,
        preview
          ? "waiting"
          : data.recovered || incompleteAnalysis
            ? "unconfirmed"
            : "done",
        preview
          ? "Menunggu persetujuan Anda"
          : data.recovered
            ? "Belum ada perubahan disimpan"
            : incompleteAnalysis
              ? "Analisis sebagian · data belum lengkap"
              : "Respons siap",
        { traceId: data.traceId, model: data.model },
      );
      publishActivity(null);
      setMessages((previous) => [
        ...previous,
        {
          id: messageId,
          role: "assistant",
          text: data.answer,
          activity: completedActivity,
          metadata: preview ? "Usulan perubahan · belum disimpan" : metadata,
          accounts: data.accounts,
          ...(incompleteAnalysis && !preview ? { retryRequest: request } : {}),
          ...(preview
            ? { action: { ...preview, status: "pending", requestId } }
            : {}),
        },
      ]);
      setHistory((previous) =>
        [
          ...previous,
          { role: "user", content: text },
          {
            role: "assistant",
            content:
              data.answer +
              (preview
                ? `\n[Usulan tool belum dijalankan] ${JSON.stringify({ tool: preview.tool, arguments: preview.arguments })}`
                : ""),
          },
        ].slice(-40),
      );
      setLast({ answer: data.answer, accounts: data.accounts, at: Date.now() });
      setAttachment(null);
      if (
        preview &&
        !image &&
        toolApprovals.includes(preview.scope) &&
        canAutoApprove(preview.tool, text)
      ) {
        await executeAction(messageId, preview, requestId, false, true);
      }
    } catch (failure) {
      if (failure.name !== "AbortError") {
        const failedActivity = endActivity(
          activityRef.current,
          "unconfirmed",
          "Permintaan belum selesai",
          { traceId: failure.traceId },
        );
        publishActivity(null);
        console.error("[akun-ai] chat.request_failed", {
          name: failure.name,
          traceId: failure.traceId,
          status: failure.status,
          code: failure.code,
          stage: failure.stage,
        });
        const friendly =
          failure.userMessage ||
          (image ||
          canAutoApprove("create_", text) ||
          canAutoApprove("update_", text)
            ? "Belum ada perubahan yang disimpan. Silakan kirim ulang pesan Anda."
            : "Saya belum dapat menyelesaikan jawaban ini. Silakan coba kembali.");
        setMessages((previous) => [
          ...previous,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            text: friendly,
            activity: failedActivity,
            retryRequest: request,
          },
        ]);
        // Failed turns remain visible in the UI, but are not model context.
      }
    } finally {
      publishActivity(null);
      setBusy(false);
      submitLock.current = false;
      input.current?.focus();
    }
  }
  const active = status.data?.active;
  return (
    <aside className="ai-drawer" hidden={hidden} aria-label="Tanya AI">
      <header className="panel-head">
        <h2>Tanya AI · semua kantong</h2>
        <div className="actions">
          {onAgent && (
            <Button onClick={onAgent} disabled={busy || hasPending}>
              Analisis baru
            </Button>
          )}
          <Button
            icon="minus"
            onClick={onMinimize}
            aria-label="Minimalkan chat"
          />
          <Button
            icon="close"
            onClick={onClose}
            disabled={isExecuting}
            aria-label="Tutup chat"
          />
        </div>
      </header>
      <div className="chat-body" ref={bodyRef}>
        <Resource resource={status}>
          {!status.data?.enabled ? (
            <Notice tone="warn">
              {status.data?.reason || "AI tidak aktif."}
            </Notice>
          ) : (
            <>
              {!messages.length && !question && (
                <ChatStarters inputRef={input} setQuestion={setQuestion} />
              )}
              <p className="muted">
                Periksa usulan perubahan kantong, kategori, dan transaksi
                sebelum menyetujuinya.
              </p>
              {active?.fallbackReady && (
                <Notice>Provider cadangan siap.</Notice>
              )}
            </>
          )}
        </Resource>
        <div role="log" aria-live="polite">
          {messages.map((message) => (
            <article
              className={`chat-message ${message.role}`}
              key={message.id}
            >
              <strong>{message.role === "user" ? "Anda" : "AI"}</strong>
              {message.activity && (
                <AIActivity activity={message.activity} hidden={hidden} />
              )}
              <RichText text={message.text} />
              {message.metadata && <small>{message.metadata}</small>}
              {message.action && (
                <section
                  className="chat-approval"
                  aria-label="Persetujuan tindakan"
                  ref={
                    message.action.status === "pending" ? approvalPanel : null
                  }
                  tabIndex={-1}
                >
                  <h3>{message.action.title}</h3>
                  <KeyValues entries={message.action.entries || []} />
                  {message.action.previous?.length > 0 && (
                    <details>
                      <summary>Data sebelum perubahan</summary>
                      <KeyValues entries={message.action.previous} />
                    </details>
                  )}
                  {message.action.status === "pending" && (
                    <>
                      <p>Anda yakin ingin menyimpan perubahan ini?</p>
                      <small>
                        Selalu izinkan berlaku untuk {message.action.scopeLabel}{" "}
                        selama sesi halaman ini. Izin dapat dicabut kapan saja.
                      </small>
                      <div className="actions">
                        <Button
                          permission={
                            toolMenu(message.action.tool) || "unknown"
                          }
                          access="initiate"
                          variant="primary"
                          disabled={busy || !can("ai", "initiate")}
                          onClick={() =>
                            executeAction(
                              message.id,
                              message.action,
                              message.action.requestId,
                            )
                          }
                        >
                          Izinkan sekali
                        </Button>
                        <Button
                          permission={
                            toolMenu(message.action.tool) || "unknown"
                          }
                          access="initiate"
                          disabled={busy || !can("ai", "initiate")}
                          onClick={() =>
                            executeAction(
                              message.id,
                              message.action,
                              message.action.requestId,
                              true,
                            )
                          }
                        >
                          Selalu izinkan
                        </Button>
                        <Button
                          disabled={busy}
                          onClick={() => denyAction(message)}
                        >
                          Tolak
                        </Button>
                      </div>
                    </>
                  )}
                  {message.action.status === "executing" && (
                    <p role="status">Menyimpan…</p>
                  )}
                  {message.action.result && (
                    <p
                      role={
                        message.action.status === "failed" ? "alert" : "status"
                      }
                      className={
                        message.action.status === "failed"
                          ? "negative"
                          : message.action.status === "done"
                            ? "positive"
                            : "muted"
                      }
                    >
                      {message.action.result}
                    </p>
                  )}
                  {message.action.automatic && (
                    <small>
                      Diizinkan otomatis sesuai izin Anda untuk tindakan ini.
                    </small>
                  )}
                </section>
              )}
            </article>
          ))}
        </div>
        {activity && <AIActivity activity={activity} hidden={hidden} />}
        {error && <ErrorBox error={error} />}
      </div>
      <ChatComposer
        question={question}
        setQuestion={setQuestion}
        inputRef={input}
        hidden={hidden}
        busy={busy}
        hasPending={hasPending}
        accountsLoading={accounts.loading}
        enabled={!!status.data?.enabled}
        visionEnabled={!!status.data?.vision?.enabled}
        accounts={accounts.data || []}
        attachment={attachment}
        attachReceipt={attachReceipt}
        removeAttachment={() => setAttachment(null)}
        receiptAccountId={receiptAccountId}
        setReceiptAccountId={setReceiptAccountId}
        onSubmit={submit}
        onClear={() => {
          setMessages([]);
          setHistory([]);
          setError(null);
        }}
        onHistory={() =>
          dialogs.open({
            title: "Jawaban terakhir",
            children: last ? (
              <div className="stack">
                <RichText text={last.answer} />
                <small>{new Date(last.at).toLocaleString("id-ID")}</small>
              </div>
            ) : (
              <p>Belum ada analisis.</p>
            ),
          })
        }
        toolApprovals={toolApprovals}
        revokeToolApprovals={revokeToolApprovals}
      />
    </aside>
  );
}
