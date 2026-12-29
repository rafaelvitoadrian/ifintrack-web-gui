import { useEffect, useRef, useState } from "react";
import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import { buildOverview, dayKeys, reportOverview } from "../utils/overview.js";
import { lastYearFrom, reportModel, summarize } from "../utils/report.js";
import { useResource } from "./useResource.js";

export const pageSize = 50;

/** Null when the server has no report endpoint. */
async function serverReport(id, from, to, signal) {
  try {
    const data = await API.laporanTransaksi(
      id,
      { date_from: from, date_to: to },
      { signal },
    );
    return Array.isArray(data?.categories) ? data : null;
  } catch (error) {
    if ([404, 405].includes(error.status)) return null;
    throw error;
  }
}

/** Account data plus its categories. The last result stays up while the next one loads. */
function useAccountResource(load, dependencies) {
  const { account, session, revision } = useApp();
  const scope = `${session.host}\n${account?.id}`;
  const categories = useResource(
    (signal) => API.listKategori(account.id, { signal }),
    [account?.id, session.host, revision],
    !!account,
  );
  const main = useResource(
    async (signal) => ({ scope, value: await load(account, signal) }),
    [account?.id, session.host, revision, ...dependencies],
    !!account,
  );
  const last = useRef(null);
  if (main.data) last.current = main.data;
  const current = main.data ?? (main.loading ? last.current : null);
  const value = current?.scope === scope ? current.value : null;
  return {
    data: value && { ...value, categories: categories.data ?? [] },
    categoryError: categories.error,
    error: main.error,
    // `loading` blocks the page only when there is nothing to show yet.
    loading: main.loading && !value,
    updating: main.loading,
    reload() {
      main.reload();
      categories.reload();
    },
  };
}

/** One page of transactions with the totals of every matching row. */
export function useTransactionPage(query) {
  return useAccountResource(
    (account, signal) =>
      API.pageTransaksi(account.id, { limit: pageSize, ...query }, { signal }),
    [JSON.stringify(query)],
  );
}

/** Totals, daily cash flow and the latest rows of the `days` days up to `end`. */
export function useOverview(end, days) {
  return useAccountResource(
    async (account, signal) => {
      const keys = dayKeys(end, days);
      const range = { date_from: keys[0], date_to: end };
      const report = await serverReport(account.id, keys[0], end, signal);
      if (!report) {
        const [rows, categories] = await Promise.all([
          API.listTransaksi(account.id, { signal }),
          API.listKategori(account.id, { signal }).catch(() => []),
        ]);
        return { model: buildOverview(rows, categories, end, days) };
      }
      // The report draws one point per day for at most 31 days.
      const parts = [];
      if (days > 31)
        for (let index = 0; index < days; index += 30)
          parts.push(keys.slice(index, index + 30));
      const [recent, ...daily] = await Promise.all([
        API.pageTransaksi(account.id, { ...range, limit: 6 }, { signal }),
        ...parts.map((part) =>
          serverReport(account.id, part[0], part.at(-1), signal),
        ),
      ]);
      const buckets = parts.length
        ? daily.flatMap((part) => part?.buckets ?? [])
        : report.buckets;
      return { model: reportOverview(report, buckets, recent.rows, keys) };
    },
    [end, days],
  );
}

/** Totals per category and month for the report page. */
export function useReport(from, to) {
  const valid = !(from && to && from > to);
  return useAccountResource(
    async (account, signal) => {
      if (!valid) return { model: null };
      const report = await serverReport(account.id, from, to, signal);
      if (!report) {
        const [rows, categories] = await Promise.all([
          API.listTransaksi(account.id, { signal }),
          API.listKategori(account.id, { signal }).catch(() => []),
        ]);
        const inRange = rows.filter((row) => {
          const day = String(row.transactionDate || "").slice(0, 10);
          return (
            [1, 2].includes(Number(row.jenis)) &&
            (!from || (day && day >= from)) &&
            (!to || (day && day <= to))
          );
        });
        return {
          model: {
            ...summarize(account, inRange, categories, { from, to }),
            count: inRange.length,
          },
        };
      }
      // Beyond ten years the server groups by year; the chart shows twelve months.
      const months =
        report.interval === "year"
          ? await serverReport(
              account.id,
              lastYearFrom(report.date_to),
              report.date_to,
              signal,
            )
          : report;
      return {
        model: reportModel(account, report, months?.buckets, { from, to }),
      };
    },
    [from, to],
  );
}

/** `value` once the user has stopped typing. */
export function useSettled(value, delay = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
