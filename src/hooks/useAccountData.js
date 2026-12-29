import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import { useResource } from "./useResource.js";

export function useAccountData() {
  const { account, session, revision } = useApp();
  return useResource(
    async (signal) => {
      const [transactions, categories] = await Promise.allSettled([
        API.listTransaksi(account.id, { signal }),
        API.listKategori(account.id, { signal }),
      ]);
      if (transactions.status === "rejected") throw transactions.reason;
      return {
        transactions: transactions.value,
        categories: categories.status === "fulfilled" ? categories.value : [],
        categoryError:
          categories.status === "rejected" ? categories.reason : null,
      };
    },
    [account?.id, session.host, revision],
    !!account,
  );
}
