// Reuse the existing integration unchanged. Never set the shared browser Store.
import { API } from "../../src/services/api.js";
import backendHeaders from "../../server/backend-headers.js";
import { AgentError } from "./errors.js";

export type FinanceSession = {
  target: string;
  token: string;
  principal: string;
  resource: string;
};
export type Transaction = {
  id: number;
  idAkunKeuangan: number;
  nominal: string | number;
  jenis: number;
  name?: string;
  description?: string;
  transactionDate: string;
  category?: { id?: number };
};
export interface FinanceClient {
  accounts(): Promise<any[]>;
  categories(accountId: number): Promise<any[]>;
  transactions(accountId: number): Promise<Transaction[]>;
}

export function requestOptions(
  target: string,
  token: string,
  signal?: AbortSignal,
) {
  return {
    host: target,
    auth: false,
    headers: {
      Authorization: `Bearer ${token}`,
      ...backendHeaders.ngrokHeaders(target),
    },
    signal,
    timeout: 30_000,
  };
}

export async function verifySession(
  target: string,
  token: string,
  signal: AbortSignal,
): Promise<FinanceSession> {
  try {
    const result = await API.whoami(requestOptions(target, token, signal));
    const principal = String(result.data || "").trim();
    if (!/^[\p{L}\p{N}@._+\-]{1,200}$/u.test(principal))
      throw new AgentError(
        401,
        "INVALID_SESSION",
        "Sesi tidak valid. Silakan login kembali.",
      );
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${target}\0${principal}`),
    );
    const resource = Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    return { target, token, principal, resource };
  } catch (error: any) {
    if (error instanceof AgentError) throw error;
    if ([401, 403].includes(error?.status))
      throw new AgentError(
        401,
        "INVALID_SESSION",
        "Sesi berakhir atau tidak valid. Silakan login kembali.",
      );
    throw new AgentError(
      503,
      "AUTH_UNAVAILABLE",
      "Server belum dapat memverifikasi sesi Anda.",
    );
  }
}

export function createFinanceClient(
  session: FinanceSession,
  signal: AbortSignal,
): FinanceClient {
  const opts = requestOptions(session.target, session.token, signal);
  let accountRead: Promise<any[]> | undefined;
  const read = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation();
    } catch (error: any) {
      if (error instanceof AgentError) throw error;
      throw new AgentError(
        [401, 403].includes(error?.status) ? 401 : 503,
        "DATA_UNAVAILABLE",
        "Data belum dapat dibaca. Periksa sesi atau coba kembali; total belum dapat dipastikan.",
      );
    }
  };
  const accounts = () =>
    (accountRead ??= read(() => API.listAkun(opts)).then((rows: any[]) => {
      if (!Array.isArray(rows) || rows.length > 1000)
        throw new Error("Invalid account list");
      return rows;
    }));
  const assertOwned = async (id: number) => {
    if (!(await accounts()).some((row) => Number(row.id) === id))
      throw new AgentError(
        403,
        "ACCOUNT_FORBIDDEN",
        "Rekening bukan milik sesi ini.",
      );
  };
  return {
    accounts,
    async categories(id) {
      await assertOwned(id);
      const rows = await read(() => API.listKategori(id, opts));
      if (!Array.isArray(rows)) throw new Error("Invalid categories");
      return rows.filter((row: any) => {
        const owner = row.idAkunKeuangan ?? row.akunKeuangan?.id;
        return owner == null || Number(owner) === id;
      });
    },
    async transactions(id) {
      await assertOwned(id);
      const rows = await read(() => API.listTransaksi(id, opts));
      if (!Array.isArray(rows) || rows.length > 10_000)
        throw new AgentError(
          422,
          "DATA_LIMIT",
          "Data terlalu besar untuk analisis ini. Batas baca saat ini 10.000 transaksi per rekening.",
        );
      // Fail closed, including records whose ownership cannot be established.
      if (rows.some((row: any) => Number(row.idAkunKeuangan) !== id))
        throw new AgentError(
          502,
          "DATA_OWNERSHIP",
          "Respons transaksi tidak sesuai rekening. Analisis dibatalkan.",
        );
      return rows;
    },
  };
}
