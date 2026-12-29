import React, { useEffect, useState } from "react";
import { AIActivity, activityStep, beginActivity } from "./AIActivity.jsx";

// Describe observable stream/tool events, never simulated reasoning or percentages.
export function AgentProgress({ status, messages, hidden }) {
  const last = messages.at(-1);
  const parts = last?.role === "assistant" && status !== "submitted" ? last.parts || [] : [];
  const pending = parts.findLast((part) =>
    part.type.startsWith("tool-") && !["output-available", "output-error", "output-denied"].includes(part.state));
  const writing = parts.some((part) => part.type === "text" && part.text?.trim());
  const key = status === "submitted" ? "connect" : pending ? `tool:${pending.toolCallId || pending.type}` : writing ? "writing" : "waiting";
  const label = status === "submitted" ? "Mengirim pertanyaan…" : pending ? "Membaca data keuangan…" : writing ? "Menyusun jawaban…" : "Menunggu respons model…";
  const detail = pending
    ? pending.type === "tool-get_spending_summary" ? "Mengambil ringkasan pengeluaran dari server." : "Mengambil daftar transaksi dari server."
    : writing ? "Jawaban sedang ditampilkan secara bertahap." : "Permintaan sedang diproses. Anda dapat menghentikannya kapan saja.";
  const [activity, setActivity] = useState(() => activityStep(beginActivity(), key, label, detail));
  useEffect(() => {
    setActivity((current) => activityStep(current, key, label, detail));
  }, [key, label, detail]);
  return (
    <section className="agent-progress" aria-label="Proses analisis AI" aria-busy="true">
      <div className="agent-progress-title"><span className="agent-progress-orbit" aria-hidden="true" />Analisis sedang berlangsung</div>
      <AIActivity activity={activity} hidden={hidden} />
      <small className="agent-progress-hint">Klik status untuk melihat tahapan proses.</small>
    </section>
  );
}
