import React from "react";
import { useApp } from "../store/AppProvider.jsx";
import { agentEnabled } from "../services/finance-agent.js";
import { Button, Notice } from "./ui.jsx";
const FinanceAgentChat = React.lazy(() =>
  import("./FinanceAgentChat.jsx").then((module) => ({
    default: module.FinanceAgentChat,
  })),
);

/** Tebby, the site's only AI: every question goes to the Mastra server. */
export function AIChat({ hidden, onMinimize, onClose }) {
  const { session } = useApp();
  if (!agentEnabled())
    return (
      <aside className="ai-drawer" hidden={hidden} aria-label="Tanya AI">
        <header className="panel-head">
          <h2>Tebby AI</h2>
          <div className="actions">
            <Button icon="close" onClick={onClose} aria-label="Tutup chat" />
          </div>
        </header>
        <div className="chat-body">
          <Notice>
            Tebby belum aktif di situs ini. Hubungi pengelola untuk
            mengaktifkannya.
          </Notice>
        </div>
      </aside>
    );
  return (
    <React.Suspense
      fallback={
        <aside className="ai-drawer" hidden={hidden} aria-label="Tanya AI">
          <p role="status">Memuat asisten…</p>
        </aside>
      }
    >
      <FinanceAgentChat
        hidden={hidden}
        onMinimize={onMinimize}
        onClose={onClose}
        key={`${session.host}\n${session.token}`}
      />
    </React.Suspense>
  );
}
