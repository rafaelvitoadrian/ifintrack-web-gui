import React, { useId } from "react";
import { fmtMoney } from "../utils/format.js";
import { DataTable, Empty } from "./ui.jsx";

export const chartColors = [
  "var(--gold)",
  "var(--orange)",
  "var(--chart-expense)",
  "var(--navy)",
  "var(--chart-blue-light)",
  "var(--chart-other)",
];
const short = (value) =>
  new Intl.NumberFormat("id-ID", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
export function CashflowChart({ rows }) {
  const id = useId().replace(/:/g, "");
  const max = Math.max(1, ...rows.flatMap((row) => [row.income, row.expense]));
  const min = Math.min(0, ...rows.flatMap((row) => [row.income, row.expense]));
  const x = (index) => 42 + (index * 520) / Math.max(1, rows.length - 1);
  const y = (value) => 190 - ((value - min) / (max - min)) * 156;
  const line = (key) =>
    rows
      .map((row, index) => `${index ? "L" : "M"}${x(index)},${y(row[key])}`)
      .join(" ");
  return (
    <div className="fin-cashflow">
      <svg
        viewBox="0 0 580 228"
        role="img"
        aria-label="Grafik pemasukan dan pengeluaran harian"
      >
        <defs>
          {["income", "expense"].map((key, index) => (
            <linearGradient
              key={key}
              id={`${id}-${key}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop
                stopColor={index ? "var(--chart-expense)" : "var(--gold)"}
                stopOpacity=".2"
              />
              <stop
                offset="1"
                stopColor={index ? "var(--chart-expense)" : "var(--gold)"}
                stopOpacity="0"
              />
            </linearGradient>
          ))}
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1="42"
              x2="562"
              y1={y(min + (max - min) * fraction)}
              y2={y(min + (max - min) * fraction)}
              className="fin-gridline"
            />
            <text
              x="32"
              y={y(min + (max - min) * fraction) + 4}
              textAnchor="end"
            >
              {short(min + (max - min) * fraction)}
            </text>
          </g>
        ))}
        {["income", "expense"].map((key, index) => (
          <g key={key}>
            <path
              d={`${line(key)} L562,${y(0)} L42,${y(0)} Z`}
              fill={`url(#${id}-${key})`}
            />
            <path
              d={line(key)}
              fill="none"
              stroke={index ? "var(--chart-expense)" : "var(--gold)"}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            {rows.map((row, index) => (
              <circle
                key={row.date}
                cx={x(index)}
                cy={y(row[key])}
                r="3"
                fill={key === "income" ? "var(--gold)" : "var(--chart-expense)"}
              >
                <title>
                  {row.date} · {key === "income" ? "Pemasukan" : "Pengeluaran"}:{" "}
                  {fmtMoney(row[key])}
                </title>
              </circle>
            ))}
          </g>
        ))}
        {rows
          .filter(
            (_, index) =>
              index === 0 ||
              index === rows.length - 1 ||
              index % Math.ceil(rows.length / 5) === 0,
          )
          .map((row) => (
            <text
              key={row.date}
              x={x(rows.indexOf(row))}
              y="215"
              textAnchor="middle"
            >
              {new Date(row.date + "T12:00:00").toLocaleDateString("id-ID", {
                day: "numeric",
                month: "short",
              })}
            </text>
          ))}
      </svg>
      <div className="fin-chart-legend">
        <span>
          <i style={{ background: chartColors[0] }} />
          Pemasukan
        </span>
        <span>
          <i style={{ background: chartColors[2] }} />
          Pengeluaran
        </span>
      </div>
    </div>
  );
}
export function ExpenseDonut({ rows, total }) {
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
  let offset = 0;
  return (
    <div className="fin-donut-layout">
      <div className="fin-donut">
        <svg
          viewBox="0 0 200 200"
          role="img"
          aria-label={`Total pengeluaran ${fmtMoney(total)}`}
        >
          <circle
            cx="100"
            cy="100"
            r="77"
            fill="none"
            stroke="var(--raised)"
            strokeWidth="29"
          />
          {top.map((row, index) => {
            const share = (row.amount / total) * 100;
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
                strokeWidth="29"
                strokeDasharray={`${share} ${100 - share}`}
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
        <div className="fin-donut-center">
          <small>Total</small>
          <strong>{fmtMoney(total)}</strong>
        </div>
      </div>
      <ul className="fin-donut-legend">
        {top.map((row, index) => (
          <li key={row.id}>
            <i style={{ background: chartColors[index] }} />
            <span>{row.name}</span>
            <strong>{((row.amount / total) * 100).toFixed(0)}%</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
