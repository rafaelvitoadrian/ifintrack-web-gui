import React, { useEffect, useRef, useState } from "react";
import { fmtMoney } from "../utils/format.js";
import { DataTable, Empty } from "./ui.jsx";

export const chartColors = [
  "var(--gold)",
  "var(--orange)",
  "var(--chart-expense)",
  "var(--chart-deep)",
  "var(--chart-blue-light)",
  "var(--chart-other)",
];
const short = new Intl.NumberFormat("id-ID", {
  notation: "compact",
  maximumFractionDigits: 1,
}).format;
const series = [
  { key: "income", label: "Pemasukan", color: "var(--positive)" },
  { key: "expense", label: "Pengeluaran", color: "var(--negative)" },
];
const dayLabel = (row) =>
  new Date(row.date + "T12:00:00").toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
  });

export function CashflowChart({ rows }) {
  const plot = useRef(null);
  const [width, setWidth] = useState(400);
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(1, ...rows.flatMap((row) => [row.income, row.expense]));
  const min = Math.min(0, ...rows.flatMap((row) => [row.income, row.expense]));
  const ticks = Array.from(
    { length: 5 },
    (_, i) => min + ((max - min) * i) / 4,
  );
  const left = 12 + Math.max(...ticks.map((tick) => short(tick).length)) * 7;
  const right = width - 22;
  const last = rows.length - 1;
  const x = (i) => left + ((right - left) * i) / last;
  const y = (amount) => 158 - ((amount - min) / (max - min)) * 140;
  const intervals = Math.min(
    last,
    Math.max(2, Math.floor((right - left) / 60)),
  );
  const active = rows[selected];
  const value = active || rows[last];
  const describe = (row) =>
    `${dayLabel(row)}, pemasukan ${fmtMoney(row.income)}, pengeluaran ${fmtMoney(row.expense)}`;
  function point(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - rect.left) / rect.width;
    setSelected(Math.max(0, Math.min(last, Math.round(fraction * last))));
  }
  return (
    <div className="fin-cashflow">
      <div className="fin-plot" ref={plot}>
        <svg
          height="192"
          role="img"
          aria-label="Grafik pemasukan dan pengeluaran harian"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                x2={right}
                y1={y(tick)}
                y2={y(tick)}
                className="fin-gridline"
              />
              <text x={left - 8} y={y(tick) + 4} textAnchor="end">
                {short(tick)}
              </text>
            </g>
          ))}
          {Array.from({ length: intervals + 1 }, (_, i) =>
            Math.round((i * last) / intervals),
          ).map((index) => (
            <text key={index} x={x(index)} y="181" textAnchor="middle">
              {dayLabel(rows[index])}
            </text>
          ))}
          {series.map(({ key, color }) => (
            <g key={key}>
              <polyline
                points={rows
                  .map((row, index) => `${x(index)},${y(row[key])}`)
                  .join(" ")}
                fill="none"
                stroke={color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeDasharray={key === "expense" ? "5 3" : undefined}
              />
              {rows.map(
                (row, index) =>
                  (index === selected ||
                    (rows.length === 7 && row[key] !== 0)) && (
                    <circle
                      key={row.date}
                      cx={x(index)}
                      cy={y(row[key])}
                      r={index === selected ? 4 : 3}
                      fill={color}
                      stroke="var(--panel)"
                    />
                  ),
              )}
            </g>
          ))}
          {active && (
            <line
              x1={x(selected)}
              x2={x(selected)}
              y1="10"
              y2="161"
              stroke="var(--muted)"
              strokeDasharray="3 4"
            />
          )}
        </svg>
        <input
          type="range"
          aria-label="Telusuri arus kas harian"
          min="0"
          max={last}
          value={active ? selected : last}
          aria-valuetext={describe(value)}
          style={{ left, width: Math.max(right - left, 0) }}
          onChange={(event) => setSelected(event.target.valueAsNumber)}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={(event) => {
            if (
              event.pointerType === "mouse" &&
              !event.target.matches(":focus-visible")
            )
              setSelected(null);
          }}
          onFocus={() => setSelected((i) => i ?? last)}
          onBlur={() => setSelected(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setSelected(null);
          }}
        />
        {active && (
          <div
            className="fin-plot-detail"
            aria-hidden="true"
            style={selected > last / 2 ? { left: 0 } : { right: 0 }}
          >
            <strong>{dayLabel(active)}</strong>
            {series.map(({ key, label }) => (
              <span key={key}>
                {label} <b>{fmtMoney(active[key])}</b>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="fin-chart-legend">
        {series.map(({ key, label, color }) => (
          <span key={key}>
            <i style={{ borderColor: color }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
export function ExpenseDonut({ rows, total }) {
  const [selection, setSelection] = useState(null);
  // Signed corrections cannot be represented honestly as donut slices.
  if (rows.some((row) => row.amount < 0))
    return (
      <div className="panel-body">
        <p className="muted">Rincian termasuk koreksi pengeluaran.</p>
        <DataTable
          rows={rows}
          columns={[
            { key: "name", label: "Kategori" },
            {
              key: "amount",
              label: "Jumlah",
              numeric: true,
              render: (row) => fmtMoney(row.amount),
            },
          ]}
        />
      </div>
    );
  if (!rows.length || total <= 0)
    return <Empty>Belum ada pengeluaran dalam periode ini.</Empty>;
  const top = rows.slice(0, 5);
  if (rows.length > 5)
    top.push({
      id: "other",
      name: "Kategori lainnya",
      amount: rows.slice(5).reduce((sum, row) => sum + row.amount, 0),
    });
  const selected = top.find((row) => row.id === selection);
  let offset = 0;
  return (
    <div className="fin-donut-layout">
      <div className="fin-donut">
        <svg
          viewBox="0 0 200 200"
          role="img"
          aria-label={`Total pengeluaran ${fmtMoney(total)}`}
        >
          {top.map((row, index) => {
            const share = (row.amount / total) * 100;
            const arc =
              top.length === 1 ? 100 : share - Math.min(0.6, share / 4);
            const start = offset;
            offset += share;
            return (
              <circle
                key={row.id}
                cx="100"
                cy="100"
                r="77"
                pathLength="100"
                fill="none"
                stroke={chartColors[index]}
                opacity={selected && selected !== row ? 0.32 : 1}
                strokeWidth={selected === row ? 30 : 25}
                strokeDasharray={`${arc} ${100 - arc}`}
                strokeDashoffset={-start}
                transform="rotate(-90 100 100)"
              >
                <title>
                  {row.name}: {fmtMoney(row.amount)} ({share.toFixed(1)}%)
                </title>
              </circle>
            );
          })}
        </svg>
        <div className="fin-donut-center" aria-live="polite" aria-atomic="true">
          <small>{selected?.name ?? "Total"}</small>
          <strong>{fmtMoney(selected?.amount ?? total)}</strong>
        </div>
      </div>
      <ul className="fin-donut-legend">
        {top.map((row, index) => (
          <li key={row.id}>
            <button
              type="button"
              aria-pressed={selected === row}
              onClick={() => setSelection(selected === row ? null : row.id)}
            >
              <i style={{ background: chartColors[index] }} />
              <span>{row.name}</span>
              <strong>{((row.amount / total) * 100).toFixed(0)}%</strong>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
