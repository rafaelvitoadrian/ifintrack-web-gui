import { useEffect, useRef, useState } from "react";
import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import { overviewModel } from "../utils/overview.js";
import { today } from "../utils/period.js";
import { localOverview, localReport, reportModel } from "../utils/report.js";
import { useResource } from "./useResource.js";

export const pageSize = 50;

/**
 * `request`, or the same answer counted from every transaction when the server
 * has no such endpoint. `list` is the part every complete answer has.
 */
async function orLocal(request, list, count, id, signal) {
  try {
    const data = await request;
    if (Array.isArray(data?.[list])) return data;
  } catch (error) {
    if (![404, 405].includes(error.status)) throw error;
  }
  const [rows, categories] = await Promise.all([
    API.listTransaksi(id, { signal }),
    API.listKategori(id, { signal }).catch(() => []),
  ]);
  return count(rows, categories);
}

/**
 * Account data plus its categories, unless the caller already has them. The last
 * result stays up while the next one loads.
 */
function useAccountResource(load, dependencies, withCategories = true) {
  const { account, session, revision } = useApp();
  const scope = `${session.host}\n${account?.id}`;
  const categories = useResource(
    (signal) => API.listKategori(account.id, { signal }),
    [account?.id, session.host, revision],
    !!account && withCategories,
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
export function useTransactionPage(query, withCategories) {
  return useAccountResource(
    (account, signal) =>
      API.pageTransaksi(account.id, { limit: pageSize, ...query }, { signal }),
    [JSON.stringify(query)],
    withCategories,
  );
}

/** The home screen's trend, spending and latest transactions up to `date`. */
export function useOverview(date) {
  return useAccountResource(
    async (account, signal) => {
      const [data, recent, budgets] = await Promise.all([
        orLocal(
          API.ringkasanTransaksi(account.id, date, { signal }),
          "daily",
          (rows, categories) => localOverview(rows, categories, date),
          account.id,
          signal,
        ),
        API.pageTransaksi(account.id, { limit: 5 }, { signal }),
        // Only an extra here: the page of its own reports what went wrong.
        API.listBudgets(account.id, date, { signal }).catch(() => []),
      ]);
      return { model: overviewModel(data), recent: recent.rows, budgets };
    },
    [date],
  );
}

/** Budgets of the account in the current week and month. */
export function useBudgets() {
  const date = today();
  return useAccountResource(
    async (account, signal) => ({
      budgets: await API.listBudgets(account.id, date, { signal }),
    }),
    [date],
  );
}

/** Totals, chart points and categories of a period, or of one category in it. */
export function useReport({ from, to, category }, withCategories) {
  const valid = !(from && to && from > to);
  return useAccountResource(
    async (account, signal) => {
      if (!valid) return { model: null };
      const data = await orLocal(
        API.laporanTransaksi(
          account.id,
          { date_from: from, date_to: to, category_id: category },
          { signal },
        ),
        "buckets",
        (rows, categories) =>
          localReport(rows, categories, { from, to, category }),
        account.id,
        signal,
      );
      return { model: reportModel(data, today()) };
    },
    [from, to, category],
    withCategories,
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
