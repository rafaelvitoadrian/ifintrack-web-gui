import { Store } from "../store/session.js";
import { readTransactions } from "./ai-stream.js";
import { API } from "./api.js";
import { isMutationRequest } from "./mcp.js";
const config = globalThis.window?.__AKUN_RUNTIME__?.ai || {};
const prefix = config.prefix || "/__akun/ai";
const publicErrors = {
  AI_CONTEXT_UNAVAILABLE:
    "Data kantong belum berhasil disiapkan. Muat ulang halaman dan periksa koneksi backend, lalu coba kembali.",
  AI_CONTEXT_CHANGED:
    "Daftar kantong berubah. Muat ulang halaman agar konteks chatbot diperbarui, lalu coba kembali.",
  AI_QUOTA_EXCEEDED:
    "Kuota layanan AI belum mencukupi untuk permintaan ini. Chat dapat dilanjutkan setelah kuota diperbarui.",
  AI_PROVIDER_AUTH:
    "Akses layanan AI perlu diperbarui oleh pengelola sebelum chat dapat dilanjutkan.",
  AI_MODEL_NOT_ALLOWED:
    "Model AI yang dipilih belum dapat digunakan. Pengelola perlu memilih model yang tersedia.",
  AI_CONTEXT_LIMIT:
    "Konteks chat terlalu panjang. Bersihkan percakapan atau kurangi rincian, lalu coba kembali.",
  AI_RATE_LIMIT:
    "Permintaan AI sedang dibatasi. Silakan coba kembali beberapa saat lagi.",
  AI_FORBIDDEN:
    "Profil izin Anda tidak mengizinkan chat AI. Hubungi administrator.",
  AI_PERMISSION_UNAVAILABLE:
    "Izin akun belum dapat diperiksa. Coba kembali beberapa saat lagi.",
  AI_DAILY_LIMIT: "Batas pertanyaan harian sudah tercapai. Coba lagi besok.",
  AI_PROVIDER_UNAVAILABLE:
    "Layanan AI belum dapat merespons saat ini. Silakan coba kembali beberapa saat lagi.",
};
export async function readAIResponse(response) {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      `Layanan chat mengembalikan respons non-JSON (HTTP ${response.status}). ${response.status >= 500 ? "Server gagal memproses permintaan. Coba kembali setelah beberapa saat." : "Muat ulang halaman dan periksa koneksi server."}`,
    );
  }
  if (!response.ok) {
    const error = new Error(
      response.status === 401
        ? "Sesi kedaluwarsa. Silakan masuk kembali."
        : "Pesan belum dapat diproses. Silakan coba kembali.",
    );
    error.traceId = data?.traceId;
    error.status = response.status;
    error.code = Object.hasOwn(publicErrors, data?.code || "")
      ? data.code
      : undefined;
    error.userMessage =
      response.status === 401 ? error.message : publicErrors[error.code];
    error.retryable = data?.retryable !== false;
    throw error;
  }
  return data;
}
export const suggestions = [
  "Buat akun keuangan baru bernama Kas Harian.",
  "Buat kategori pengeluaran Makan untuk rekening Kas Harian.",
  "Catat pengeluaran makan 25000 hari ini di rekening Kas Harian.",
  "Berapa total pengeluaran saya di semua kantong?",
  "Kantong mana yang pengeluarannya paling besar?",
  "Kategori apa yang paling banyak menghabiskan uang saya?",
  "Bandingkan pengeluaran bulan ini dengan bulan lalu.",
  "Transaksi terbesar saya apa, dan berasal dari kantong mana?",
  "Di mana saya bisa berhemat berdasarkan transaksi saya?",
];
export async function aiStatus(signal) {
  if (!config.enabled)
    return {
      enabled: false,
      reason: "Fitur AI dinonaktifkan pada konfigurasi server.",
    };
  const response = await fetch(prefix + "/config", {
    signal,
    credentials: "omit",
  });
  if (!response.ok) throw new Error("Tidak dapat membaca konfigurasi AI.");
  return readAIResponse(response);
}

// Reads may be retried; approval and write tools deliberately never use this.
async function readContext(stage, index, signal, onProgress, traceId, read) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (signal?.aborted)
      throw signal.reason || new DOMException("Aborted", "AbortError");
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    let timedOut = false;
    const timeout = () => {
      timedOut = true;
      controller.abort();
    };
    // An active large stream may take longer than 20 seconds in total. Only
    // stall time is limited to 20s; the absolute cap still bounds each attempt.
    let idleTimer;
    const heartbeat = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(timeout, 20000);
    };
    heartbeat();
    const timer = setTimeout(timeout, 60000);
    try {
      return await read(controller.signal, heartbeat);
    } catch (cause) {
      if (signal?.aborted) throw signal.reason || cause;
      const status = cause.status || 0;
      const retryable =
        timedOut ||
        cause.retryable === true ||
        cause.isNetwork ||
        cause.name === "TypeError" ||
        [408, 425, 429, 500, 502, 503, 504].includes(status);
      console.warn("[akun-ai] context.read_failed", {
        traceId,
        stage,
        accountPosition: index + 1,
        attempt,
        status,
        reason: timedOut ? "timeout" : cause.code || cause.name,
        retry: retryable && attempt < 2,
      });
      if (retryable && attempt < 2) {
        onProgress(
          `Menyiapkan rekening ${index + 1} · Mengulang pembacaan ${stage === "categories" ? "kategori" : "transaksi"}…`,
        );
        await new Promise((resolve, reject) => {
          const onAbort = () => {
            clearTimeout(delay);
            reject(signal.reason || new DOMException("Aborted", "AbortError"));
          };
          const delay = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          }, 250);
          signal?.addEventListener("abort", onAbort, { once: true });
          if (signal?.aborted) onAbort();
        });
        continue;
      }
      const error = new Error("Pembacaan konteks rekening gagal.", { cause });
      Object.assign(error, {
        traceId,
        stage,
        status,
        code: "AI_CONTEXT_READ_FAILED",
        retryable,
        userMessage:
          status === 401
            ? "Sesi kedaluwarsa. Silakan masuk kembali."
            : `Data ${stage === "categories" ? "kategori" : "transaksi"} rekening ke-${index + 1} belum dapat dibaca. ${status === 403 ? "Periksa akses rekening Anda." : "Periksa koneksi server lalu kirim ulang pertanyaan."}`,
      });
      throw error;
    } finally {
      clearTimeout(timer);
      clearTimeout(idleTimer);
      signal?.removeEventListener("abort", abort);
    }
  }
}
export async function askAI(
  question,
  history,
  signal,
  accountIds = [],
  onProgress = () => {},
  { image, receiptAccountId } = {},
) {
  const target = Store.getHost();
  const token = Store.getToken();
  const headers = { Authorization: "Bearer " + token, "x-akun-target": target };
  const traceId = crypto.randomUUID();
  const prepared = [];
  const uniqueIds = [...new Set(accountIds.map(Number))].filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  const toolContextOnly = !!image || isMutationRequest(question);
  const unavailable = [];
  for (const [index, id] of (toolContextOnly ? [] : uniqueIds).entries()) {
    try {
      onProgress(`Menyiapkan rekening ${index + 1} dari ${uniqueIds.length}…`);
      const categoryList = await readContext(
        "categories",
        index,
        signal,
        onProgress,
        traceId,
        async (readSignal) => {
          const list = await API.listKategori(id, { signal: readSignal });
          if (!Array.isArray(list))
            throw Object.assign(new Error("Format kategori tidak valid."), {
              code: "CATEGORY_SCHEMA_INVALID",
            });
          return list;
        },
      );
      const categories = Object.fromEntries(
        categoryList.map((c) => [c.id, c.category_name]),
      );
      const summary = await readContext(
        "transactions",
        index,
        signal,
        onProgress,
        traceId,
        async (readSignal, heartbeat) => {
          const response = await fetch(
            "/__akun/api/v1/transaksikeuangan/lists?idAkun=" +
              encodeURIComponent(id),
            {
              headers,
              credentials: "omit",
              signal: readSignal,
            },
          );
          if (!response.ok) {
            await response.body?.cancel();
            throw Object.assign(
              new Error(
                `Gagal membaca transaksi rekening ${index + 1} (HTTP ${response.status}).`,
              ),
              { status: response.status },
            );
          }
          return readTransactions(response, id, true, 30, {
            signal: readSignal,
            maxBytes: 8 * 1024 * 1024,
            maxRows: 5000,
            onProgress: (bytes, rows) => {
              heartbeat();
              onProgress(
                `Menyiapkan rekening ${index + 1} dari ${uniqueIds.length} · ${rows.toLocaleString("id-ID")} transaksi…`,
              );
            },
          });
        },
      );
      summary.stats.topCategories = summary.categoryTotals
        .map((c) => ({
          name: categories[c.id] || "Tanpa kategori",
          total: c.total,
          count: c.count,
        }))
        .sort((a, b) => b.total - a.total);
      prepared.push({
        id,
        transaksi: summary.rows,
        fullStats: summary.stats,
        monthly: summary.monthly,
        categories,
      });
    } catch (failure) {
      // Auth/schema failures remain fatal. Temporary read failures can yield
      // a useful subtotal, with the missing account explicitly represented.
      if (
        signal?.aborted ||
        failure.code !== "AI_CONTEXT_READ_FAILED" ||
        !failure.retryable
      )
        throw failure;
      unavailable.push(failure);
      prepared.push({
        id,
        transaksi: [],
        categories: {},
        monthly: [],
        fullStats: {
          total: 0,
          income: 0,
          expense: 0,
          topCategories: [],
          partial: true,
          unavailable: true,
        },
      });
    }
  }
  if (unavailable.length && unavailable.length === prepared.length)
    throw unavailable[0];
  onProgress("AI sedang menyusun jawaban…");
  if (Store.getHost() !== target || Store.getToken() !== token)
    throw new Error("Sesi berubah saat menyiapkan analisis. Silakan ulangi.");
  const response = await fetch(prefix + "/chat", {
    method: "POST",
    credentials: "omit",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target,
      token,
      question,
      history: history.slice(-40),
      prepared,
      toolMode: true,
      toolContextOnly,
      content: [
        { type: "text", text: question },
        ...(image ? [{ type: "image", data: image }] : []),
      ],
      ...(image ? { receiptAccountId } : {}),
      localTime:
        new Date().toLocaleString("sv-SE") +
        " (" +
        Intl.DateTimeFormat().resolvedOptions().timeZone +
        ")",
    }),
  });
  const data = await readAIResponse(response);
  if (typeof data?.answer !== "string" || !data.answer.trim())
    throw new Error("Layanan AI tidak mengembalikan jawaban.");
  return data;
}
