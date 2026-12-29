import React, { useEffect, useState } from "react";
import { CFG } from "../services/config.js";

// Only host-observed events belong here, never model reasoning or raw payloads.
export function beginActivity() {
  return { startedAt: Date.now(), status: "running", steps: [] };
}
export function activityStep(activity, key, label, detail = "") {
  const now = Date.now();
  const steps = [...(activity?.steps || [])];
  const last = steps.at(-1);
  if (last?.key === key && last.status === "running") {
    steps[steps.length - 1] = { ...last, detail };
  } else {
    if (last?.status === "running")
      steps[steps.length - 1] = { ...last, status: "done", endedAt: now };
    steps.push({ key, label, detail, startedAt: now, status: "running" });
  }
  return {
    ...(activity || beginActivity()),
    status: "running",
    endedAt: undefined,
    steps: steps.slice(-16),
  };
}
export function endActivity(activity, status, label, metadata = {}) {
  const now = Date.now();
  return {
    ...activity,
    ...metadata,
    status,
    label,
    endedAt: now,
    steps: (activity?.steps || []).map((step) =>
      step.status === "running"
        ? {
            ...step,
            endedAt: now,
            status: status === "unconfirmed" ? "unconfirmed" : "done",
          }
        : step,
    ),
  };
}
const duration = (ms) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60
    ? `${seconds} dtk`
    : `${Math.floor(seconds / 60)} m ${seconds % 60} dtk`;
};
export function AIActivity({ activity, hidden = false }) {
  const [now, setNow] = useState(Date.now);
  const running = activity.status === "running";
  useEffect(() => {
    if (!running || hidden) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running, hidden]);
  const label = running
    ? activity.steps.at(-1)?.label || "AI sedang bekerja"
    : activity.label;
  return (
    <details className={`ai-activity ${running ? "is-running" : ""}`}>
      <summary aria-label={`Aktivitas AI: ${label}`}>
        <span className="ai-activity-glyph" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="ai-activity-label" role="status">
          {label}
        </span>
        <span className="ai-activity-time">
          {duration((activity.endedAt || now) - activity.startedAt)}
        </span>
        <span className="ai-activity-chevron" aria-hidden="true">
          ⌄
        </span>
      </summary>
      <div className="ai-activity-body">
        <p className="ai-activity-caption">
          Aktivitas aplikasi ·{" "}
          {running ? "Sedang berlangsung" : "Riwayat proses"}
        </p>
        <ol aria-label="Tahapan proses AI">
          {activity.steps.map((step, index) => (
            <li key={`${step.key}:${index}`} data-state={step.status}>
              <span className="ai-step-marker" aria-hidden="true">
                {step.status === "done"
                  ? "✓"
                  : step.status === "unconfirmed"
                    ? "–"
                    : "•"}
              </span>
              <div>
                <strong>{step.label}</strong>
                {step.detail && <small>{step.detail}</small>}
              </div>
              <span className="ai-step-time">
                {duration(
                  (step.endedAt || activity.endedAt || now) - step.startedAt,
                )}
              </span>
            </li>
          ))}
        </ol>
        {activity.issue && (
          <p className="ai-activity-caption">{activity.issue}</p>
        )}
        {activity.model && (
          <p className="ai-activity-caption">Model: {activity.model}</p>
        )}
        {CFG.development && activity.traceId && (
          <p className="ai-activity-trace">
            Trace: <code>{activity.traceId}</code>
          </p>
        )}
      </div>
    </details>
  );
}
