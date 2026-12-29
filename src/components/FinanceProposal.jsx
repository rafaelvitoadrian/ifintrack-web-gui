import React, { useEffect, useRef, useState } from "react";
import { agentFetch } from "../services/finance-agent.js";
import { useApp } from "../store/AppProvider.jsx";
import { toolMenu } from "../utils/permissions.js";
import { Button, ErrorBox } from "./ui.jsx";

export function FinanceProposal({ proposal, threadId, busy }) {
  const { session, can, accounts } = useApp();
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const path = `/threads/${threadId}/actions/${encodeURIComponent(proposal.proposalId)}`;
  const menu = toolMenu(proposal.tool);
  const allowed = menu && can("ai", "initiate") && can(menu, "initiate");
  useEffect(() => {
    const controller = new AbortController();
    agentFetch(session, path, { signal: controller.signal })
      .then(setResult)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [path, session.token, session.host]);

  async function decide(decision) {
    if (lock.current || busy || (decision === "approve" && !allowed)) return;
    lock.current = true;
    setSaving(true);
    setError(null);
    try {
      const next = await agentFetch(
        session,
        path,
        decision ? { method: "POST", body: JSON.stringify({ decision }) } : {},
      );
      setResult(next);
      if (next.status === "applied") accounts.reload();
    } catch (failure) {
      // Check the server's decision before offering any further write.
      setResult(null);
      setError(failure);
    } finally {
      setSaving(false);
      lock.current = false;
    }
  }
  return (
    <section className="agent-proposal">
      <strong>{proposal.title}</strong>
      {proposal.summary?.map(({ label, value }, i) => (
        <div key={i}>
          {label} · {value}
        </div>
      ))}
      {result?.message && <p role="status">{result.message}</p>}
      {error && <ErrorBox error={error} />}
      {result?.status === "pending" && (
        <div className="actions">
          <Button
            disabled={busy || saving || !allowed}
            onClick={() => decide("approve")}
          >
            Setujui dan simpan
          </Button>
          <Button disabled={busy || saving} onClick={() => decide("decline")}>
            Tolak
          </Button>
        </div>
      )}
      {(error || result?.status === "applying") && (
        <Button disabled={busy || saving} onClick={() => decide()}>
          Periksa status
        </Button>
      )}
    </section>
  );
}
