import React, { useId } from "react";
import { scheduleTimeline, fmtClientTime } from "../utils/schedule.js";

export function ScheduleTimeline({ rows, details, onDetail }) {
  const id = useId().replaceAll(":", "");
  const { points, links, start, end, untimed } = scheduleTimeline(
    rows,
    details,
  );
  if (!points.length)
    return (
      <div className="empty">
        Tidak ada event dengan waktu terjadwal untuk ditampilkan pada Gantt
        chart.
      </div>
    );
  const labelWidth = 250,
    plotWidth = 1000,
    rowHeight = 30,
    top = 44;
  const height = top + points.length * rowHeight + 30;
  const x = (index) =>
    labelWidth +
    ((points[index].date.getTime() - start) / (end - start)) * plotWidth;
  const y = (index) => top + index * rowHeight + rowHeight / 2;
  const openKey = (event, row) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onDetail(row);
    }
  };
  return (
    <>
      <div className="ops-gantt-legend">
        <span className="ops-gantt-dot" />
        Waktu terjadwal
        <span className="muted">
          Dependency ditampilkan jika relasinya tersedia.
        </span>
      </div>
      <div
        className="ops-gantt"
        role="region"
        aria-label="Gantt chart Daily Schedule"
        tabIndex={0}
      >
        <svg
          width={labelWidth + plotWidth + 20}
          height={height}
          role="group"
          aria-label="Timeline event terjadwal"
        >
          <defs>
            <marker
              id={`${id}-arrow`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M0 0L10 5L0 10Z" fill="currentColor" />
            </marker>
          </defs>
          {Array.from({ length: 13 }, (_, i) => {
            const at = labelWidth + (i / 12) * plotWidth;
            const stamp = new Date(start + (i / 12) * (end - start));
            const label = stamp.toLocaleTimeString("id-ID", {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            });
            return (
              <g key={i}>
                <line
                  x1={at}
                  y1={top - 8}
                  x2={at}
                  y2={height - 10}
                  className="ops-gantt-grid"
                />
                <text
                  x={at}
                  y={20}
                  textAnchor={i === 12 ? "end" : "start"}
                  className="ops-gantt-tick"
                >
                  {label}
                </text>
                <text
                  x={at}
                  y={34}
                  textAnchor={i === 12 ? "end" : "start"}
                  className="ops-gantt-tick"
                >
                  {stamp.toLocaleDateString("id-ID", {
                    day: "2-digit",
                    month: "2-digit",
                  })}
                </text>
              </g>
            );
          })}
          {points.map(({ row }, index) => (
            <line
              key={String(row.id)}
              x1={0}
              y1={y(index) + rowHeight / 2}
              x2={labelWidth + plotWidth}
              y2={y(index) + rowHeight / 2}
              className="ops-gantt-grid"
            />
          ))}
          {links.map((link, index) => (
            <path
              key={index}
              d={`M${x(link.from) + 5},${y(link.from)}H${Math.max(x(link.from), x(link.to)) + 15}V${y(link.to)}H${x(link.to) - 6}`}
              fill="none"
              className="ops-gantt-link"
              markerEnd={`url(#${id}-arrow)`}
            />
          ))}
          {points.map(({ row }, index) => (
            <g
              key={String(row.id)}
              tabIndex={0}
              role="button"
              aria-label={`Detail jadwal ${row.name}`}
              onClick={() => onDetail(row)}
              onKeyDown={(event) => openKey(event, row)}
              className="ops-gantt-node"
            >
              <title>
                {row.name} · {fmtClientTime(row.scheduled_time)} · {row.status}
              </title>
              <text
                x={labelWidth - 14}
                y={y(index) + 4}
                textAnchor="end"
                className="ops-gantt-label"
              >
                {String(row.name || "").length > 34
                  ? String(row.name).slice(0, 31) + "…"
                  : row.name}
              </text>
              <rect
                x={x(index) - 5}
                y={y(index) - 5}
                width={10}
                height={10}
                className={`ops-gantt-point ${row.status === "FAILED" ? "failed" : row.status === "DONE" ? "done" : ""}`}
              />
            </g>
          ))}
        </svg>
      </div>
      {untimed > 0 && (
        <p className="ops-raw muted">
          {untimed} event tanpa waktu terjadwal tetap tersedia pada tampilan
          tabel.
        </p>
      )}
    </>
  );
}
