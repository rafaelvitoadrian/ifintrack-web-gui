import React, { useEffect, useRef, useState } from "react";
import { fmtMoney } from "../utils/format.js";
import { DataTable, Empty } from "./ui.jsx";

export const incomeSeries = {
  key: "income",
  label: "Pemasukan",
  color: "var(--positive)",
};
export const expenseSeries = {
  key: "expense",
  label: "Pengeluaran",
  color: "var(--negative)",
};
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
const percent = (share) =>
  (share / 100).toLocaleString("id-ID", {
    style: "percent",
    maximumFractionDigits: 1,
  });
const top = 12;
const bottom = 164;

/** Round axis steps that cover every value and always include zero. */
function axis(values) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low || 4) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= rough) * power;
  const first = Math.floor(low / step);
  return Array.from(
    { length: Math.max(1, Math.ceil(high / step)) - first + 1 },
    (_, index) => (first + index) * step,
  );
}

/**
 * Axes, reading by pointer or arrow keys, legend and data table around the marks
 * that `children` draws. A row is { date, label, … }; a series is { key, label,
 * color }, plus `dashed` for a comparison line and `plain` for a value that only
 * the reading and the table show.
 */
function Plot({ rows, series, label, band, reference, children }) {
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
  const drawn = series.filter((item) => !item.plain);
  const ticks = axis([
    ...rows.flatMap((row) => drawn.map((item) => row[item.key] ?? 0)),
    reference?.value ?? 0,
  ]);
  const min = ticks[0];
  const max = ticks.at(-1);
  const left = 12 + Math.max(...ticks.map((tick) => short(tick).length)) * 7;
  const right = width - (band ? 8 : 22);
  const last = rows.length - 1;
  const slot = (right - left) / (band ? rows.length : last || 1);
  const x = (index) => left + slot * (band ? index + 0.5 : index);
  const y = (amount) =>
    bottom - ((amount - min) / (max - min)) * (bottom - top);
  const wide = Math.max(...rows.map((row) => row.label.length)) * 7;
  const every = Math.max(1, Math.ceil((wide + 14) / slot));
  const active = rows[selected];
  const shown = (row) => series.filter((item) => row[item.key] != null);
  const describe = (row) =>
    [
      row.title || row.label,
      ...shown(row).map(
        (item) => `${item.label.toLowerCase()} ${fmtMoney(row[item.key])}`,
      ),
    ].join(", ");
  function point(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const place = ((event.clientX - rect.left) / rect.width) * (right - left);
    const index = band ? Math.floor(place / slot) : Math.round(place / slot);
    setSelected(Math.max(0, Math.min(last, index)));
  }
  return (
    <div className="chart">
      <div className="chart-plot" ref={plot}>
        <svg height="192" role="img" aria-label={label}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                x2={right}
                y1={y(tick)}
                y2={y(tick)}
                className={tick === 0 ? "chart-base" : "chart-grid"}
              />
              <text x={left - 8} y={y(tick) + 4} textAnchor="end">
                {short(tick)}
              </text>
            </g>
          ))}
          {rows.map(
            (row, index) =>
              // Counted from the end, so the latest period keeps its name.
              (last - index) % every === 0 && (
                <text
                  key={row.date}
                  x={Math.min(x(index), width - wide / 2)}
                  y="184"
                  textAnchor="middle"
                >
                  {row.label}
                </text>
              ),
          )}
          {active && !band && (
            <line
              x1={x(selected)}
              x2={x(selected)}
              y1={top}
              y2={bottom}
              className="chart-cursor"
            />
          )}
          {active && band && (
            <rect
              x={x(selected) - slot / 2}
              y={top}
              width={slot}
              height={bottom - top}
              className="chart-band"
            />
          )}
          {reference && (
            <line
              x1={left}
              x2={right}
              y1={y(reference.value)}
              y2={y(reference.value)}
              className="chart-reference"
            />
          )}
          {children({ x, y, slot, selected, drawn })}
        </svg>
        <input
          type="range"
          aria-label={`Telusuri ${label.toLowerCase()}`}
          min="0"
          max={last}
          value={selected ?? last}
          aria-valuetext={describe(active || rows[last])}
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
          onFocus={() => setSelected((index) => index ?? last)}
          onBlur={() => setSelected(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setSelected(null);
          }}
        />
        {active && (
          <div
            className="chart-reading"
            aria-hidden="true"
            style={x(selected) > width / 2 ? { left: 0 } : { right: 0 }}
          >
            <strong>{active.title || active.label}</strong>
            {shown(active).map((item) => (
              <span key={item.key}>
                {item.label} <b>{fmtMoney(active[item.key])}</b>
              </span>
            ))}
          </div>
        )}
      </div>
      {(drawn.length > 1 || reference) && (
        <div className="chart-legend">
          {drawn.map((item) => (
            <span key={item.key}>
              <i
                className={band ? "swatch" : item.dashed ? "dashed" : ""}
                style={{ color: item.color }}
              />
              {item.label}
            </span>
          ))}
          {reference && (
            <span>
              <i className="dashed" />
              {reference.label} {fmtMoney(reference.value)}
            </span>
          )}
        </div>
      )}
      <details className="chart-data">
        <summary>Lihat data</summary>
        <DataTable
          caption={label}
          rows={rows}
          rowKey={(row) => row.date}
          columns={[
            {
              key: "date",
              label: "Tanggal",
              render: (row) => row.title || row.label,
            },
            ...series.map((item) => ({
              key: item.key,
              label: item.label,
              numeric: true,
              render: (row) =>
                row[item.key] == null ? "" : fmtMoney(row[item.key]),
            })),
          ]}
        />
      </details>
    </div>
  );
}

export function LineChart(props) {
  return (
    <Plot {...props}>
      {({ x, y, selected, drawn }) =>
        drawn.map((item) => {
          const points = props.rows.flatMap((row, index) =>
            row[item.key] == null ? [] : [[x(index), y(row[item.key]), index]],
          );
          const end = points.at(-1);
          const dot = points.find(([, , index]) => index === selected) || end;
          return (
            <g key={item.key} style={{ color: item.color }}>
              <polyline
                points={points.map(([px, py]) => `${px},${py}`).join(" ")}
                fill="none"
                stroke="currentColor"
                strokeWidth={item.dashed ? 1.5 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={item.dashed ? "6 4" : undefined}
              />
              {dot && (dot !== end || !item.dashed) && (
                <circle
                  cx={dot[0]}
                  cy={dot[1]}
                  r="4"
                  fill="currentColor"
                  className="chart-dot"
                />
              )}
            </g>
          );
        })
      }
    </Plot>
  );
}

/** A column with a rounded end that grows from the zero line. */
function column(x, width, zero, end) {
  const radius = Math.min(4, width / 2, Math.abs(end - zero));
  const turn = end < zero ? radius : -radius;
  return `M${x},${zero}V${end + turn}Q${x},${end} ${x + radius},${end}H${x + width - radius}Q${x + width},${end} ${x + width},${end + turn}V${zero}Z`;
}
export function ColumnChart(props) {
  return (
    <Plot {...props} band>
      {({ x, y, slot, drawn }) => {
        const gap = slot < 16 ? 1 : 2;
        const width = Math.min(24, (slot * 0.8 + gap) / drawn.length - gap);
        const group = drawn.length * (width + gap) - gap;
        return props.rows.flatMap((row, index) =>
          drawn.map(
            (item, place) =>
              !!row[item.key] && (
                <path
                  key={`${row.date}:${item.key}`}
                  d={column(
                    x(index) - group / 2 + place * (width + gap),
                    width,
                    y(0),
                    y(row[item.key]),
                  )}
                  style={{ fill: item.color }}
                />
              ),
          ),
        );
      }}
    </Plot>
  );
}

/** Parts of one total; the smallest ones are folded into the sixth slice. */
export function CategoryDonut({ rows, total, label, onSelect }) {
  // Signed corrections cannot be represented honestly as donut slices.
  if (rows.some((row) => row.amount < 0))
    return (
      <div className="panel-body">
        <p className="muted">Rincian termasuk koreksi {label}.</p>
        <DataTable
          rows={rows}
          rowKey={(row) => row.id ?? row.name}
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
    return <Empty>Belum ada {label} dalam periode ini.</Empty>;
  const parts = rows.slice(0, 5);
  if (rows.length > 5)
    parts.push({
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
          aria-label={`Total ${label} ${fmtMoney(total)}`}
        >
          {parts.map((row, index) => {
            const share = (row.amount / total) * 100;
            const arc =
              parts.length === 1 ? 100 : share - Math.min(0.6, share / 4);
            const start = offset;
            offset += share;
            return (
              <circle
                key={row.id ?? row.name}
                cx="100"
                cy="100"
                r="77"
                pathLength="100"
                fill="none"
                stroke={chartColors[index]}
                strokeWidth="25"
                strokeDasharray={`${arc} ${100 - arc}`}
                strokeDashoffset={-start}
                transform="rotate(-90 100 100)"
              >
                <title>
                  {row.name}: {fmtMoney(row.amount)} ({percent(share)})
                </title>
              </circle>
            );
          })}
        </svg>
        <div className="fin-donut-center" aria-hidden="true">
          <small>Total</small>
          <strong>{fmtMoney(total)}</strong>
        </div>
      </div>
      <ul className="fin-donut-legend">
        {parts.map((row, index) => (
          <li key={row.id ?? row.name}>
            <CategoryName row={row} onSelect={row.id !== "other" && onSelect}>
              <i style={{ background: chartColors[index] }} />
              <span>{row.name}</span>
              <strong>{percent(Math.round((row.amount / total) * 100))}</strong>
            </CategoryName>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A category that opens its details, when it has a record to open. */
function CategoryName({ row, onSelect, children, ...props }) {
  if (!onSelect || row.id == null) return <div {...props}>{children}</div>;
  return (
    <button type="button" {...props} onClick={() => onSelect(row)}>
      {children}
    </button>
  );
}

/** Ranked bars. With `onSelect` a category opens its own report. */
export function CategoryBars({ rows, tone = "expense", limit, onSelect }) {
  if (!rows.length)
    return <Empty>Belum ada transaksi dalam periode ini.</Empty>;
  const hasCorrections = rows.some((row) => row.amount < 0);
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.amount)));
  return (
    <ol className="category-bars">
      {rows.slice(0, limit).map((row) => (
        <li key={row.id ?? row.name}>
          <CategoryName row={row} onSelect={onSelect} className="category-bar">
            <span className="category-bar-head">
              <span>{row.name}</span>
              <strong className="money">{fmtMoney(row.amount)}</strong>
            </span>
            <span className="bar-track">
              <span
                className={row.tone || tone}
                style={{ width: `${(Math.abs(row.amount) / max) * 100}%` }}
              />
            </span>
            {row.count != null && (
              <small>
                {row.count} transaksi
                {hasCorrections
                  ? " · termasuk koreksi"
                  : ` · ${percent(row.share)}`}
              </small>
            )}
          </CategoryName>
        </li>
      ))}
    </ol>
  );
}

export function Metrics({ items }) {
  return (
    <div className="metrics">
      {items.map((item) => (
        <section className="metric" key={item.label}>
          <h2>{item.label}</h2>
          <strong tabIndex={0} className={`money ${item.tone || ""}`}>
            {item.value}
          </strong>
          {item.note && <small>{item.note}</small>}
        </section>
      ))}
    </div>
  );
}
