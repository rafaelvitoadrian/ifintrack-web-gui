const prefix = "/__akun/agent";

export async function readAgentResponse(response) {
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
        status: response.status, code: data.code,
        hint: [
          data.code === "BACKEND_FORBIDDEN" ? "Gunakan URL backend publik yang diizinkan. Alamat LAN tidak dapat dijangkau oleh Mastra di Cloudflare." : "",
          data.traceId ? `Referensi: ${data.traceId}` : "",
        ].filter(Boolean).join(" ") || undefined,
      },
    );
  return data;
}

export async function agentFetch(session, path, options = {}) {
  const timeout = AbortSignal.timeout(30000);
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
