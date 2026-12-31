const prefix = "/__akun/agent";

export async function readAgentResponse(response) {
  if (response.status === 204) return {};
  let data;
  try {
    data = JSON.parse(await response.text());
  } catch {
    throw Object.assign(
      new Error(
        `Asisten mengembalikan respons yang tidak valid (HTTP ${response.status}). Coba kembali atau gunakan chat lama.`,
      ),
      { status: response.status },
    );
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error(
      "Data asisten belum dapat dibaca. Coba kembali atau gunakan chat lama.",
    );
  if (!response.ok)
    throw Object.assign(
      new Error(
        response.status === 401
          ? "Sesi kedaluwarsa. Silakan masuk kembali."
          : typeof data.error === "string"
            ? data.error
            : "Asisten belum dapat dihubungi. Gunakan chat lama atau coba kembali.",
      ),
      {
        status: response.status,
        code: data.code,
        hint:
          [
            data.code === "BACKEND_FORBIDDEN"
              ? "Gunakan URL backend publik yang diizinkan. Alamat LAN tidak dapat dijangkau oleh Mastra di Cloudflare."
              : "",
            data.traceId ? `Referensi: ${data.traceId}` : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined,
      },
    );
  return data;
}

export async function agentFetch(session, path, options = {}) {
  const timeout = AbortSignal.timeout(
    options.timeout ?? (options.body instanceof Blob ? 300000 : 30000),
  );
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  let response;
  try {
    response = await fetch(prefix + path, {
      ...options,
      signal,
      credentials: "omit",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
        Authorization: `Bearer ${session.token}`,
        "x-akun-target": session.host,
      },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error(
      "Asisten belum dapat dihubungi. Periksa koneksi, coba kembali atau gunakan chat lama.",
    );
  }
  return readAgentResponse(response);
}

/** Whether this site has Tebby at all; the site's owner decides. */
export const agentEnabled = () =>
  globalThis.window?.__AKUN_RUNTIME__?.ai?.agentEnabled === true;

/** Transactions Tebby reads in a sentence. Nothing is saved yet. */
export async function readQuickEntry(session, body, signal) {
  try {
    return await agentFetch(session, "/quick-entry", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
      // The model may need its time to think.
      timeout: 120000,
    });
  } catch (error) {
    if (error.status !== 404 || error.code !== "NOT_FOUND") throw error;
    throw new Error(
      "Server Tebby belum mendukung fitur ini. Perbarui server Tebby, atau catat manual.",
    );
  }
}

export function validateDocument(file) {
  if (!file?.size || file.size > 5 * 1024 * 1024)
    throw new Error("Gunakan file berukuran 1 byte hingga 5 MB.");
  if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type))
    throw new Error("Pilih JPG, PNG, atau PDF berisi teks.");
}

export async function uploadDocument(session, threadId, file) {
  validateDocument(file);
  const path = `/threads/${threadId}/attachments`;
  const doc = await agentFetch(session, path, {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      "x-file-name": encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!doc.id || doc.ready !== true) {
    if (doc.id)
      await agentFetch(session, path + "/" + encodeURIComponent(doc.id), {
        method: "DELETE",
      });
    throw new Error(
      "PDF belum dapat dibaca. Kirim halaman hasil pindai sebagai foto JPG atau PNG.",
    );
  }
  return doc;
}
