import React, { useId } from "react";
import { fmtMoney } from "../utils/format.js";
import { Empty } from "./ui.jsx";

export function TrendChart({ rows }) {
  const id = useId();
  if (!rows.length)
    return <Empty>Belum ada transaksi bertanggal untuk grafik.</Empty>;
  const max = Math.max(1, ...rows.flatMap((row) => [row.income, row.expense]));
  const min = Math.min(0, ...rows.flatMap((row) => [row.income, row.expense]));
  const x = (index) => 58 + index * (600 / Math.max(1, rows.length - 1));
  const y = (value) => 180 - ((value - min) / (max - min)) * 140;
  return (
    <div className="chart">
      <svg viewBox="0 0 720 225" role="img" aria-labelledby={id}>
        <title id={id}>
          Tren pemasukan dan pengeluaran bulanan. Nilai lengkap tersedia pada
          tabel arus kas.
        </title>
        {[0, 0.5, 1].map((ratio) => (
          <g key={ratio}>
            <line
              x1="58"
              x2="670"
              y1={y(min + (max - min) * ratio)}
              y2={y(min + (max - min) * ratio)}
              className="chart-grid"
            />
            <text x="52" y={y(min + (max - min) * ratio) + 4} textAnchor="end">
              {new Intl.NumberFormat("id-ID", {
                notation: "compact",
                maximumFractionDigits: 1,
              }).format(min + (max - min) * ratio)}
            </text>
          </g>
        ))}
        {["income", "expense"].map((kind) => (
          <g key={kind} className={kind}>
            <polyline
              points={rows
                .map((row, index) => `${x(index)},${y(row[kind])}`)
                .join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            {rows.map((row, index) => (
              <circle
                key={row.month}
                cx={x(index)}
                cy={y(row[kind])}
                r="3"
                fill="currentColor"
              >
                <title>
                  {row.month}: {kind === "income" ? "+" : "−"}
                  {fmtMoney(row[kind])}
                </title>
              </circle>
            ))}
          </g>
        ))}
        {rows.map(
          (row, index) =>
            (index === 0 ||
              index === rows.length - 1 ||
              index % Math.max(1, Math.ceil(rows.length / 6)) === 0) && (
              <text key={row.month} x={x(index)} y="207" textAnchor="middle">
                {row.month}
              </text>
            ),
        )}
      </svg>
      <div className="chart-legend">
        <span className="positive">─ + Pemasukan</span>
        <span className="negative">┄ − Pengeluaran</span>
      </div>
    </div>
  );
}
export function CategoryBars({ rows, tone = "expense" }) {
  const hasCorrections = rows.some(row => row.amount < 0);
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.amount)));
  if (!rows.length)
    return <Empty>Belum ada transaksi dalam periode ini.</Empty>;
  return (
    <div
      className="category-bars"
      role="region"
      aria-label={tone === "income" ? "Kategori pemasukan" : "Kategori pengeluaran"}
      tabIndex={0}
    >
      {rows.map((row) => (
        <div className="category-bar" key={row.id ?? row.name}>
          <div>
            <span>{row.name}</span>
            <strong className="money">{fmtMoney(row.amount)}</strong>
          </div>
          <div className="bar-track">
            <span
              className={tone}
              style={{ width: `${Math.min(100, (Math.abs(row.amount) / max) * 100)}%` }}
            />
          </div>
          <small>
            {row.count} transaksi{hasCorrections ? " · termasuk koreksi" : Number.isFinite(row.share) ? ` · ${row.share.toFixed(1)}%` : ""}
          </small>
        </div>
      ))}
    </div>
  );
}
export function Metrics({ items }) {
  return (
    <div className="metrics">
      {items.map((item) => (
        <section className="metric" key={item.label}>
          <h2>{item.label}</h2>
          <strong tabIndex={0} className={`money ${item.tone || ""}`}>{item.value}</strong>
          <small>{item.note}</small>
        </section>
      ))}
    </div>
  );
}
