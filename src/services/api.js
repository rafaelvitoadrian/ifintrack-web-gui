import { readable, statusText } from "../utils/errors.js";
import { CFG } from "./config.js";
import { assertRequestPermission } from "./authorization.js";
import { Payload } from "../utils/payload.js";
import {
  normalizeUser,
  permissionProfileForm,
  permissionProfileUpdateForm,
  userRoleForm,
  roleId,
} from "../utils/users.js";
import { Store } from "../store/session.js";
import { auditEventsQuery, redactAuditValue } from "../utils/audit.js";
import {
  normalizeAccountDto,
  normalizeCategoryDto,
  normalizeTransactionDto,
} from "../utils/dto.js";
import { pageLocally } from "../utils/transactions.js";
const runtime = globalThis.window?.__AKUN_RUNTIME__ || {};
/*
 * api.js - HTTP client untuk akunkeuangan-service-v2.
 *
 *Dua mode, ditentukan oleh window.__AKUN_RUNTIME__ yang di-inject oleh ui/serve.js:
 *
 *  1) mode "proxy"  -> UI dibuka via `node ui/serve.js`
 *     Request dikirim ke /__akun<path> dengan header x-akun-target: <host pilihan user>.
 *     Browser hanya bicara ke server UI sendiri (same-origin) sehingga TIDAK ada
 *     masalah CORS, dan host tujuan tetap bisa diganti bebas dari form login.
 *
 *  2) mode "direct" -> UI di-host dengan static server lain
 *     Request dikirim langsung ke <host><path>. Hanya berhasil bila backend
 *     mengirim header CORS (backend ini tidak punya konfigurasi CORS).
 */

const RUNTIME = Object.assign(
  {
    mode: "direct",
    proxyPrefix: CFG.proxyPrefix,
    proxyTargetHeader: CFG.proxyTargetHeader,
  },
  runtime || {},
);

const listeners = { log: [] };
const expiredListeners = new Set();
const validationListeners = new Set();
function onValidation(fn) {
  validationListeners.add(fn);
  return () => validationListeners.delete(fn);
}
let dailyScheduleHeaderCache = null;

function onLog(fn) {
  listeners.log.push(fn);
  return () => {
    listeners.log = listeners.log.filter((f) => f !== fn);
  };
}
function emit(entry) {
  listeners.log.forEach((f) => {
    try {
      f(entry);
    } catch (e) {
      /* ignore */
    }
  });
}

/* ---------------- Host ---------------- */
function normalizeHost(raw) {
  let host = String(raw || "").trim();
  if (!host) host = CFG.defaultHost;
  if (!/^https?:\/\//i.test(host)) host = "http://" + host;
  host = host.replace(/\/+$/, "");
  return host;
}

function buildUrl(path, host) {
  if (RUNTIME.mode === "proxy") {
    const prefix = RUNTIME.proxyPrefix || CFG.proxyPrefix;
    return prefix + path;
  }
  return normalizeHost(host) + path;
}

function targetHeaders(host) {
  if (RUNTIME.mode !== "proxy") return {};
  const header = RUNTIME.proxyTargetHeader || CFG.proxyTargetHeader;
  return { [header]: normalizeHost(host) };
}

function isProxyMode() {
  return RUNTIME.mode === "proxy";
}

function isDailySchedulePath(path) {
  return /^\/dailyschedule(?:\/|$)/i.test(String(path || ""));
}

/**
 * Metadata header service Daily Schedule tidak sama dengan identitas login
 * (email). Resolve record user dari endpoint terautentikasi /api/v2/user,
 * kemudian pakai username + id record untuk semua nilai Effective*Ident.
 * Cache hanya di memori dan terikat pada token serta email sesi.
 */
async function dailyScheduleHeaders() {
  const store = Store;
  const identity = store && String(store.getIdentity() || "").trim();
  const token = store && store.getToken();
  const apiHost = store && normalizeHost(store.getHost());
  if (!identity || !token) {
    throw new ApiError(
      "Header Daily Schedule membutuhkan sesi login yang aktif.",
    );
  }
  if (
    dailyScheduleHeaderCache &&
    dailyScheduleHeaderCache.identity === identity &&
    dailyScheduleHeaderCache.token === token &&
    dailyScheduleHeaderCache.apiHost === apiHost
  ) {
    if (dailyScheduleHeaderCache.headers)
      return dailyScheduleHeaderCache.headers;
    return dailyScheduleHeaderCache.promise;
  }

  const cacheEntry = { identity, token, apiHost, headers: null, promise: null };
  cacheEntry.promise = (async () => {
    const result = await get(CFG.paths.userList, { host: apiHost });
    const data = result.data;
    const users = rowsOf(data).map(normalizeUser).filter(Boolean);
    const user = users.find(
      (row) =>
        String((row && row.email) || "")
          .trim()
          .toLowerCase() === identity.toLowerCase(),
    );
    if (!user) {
      throw new ApiError(
        `User login "${identity}" tidak ditemukan di GET ${CFG.paths.userList}; header Daily Schedule tidak dibuat.`,
      );
    }

    const username = String(user.username || "")
      .trim()
      .toUpperCase();
    const userIdent = user.id;
    if (
      !username ||
      userIdent === null ||
      userIdent === undefined ||
      String(userIdent).trim() === ""
    ) {
      throw new ApiError(
        `Data user "${identity}" tidak memiliki username atau id; header Daily Schedule tidak dibuat.`,
      );
    }

    const ident = String(userIdent).trim();
    cacheEntry.headers = {
      user: username,
      roles: "ADMIN:USER",
      filter: `Participant:AKN/${username},EffectiveUserIdent:${ident},EffectiveUserAccountIdent:${ident},EffectivePermissionProfileIdent:${ident},IsAdmin:false`,
    };
    return cacheEntry.headers;
  })().catch((error) => {
    if (dailyScheduleHeaderCache === cacheEntry)
      dailyScheduleHeaderCache = null;
    throw error;
  });
  dailyScheduleHeaderCache = cacheEntry;
  return cacheEntry.promise;
}

/* ---------------- Error ---------------- */
class ApiError extends Error {
  constructor(message, { status, body, url, method, headers, hint, detail } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status || 0;
    this.body = body;
    this.url = url;
    this.method = method;
    this.headers = headers || null;
    this.isNetwork = !status;
    // Petunjuk spesifik (bukan tebakan umum) yang ditampilkan errorBlock.
    this.hint = hint || null;
    // Untuk pengembang; tidak tampil di situs produksi.
    this.detail = detail || null;
  }
}

/* Response yang dibuat proxy (target tidak terjangkau) ditandai header ini.
     Harus dibedakan dari HTTP error yang benar-benar datang dari backend. */
const PROXY_ERROR_HEADER = "x-akun-proxy-error";
function isProxyError(headers) {
  try {
    return !!(headers && headers.get && headers.get(PROXY_ERROR_HEADER));
  } catch (e) {
    return false;
  }
}

function extractMessage(payload, status, method, path) {
  if (status === 429)
    return "Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba lagi.";
  if (status === 406) return "Izin akun tidak cukup untuk tindakan ini.";
  if (method === "DELETE" && status === 404)
    return "Data tidak ditemukan. Mungkin sudah dihapus; muat ulang daftar.";
  if (method === "DELETE" && status === 409) {
    if (path.startsWith("/api/v1/category/"))
      return "Kategori masih dipakai transaksi. Hapus atau pindahkan transaksinya dulu.";
    if (path.startsWith("/api/v1/akunkeuangan/"))
      return "Kantong masih berisi kategori atau transaksi. Hapus transaksinya dulu, lalu kategorinya.";
  }
  if (path === CFG.paths.transfer || path === CFG.paths.budget) {
    if ([404, 405].includes(status))
      return "Kantong atau kategori tidak ditemukan. Muat ulang halaman; jika pesan ini tetap muncul, perbarui backend.";
    if (status === 409 && path === CFG.paths.budget)
      return "Kategori ini sudah punya anggaran untuk periode yang sama. Edit anggaran yang ada.";
  }
  if (status === 409)
    return "Perubahan ditolak. Periksa data duplikat, data yang masih digunakan, atau administrator terakhir.";
  if (status === 400 && path === CFG.paths.changeUserPassword)
    return "Periksa password saat ini dan pastikan password baru minimal 12 karakter.";
  const given =
    payload && typeof payload === "object"
      ? [payload.message, payload.detail, payload.response, payload.error]
      : [payload];
  return given.map(readable).find(Boolean) || statusText(status);
}

function validationMessages(payload, status) {
  if (!payload || typeof payload !== "object") return [];
  const source =
    payload.errors ??
    payload.validationErrors ??
    payload.violations ??
    payload.fieldErrors;
  if (!source) {
    const message = payload.message ?? payload.detail ?? payload.error;
    return (status === 400 || status === 422) &&
      /validasi|validation|field error|constraint violation/i.test(
        String(message || ""),
      )
      ? [String(message)]
      : [];
  }
  const messages = Array.isArray(source)
    ? source.map((item) =>
        typeof item === "string"
          ? item
          : [
              item.field ?? item.propertyPath,
              item.defaultMessage ?? item.message,
            ]
              .filter(Boolean)
              .join(": "),
      )
    : Object.entries(source).flatMap(([field, value]) =>
        (Array.isArray(value) ? value : [value]).map(
          (message) => `${field}: ${message}`,
        ),
      );
  return messages.filter(Boolean).map(String);
}

/* ---------------- Core request ---------------- */
/*
 * opts: { query, json, form, body, headers, raw, host, auth, timeout }
 *  - json : object  -> dikirim sebagai application/json
 *  - form : URLSearchParams / FormData -> forwarded apa adanya (wajib untuk login & upload)
 *  - raw  : true    -> hasilParsing response body dilewati (untuk XML/text & JSON string)
 */
async function request(method, path, opts = {}) {
  const host = opts.host || (Store ? Store.getHost() : CFG.defaultHost);
  const requestToken = Store.getToken();
  const checkPermission = () =>
    assertRequestPermission(method, path, {
      host,
      token: requestToken,
      ownPassword: opts.ownPassword,
    });
  checkPermission();
  const url = buildUrl(path + buildQuery(opts.query), host);
  const headers = Object.assign({}, targetHeaders(host), opts.headers || {});
  if (isDailySchedulePath(path)) {
    if (CFG.dailySchedule.session) {
      if (!isProxyMode() || !RUNTIME.dailyScheduleHost ||
          normalizeHost(host) !== normalizeHost(RUNTIME.dailyScheduleHost) ||
          normalizeHost(Store.getHost()) !== normalizeHost(CFG.defaultHost))
        throw new ApiError("Gunakan server akun dan jadwal yang dikonfigurasi pengelola.");
      if (!requestToken) throw new ApiError("Silakan masuk terlebih dahulu.");
      headers.Authorization = "Bearer " + requestToken;
      if (method === "POST" && globalThis.crypto?.randomUUID)
        headers["Idempotency-Key"] = crypto.randomUUID();
    } else Object.assign(headers, await dailyScheduleHeaders());
  }
  let body;

  if (opts.form) {
    body = opts.form;
    // URLSearchParams: set Content-Type eksplisit. Spring @RequestParam butuh
    // application/x-www-form-urlencoded. Browser memang mengatakannya otomatis,
    // tapi tidak semua runtime (polyfill, proxy, test runner) melakukannya.
    if (
      typeof URLSearchParams !== "undefined" &&
      opts.form instanceof URLSearchParams
    ) {
      headers["Content-Type"] =
        "application/x-www-form-urlencoded;charset=UTF-8";
    }
    // FormData (upload): JANGAN set Content-Type - browser yang menambahkan
    // boundary multipart.
  } else if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.body !== undefined) {
    body = opts.body;
  }

  if (opts.auth !== false && !isDailySchedulePath(path)) {
    const token = requestToken;
    if (token) headers["Authorization"] = "Bearer " + token;
  }

  const controller = new AbortController();
  const timeoutMs =
    opts.timeout ||
    (["POST", "PUT", "DELETE"].includes(method)
      ? CFG.writeTimeoutMs
      : CFG.requestTimeoutMs);
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  opts.signal?.addEventListener("abort", abort, { once: true });
  if (opts.signal?.aborted) controller.abort();
  const started = performance.now();
  let response;
  let text;
  try {
    checkPermission();
    response = await fetch(url, {
      method,
      headers,
      body,
      signal: controller.signal,
      credentials: "omit",
      redirect: isDailySchedulePath(path) ? "error" : "follow",
      cache: "no-store",
    });
    text = await response.text();
  } catch (err) {
    clearTimeout(timeout);
    if (err.code === "FRONTEND_PERMISSION_DENIED") throw err;
    if (opts.signal?.aborted) throw err;
    const aborted = err && err.name === "AbortError";
    const offline = globalThis.navigator?.onLine === false;
    const message =
      (offline
        ? "Tidak ada koneksi internet. Sambungkan perangkat Anda, lalu coba lagi."
        : aborted
          ? "Server terlalu lama menjawab. Coba lagi beberapa saat lagi."
          : "Server tidak dapat dihubungi. Periksa koneksi Anda, lalu coba lagi.") +
      // The request may have arrived even though its answer did not.
      (method === "GET" || offline || path === CFG.loginV2Path
        ? ""
        : " Perubahan mungkin sudah tersimpan; periksa datanya sebelum mengulang.");
    const apiError = new ApiError(message, {
      status: 0,
      url,
      method,
      detail: `${normalizeHost(host)} tidak menjawab${aborted ? ` dalam ${Math.round(timeoutMs / 1000)} detik` : ""}.${isProxyMode() ? "" : " Jika service hidup, periksa CORS atau jalankan UI lewat proxy."}`,
    });
    emit({
      method,
      path,
      url,
      target: normalizeHost(host),
      status: 0,
      ms: Math.round(performance.now() - started),
      ok: false,
      error: message,
    });
    throw apiError;
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", abort);
  }
  let data = text;
  let formatError;
  const contentType = response.headers.get("content-type") || "";
  if (!opts.raw && text && contentType.includes("json")) {
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = text;
      formatError =
        "Server mengembalikan data JSON yang tidak valid. Silakan coba kembali.";
    }
  }

  if (path.startsWith("/event/")) {
    data = redactAuditValue(data);
    text = typeof data === "string" ? data : JSON.stringify(data);
  }

  const ms = Math.round(performance.now() - started);
  if (
    !opts.raw &&
    response.ok &&
    (/html/i.test(contentType) ||
      /^\s*<!doctype\s+html|^\s*<html\b/i.test(text))
  )
    formatError =
      "Server mengirim halaman HTML, bukan data. Periksa alamat server, lalu coba lagi.";
  if (!opts.raw && response.ok && formatError) {
    emit({
      method,
      path,
      url,
      target: normalizeHost(host),
      status: response.status,
      ms,
      ok: false,
      error: formatError,
    });
    throw Object.assign(
      new ApiError(formatError, { status: response.status, url, method }),
      { code: "INVALID_API_RESPONSE" },
    );
  }
  emit({
    method,
    path,
    url,
    target: normalizeHost(host),
    status: response.status,
    ms,
    ok: response.ok,
    request: redact(opts.json),
    response: redact(data),
  });

  if (!response.ok) {
    if (
      response.status === 401 &&
      opts.auth !== false &&
      !isDailySchedulePath(path) &&
      requestToken &&
      requestToken === Store.getToken() &&
      host === Store.getHost()
    ) {
      expiredListeners.forEach((fn) => fn());
    }
    const validation = validationMessages(data, response.status);
    const error = new ApiError(
      extractMessage(data, response.status, method, path),
      {
        status: response.status,
        body: data,
        url,
        method,
        headers: response.headers,
      },
    );
    error.validation = validation;
    if (validation.length) validationListeners.forEach((fn) => fn(error));
    throw error;
  }
  return { status: response.status, data, text, headers: response.headers };
}

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        /password|token|salt|pwd|secret|authorization/i.test(key)
          ? "[disamarkan]"
          : redact(entry),
      ]),
    );
  return value;
}

function buildQuery(query) {
  if (!query) return "";
  if (query instanceof URLSearchParams)
    return query.size ? "?" + query.toString() : "";
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v === undefined || v === null || v === "") return;
    params.append(k, String(v));
  });
  const s = params.toString();
  return s ? "?" + s : "";
}

/* ---------------- Endpoint wrappers ---------------- */
const get = (path, opts) => request("GET", path, opts);
const post = (path, opts) => request("POST", path, opts);
const put = (path, opts) => request("PUT", path, opts);
const del = (path, opts) => request("DELETE", path, opts);

/** DELETE for one record; the server answers `true` once it is archived. */
async function archive(path, id, opts) {
  if (!Number.isSafeInteger(Number(id)) || Number(id) < 1)
    throw new Error("ID data tidak valid.");
  const result = await del(path(id), { timeout: CFG.writeTimeoutMs, ...opts });
  if (result.data !== true)
    throw new Error("Penghapusan belum terkonfirmasi. Muat ulang daftar.");
}

/* Nilai numerik bisa datang sebagai string dari driver/PO. */
function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

/* Backend sering mengembalikan null untuk createdDate. Urutan fallback:
 * createdDate -> revisionEffectiveFrom -> lastUpdateTime -> updatedDate. */
function effectiveDate(o) {
  if (!o) return null;
  return (
    o.createdDate ||
    o.revisionEffectiveFrom ||
    o.lastUpdateTime ||
    o.updatedDate ||
    null
  );
}

/* Server membalas body KOSONG (bukan null / bukan {}) saat GET by-id tidak
 * menemukan record. Perlakukan sebagai tidak ditemukan agar tidakmuncul
 * sebagai "akun kosong" yang membingungkan. */
async function fetchOrNull(fetcher) {
  const res = await fetcher();
  const d = res.data;
  if (d === "" || d === null || d === undefined) return null;
  if (typeof d === "object" && !Array.isArray(d) && Object.keys(d).length === 0)
    return null;
  return d;
}

function dtoOf(data) {
  if (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.hasOwn(data, "data")
  )
    return data.data;
  return data;
}

/* Baris paling segar dari server. WAJIB dipakai sebelum update: `identRevision`
 * dari list bisa basi, dan `GET /{id}` untuk id yang tidak ada membalas HTTP 200
 * dengan body KOSONG (bukan 404) - jadi body kosong berarti "tidak ada".
 *
 * Dideklarasikan di modul scope, bukan sebagai method di literal API: method
 * di dalam object literal tidak saling terlihat, jadi deleteUser() tidak bisa
 * memanggil freshUser() sebagai identifier biasa. */
async function freshRecord(path, label, opts) {
  const res = await get(path, opts);
  const row = res && res.data;
  if (row && typeof row === "object" && Object.keys(row).length) return row;
  throw new ApiError(`Server tidak mengembalikan data ${label}.`, {
    status: res && res.status,
    body: row,
  });
}

/*
 * Daily Schedule belum tentu memakai satu bentuk respons, jadi semua hasil
 * list dinormalkan ke array of object biasa di sini:
 *
 *   [ ... ]                    -> dipakai langsung
 *   { data: [...] }            -> dipakai (wrapper yang dipakai endpoint lain)
 *   { rows|records|content }   -> dipakai
 *   "Name=..\tName=..\n2277\t.."-> format kolom text/plain (lihat uraikan di atas)
 *   [{ "<descriptor>": "<nilai>" }] -> bentuk kolom dalam JSON
 *   null / "" / {}             -> []
 *   object tunggal             -> [object]
 */
function rowsOf(data) {
  if (data === null || data === undefined || data === "") return [];
  if (Array.isArray(data)) {
    return data
      .filter((d) => d !== null && d !== undefined)
      .map(denormalizeRow);
  }
  if (typeof data === "string") return parseColumnarText(data);
  if (typeof data === "object") {
    // Wrapper yang umum dipakai: ambil array pertama yang ditemukan.
    const keys = ["data", "rows", "records", "content", "items", "result"];
    for (const k of keys) {
      if (Array.isArray(data[k]))
        return data[k].filter((d) => d !== null && d !== undefined);
    }
    // Wrapper bersarang satu level, mis. { data: { data: [...] } }.
    for (const k of keys) {
      if (data[k] && typeof data[k] === "object" && !Array.isArray(data[k])) {
        const nested = rowsOf(data[k]);
        if (nested.length) return nested;
      }
    }
    // `{}`, `{ data: null }` and `{ data: {} }` are empty lists, not a row.
    const empty = (value) =>
      value == null ||
      value === "" ||
      (typeof value === "object" && !Object.keys(value).length);
    if (Object.entries(data).every(([k, v]) => keys.includes(k) && empty(v)))
      return [];
    return [data];
  }
  return [];
}

/*
 * Bentuk respons daily schedule yang sudah diverifikasi terhadap service
 * sungguhan (192.168.100.210:9091):
 *
 *   - Content-Type HANYA text/plain. Permintaan dengan Accept: application/json
 *     dijawab HTTP 406 Not Acceptable, jadi jangan pernah menambah Accept JSON.
 *   - Baris pertama adalah DESKRIPSI KOLOM, lalu baris-baris berikutnya adalah
 *     data. Pemisah kolomnya TAB, bukan koma - dan nilai boleh mengandung koma.
 *
 *     Name=id;Type=4;Visibility=3   Name=scheduled_time;Type=2;...  (satu baris, dipisah tab)
 *     2277   2025-03-27T17:00Z   2025-03-28 00:00   ...            (satu baris per event)
 *
 *   - Type: 1 = varchar, 2 = timestamp, 4 = integer, 6 = string.
 *   - Jumlah kolom per baris TIDAK selalu sama; baris yang terpotong hanya
 *     mengisi sebagian kolom. Pemasangan karena itu dilakukan berdasarkan
 *     posisi, sisa kolom diisi string kosong - bukan berdasarkan nama.
 *   - `_batch` itu WAJIB ada; tanpa itu server membalas HTTP 400.
 */

/* "Name=id;Type=4;Visibility=3\tName=status;Type=6;..." -> [{name,type}] */
function parseColumnDescriptor(desc) {
  const cols = [];
  const re = /Name=([^;\t]+);Type=(-?\d+)/g;
  let m;
  while ((m = re.exec(String(desc))) !== null) {
    cols.push({ name: m[1].trim(), type: Number(m[2]) });
  }
  return cols;
}

const DESCRIPTOR_HEAD = /^Name=[^;\t]+;Type=-?\d+/;
const isColumnar = (row) =>
  !!row &&
  typeof row === "object" &&
  !Array.isArray(row) &&
  Object.keys(row).length === 1 &&
  DESCRIPTOR_HEAD.test(Object.keys(row)[0]);

/* Pasangkan daftar kolom dengan satu baris nilai berdasarkan posisi.
 * Kolom yang tidak punya nilai diisi '' supaya setiap baris punya bentuk
 * yang sama dan halaman tidak perlu memeriksa undefined per kolom. */
function zipColumns(cols, line) {
  const values = String(line == null ? "" : line).split("\t");
  const row = {};
  cols.forEach((c, i) => {
    let v = values[i];
    if (v === undefined) v = "";
    // Type 4 = integer; dikonversi supaya bisa dibandingkan dengan id
    // business service (yang juga integer) dan bisa diurutkan.
    if (c.type === 4 && v !== "") {
      const n = Number(v);
      row[c.name] = Number.isFinite(n) ? n : v;
    } else {
      row[c.name] = v;
    }
  });
  return row;
}

/* text/plain -> array of object, memakai format kolom di atas. */
function parseColumnarText(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .filter((l) => l.length);
  if (!lines.length) return [];
  if (!DESCRIPTOR_HEAD.test(lines[0])) return parseCsvFallback(lines);
  const cols = parseColumnDescriptor(lines[0]);
  return lines.slice(1).map((l) => zipColumns(cols, l));
}

/* Bentuk single-key object yang dipakai kalau service membalas JSON
 * (mis. lewat proxy yang mengubah content type): {"<descriptor>": "<nilai>"} */
function denormalizeRow(row) {
  if (!isColumnar(row)) return row;
  const key = Object.keys(row)[0];
  return zipColumns(parseColumnDescriptor(key), row[key]);
}

/* Cadangan: CSV dengan pemisah koma, untuk deployment yang memformat lain. */
function parseCsvFallback(lines) {
  if (lines.length < 2) return [];
  const split = (line) => {
    const out = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"') {
          if (line[i + 1] === '"') {
            cur += '"';
            i++;
          } else quoted = false;
        } else cur += c;
      } else if (c === '"') {
        quoted = true;
      } else if (c === ",") {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const header = split(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    const row = {};
    header.forEach((h, i) => {
      row[h] = cells[i] === undefined ? "" : cells[i];
    });
    return row;
  });
}

/* Nilai <input type="date"> adalah "YYYY-MM-DD", sedangkan endpoint ini
 * mengharapkan "YYYYMMDD" (mis. 20250331, sesuai contoh URL). */
function toScheduleDay(value) {
  if (!value) return "";
  const s = String(value).trim();
  const digits = s.replace(/\D/g, "");
  return digits.length === 8 ? digits : s;
}

const API = {
  RUNTIME,
  CFG,
  ApiError,
  normalizeHost,
  buildUrl,
  isProxyMode,
  onLog,
  onValidation,
  onSessionExpired(fn) {
    expiredListeners.add(fn);
    return () => expiredListeners.delete(fn);
  },
  isProxyError,
  num,
  effectiveDate,
  rowsOf,
  toScheduleDay,
  parseColumnDescriptor,
  zipColumns,
  denormalizeRow,
  parseColumnarText,

  request,
  get,
  post,
  put,
  delete: del,

  /* --- Auth --- */
  async login(host, identity, password) {
    // SecurityController memakai @RequestParam -> WAJIB form-urlencoded, bukan JSON.
    const form = new URLSearchParams();
    form.append("email", identity);
    form.append("password", password);
    const path = CFG.loginV2Path;
    let res;
    try {
      res = await request("POST", path, { form, host, auth: false });
    } catch (error) {
      const credentialFailure =
        error.status === 401 ||
        ([400, 403].includes(error.status) &&
          /invalid.*(?:user|password|credential)|bad credentials|password.*(?:wrong|incorrect|salah)/i.test(
            error.message,
          ));
      if (credentialFailure) {
        error.code = "INVALID_CREDENTIALS";
        error.message =
          "Email / username atau password salah. Periksa kembali lalu coba lagi.";
      }
      throw error;
    }
    const token = res.data && res.data.token;
    if (!token)
      throw new ApiError("Login sukses tetapi tidak mengembalikan token.", {
        status: res.status,
        body: res.data,
      });
    return { token, authorization: res.headers.get("authorization") };
  },

  /** Ends this user's sessions on the server. Best effort: older servers lack it. */
  logout: () =>
    request("POST", CFG.paths.logout, { timeout: 8000 }).catch(() => {}),

  async ping(host) {
    const result = await API.health(host);
    return { ...result, reachable: true, note: "API dan database siap." };
  },

  async health(host) {
    const started = performance.now();
    const { status, data } = await request("GET", CFG.paths.readiness, {
      host,
      auth: false,
      timeout: 10000,
    });
    if (data?.status !== "UP")
      throw new ApiError(
        "Server belum siap atau respons kesehatan tidak sesuai.",
        { status },
      );
    return {
      status,
      data,
      down: false,
      ms: Math.round(performance.now() - started),
    };
  },

  /** GET /api/v1/akunkeuangan/test -> mengembalikan principal name (XML/text). */
  whoami(opts) {
    return request(
      "GET",
      CFG.paths.akunTest,
      Object.assign({ raw: true }, opts),
    );
  },

  /* --- Akun ---
   * listAkun dibungkus karena endpoint ini punya gejala backend yang sudah
   * terverifikasi: HTTP 500 untuk user dengan akun banyak, sementara
   * endpoint lain normal dan GET /akunkeuangan/{id} tetap bisa dipakai.
   * Tanpa petunjuk, 500 itu terlihat seperti UI rusak.
   *
   * Signature: createAkun(values) / updateAkun(record, values)
   *
   * Body request tidak dibentuk di halaman mana pun - hanya di AkunPayload,
   * supaya aturan lifecycleEntity.identEntity + activationType tidak bisa
   * hilang. `record` untuk update harus baris dari server (freshAkun),
   * bukan objek dari cache list.
   *
   * Semua operasi tulis memakai CFG.writeTimeoutMs: create akun 63 detik dan
   * update 84 detik di server. Timeout baca 30 detik akan memutus koneksi
   * padahal server tetap menyimpan datanya -> user menekan tombol dua kali
   * dan data jadi ganda. */
  async listAkun(opts) {
    try {
      const res = await get(CFG.paths.akunList, opts);
      return rowsOf(res.data).map(normalizeAccountDto).filter(Boolean);
    } catch (err) {
      if (err && err.status === 500 && !err.detail)
        err.detail = CFG.notes.akunList500;
      throw err;
    }
  },
  getAkun: (id, opts) =>
    fetchOrNull(() => get(CFG.paths.akunById(id), opts)).then((data) =>
      normalizeAccountDto(dtoOf(data)),
    ),

  /**
   * Ambil baris paling segar dari server. WAJIB dipakai sebelum update:
   * `identRevision` di list bisa sudah basi, dan `GET /{id}` untuk id yang
   * tidak ada membalas 200 dengan body kosong (bukan 404).
   */
  freshAkun: (id, opts) =>
    freshRecord(CFG.paths.akunById(id), `akun #${id}`, opts).then((data) =>
      normalizeAccountDto(dtoOf(data)),
    ),

  deleteAkun: (id, opts) => archive(CFG.paths.akunById, id, opts),

  createAkun: (values, opts) =>
    post(
      CFG.paths.akunList,
      Object.assign(
        {
          json: Payload.akunCreate(values),
          timeout: CFG.writeTimeoutMs,
        },
        opts,
      ),
    ),

  updateAkun: (record, values, opts) =>
    put(
      CFG.paths.akunList,
      Object.assign(
        {
          json: Payload.akunUpdate(record, values),
          timeout: CFG.writeTimeoutMs,
        },
        opts,
      ),
    ),

  /* --- Kategori --- */
  listKategori: (idAkun, opts) =>
    get(
      CFG.paths.categoryList,
      Object.assign({ query: { idAkun } }, opts),
    ).then((r) => rowsOf(r.data).map(normalizeCategoryDto).filter(Boolean)),
  getKategori: (idAkun, idC, opts) =>
    fetchOrNull(() =>
      get(
        CFG.paths.categoryDetail,
        Object.assign({ query: { idAkun, idC } }, opts),
      ),
    ).then((data) => normalizeCategoryDto(dtoOf(data))),
  createKategori: (payload, opts) =>
    post(CFG.paths.categoryBase, Object.assign({ json: payload }, opts)),
  updateKategori: (payload, opts) =>
    put(CFG.paths.categoryBase, Object.assign({ json: payload }, opts)),

  deleteKategori: (id, opts) => archive(CFG.paths.categoryById, id, opts),

  /* --- Transaksi --- */
  listTransaksi: (idAkun, opts) =>
    get(
      CFG.paths.transaksiList,
      Object.assign({ query: { idAkun } }, opts),
    ).then((r) => rowsOf(r.data).map(normalizeTransactionDto).filter(Boolean)),
  /**
   * Satu halaman transaksi beserta total semua baris yang cocok. Server yang
   * belum mengenal pagination mengirim semua data, lalu disaring di sini.
   */
  async pageTransaksi(idAkun, query = {}, opts) {
    const res = await get(CFG.paths.transaksiList, {
      ...opts,
      query: { page: 1, limit: 50, ...query, idAkun },
    });
    const rows = rowsOf(res.data).map(normalizeTransactionDto).filter(Boolean);
    const { pagination, summary } = res.data || {};
    if (!pagination) return pageLocally(rows, query);
    return {
      rows,
      total: num(pagination.total),
      pages: num(pagination.total_pages),
      income: num(summary?.income),
      expense: num(summary?.expense),
    };
  },
  laporanTransaksi: (idAkun, range, opts) =>
    get(CFG.paths.transaksiReport, {
      ...opts,
      query: { ...range, idAkun },
    }).then((r) => r.data?.data),
  ringkasanTransaksi: (idAkun, date, opts) =>
    get(CFG.paths.transaksiOverview, {
      ...opts,
      query: { idAkun, date_to: date },
    }).then((r) => r.data?.data),
  getTransaksi: (idAkun, idTk, opts) =>
    get(
      CFG.paths.transaksiDetail,
      Object.assign({ query: { idAkun, idTk } }, opts),
    ).then((r) => normalizeTransactionDto(dtoOf(r.data))),
  createTransaksi: (payload, opts) =>
    post(CFG.paths.transaksiBase, Object.assign({ json: payload }, opts)),
  updateTransaksi: (payload, opts) =>
    put(CFG.paths.transaksiBase, Object.assign({ json: payload }, opts)),

  deleteTransaksi: (id, opts) => archive(CFG.paths.transaksiById, id, opts),

  createTransfer: (payload, opts) =>
    post(CFG.paths.transfer, {
      json: payload,
      timeout: CFG.writeTimeoutMs,
      ...opts,
    }),
  /** Budgets with their use in the period around `date`; [] on older servers. */
  listBudgets: async (idAkun, date, opts) => {
    try {
      const res = await get(CFG.paths.budget, {
        ...opts,
        query: { idAkun, date },
      });
      return rowsOf(res.data).filter((row) =>
        ["week", "month"].includes(row.period),
      );
    } catch (error) {
      if ([404, 405].includes(error.status)) return [];
      throw error;
    }
  },
  saveBudget: (payload, opts) =>
    (payload.id ? put : post)(CFG.paths.budget, { json: payload, ...opts }),
  deleteBudget: (id, opts) => archive(CFG.paths.budgetById, id, opts),

  /* Rust returns the pending transaction count. */
  replaySettlement: (opts) =>
    get(CFG.paths.integrationReplay, Object.assign({ auth: true }, opts)),

  /* --- User (v2) --- */
  listUsers: (opts) =>
    get(CFG.paths.userList, opts).then((r) =>
      rowsOf(r.data).map(normalizeUser).filter(Boolean),
    ),
  getUser: (id, opts) =>
    fetchOrNull(() => get(CFG.paths.userById(id), opts)).then(normalizeUser),

  /* Baris paling segar dari server; wajib dipakai sebelum update.
   * Sama seperti akun, `GET /{id}` untuk id yang tidak ada membalas 200
   * dengan body kosong (bukan 404), jadi body kosong dianggap "tidak ada". */
  freshUser: (id, opts) =>
    freshRecord(CFG.paths.userById(id), `user #${id}`, opts).then(
      normalizeUser,
    ),

  getUserRoles: (pattern, opts) =>
    get(
      CFG.paths.userRoles(
        pattern.includes("*") || pattern.includes("?")
          ? pattern
          : `*${pattern}*`,
      ),
      opts,
    ).then((r) => rowsOf(r.data)),
  getAllUserRoles: (opts) =>
    get(CFG.paths.allUserRoles, opts).then((r) => rowsOf(r.data)),
  getAuthLevels: (opts) =>
    get(CFG.paths.authLevels, opts).then((r) => rowsOf(r.data)),
  getAccessLevels: (opts) =>
    get(CFG.paths.accessLevels, opts).then((r) => rowsOf(r.data)),
  getPermissionFunctions: (opts) =>
    get(CFG.paths.permissionFunctions, opts).then((r) => rowsOf(r.data)),
  createPermissionProfile: (username, roles, opts) =>
    post(CFG.paths.createPermissionProfile, {
      ...opts,
      form: permissionProfileForm(username, roles),
      timeout: CFG.writeTimeoutMs,
    }).then((r) => r.data),
  getAuthorizedPermissionProfiles: (opts) =>
    get(CFG.paths.authorizedPermissionProfiles, opts).then((r) =>
      rowsOf(r.data),
    ),
  updatePermissionProfile: (profile, opts) =>
    put(CFG.paths.updatePermissionProfile, {
      ...opts,
      form: permissionProfileUpdateForm(profile),
      timeout: CFG.writeTimeoutMs,
    }).then((r) => r.data),
  createUserRole: (values, entries, opts) =>
    post(CFG.paths.createUserRole, {
      ...opts,
      form: userRoleForm(values, entries),
      timeout: CFG.writeTimeoutMs,
    }).then((r) => r.data),
  updateUserRole: (values, entries, opts) => {
    if (!roleId(values)) throw new Error("ID role wajib diisi untuk edit.");
    return put(CFG.paths.updateUserRole, {
      ...opts,
      form: userRoleForm(values, entries),
      timeout: CFG.writeTimeoutMs,
    }).then((r) => r.data);
  },
  verifyUserPassword: async (identity, password) => {
    await API.login(Store.getHost(), identity, password, false);
    return true;
  },
  /** The signed-in user's own password. Needs no user administration rights. */
  async changeOwnPassword(currentPassword, password) {
    const { headers } = await API.whoami();
    const id = Number(headers.get("x-user-id"));
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error(
        "Server belum mendukung ganti password sendiri. Hubungi administrator.",
      );
    await API.changeUserPassword(id, password, {
      currentPassword,
      ownPassword: true,
    });
  },
  changeUserPassword: (id, password, { currentPassword, ...opts } = {}) =>
    post(CFG.paths.changeUserPassword, {
      ...opts,
      json: { identUser: Number(id), newPassword: password, currentPassword },
      timeout: CFG.writeTimeoutMs,
    }),

  createUser: (values, opts) =>
    post(
      CFG.paths.userList,
      Object.assign(
        {
          json: Payload.userCreate(values),
          timeout: CFG.writeTimeoutMs,
        },
        opts,
      ),
    ),

  /* Backend terbaru mempertahankan password saat field tidak dikirim.
   * Form Users mengonfirmasi perubahan identitas dan hak akses. */
  updateUser: (record, values, opts) =>
    put(
      CFG.paths.userList,
      Object.assign(
        {
          json: Payload.userUpdate(record, values),
          timeout: CFG.writeTimeoutMs,
        },
        opts,
      ),
    ),

  async deleteUser(id, opts) {
    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1)
      throw new Error("ID pengguna tidak valid.");
    const path = CFG.paths.userById(id);
    const current = normalizeUser(await freshRecord(path, "pengguna", opts));
    if (Number(current?.id) !== Number(id))
      throw new Error("ID pengguna dari server tidak sesuai.");
    const result = await del(path, opts);
    if (result.data !== true)
      throw new Error(
        "Penghapusan belum terkonfirmasi. Muat ulang daftar pengguna.",
      );
    return result;
  },

  /* --- Audit --- */
  auditEventTypes: (opts) => get(CFG.paths.auditEventTypes, opts),
  auditEventEntryNames: (opts) => get(CFG.paths.auditEventEntryNames, opts),
  auditEvents: (filter, metadata, opts) =>
    get(CFG.paths.auditEvents, {
      ...opts,
      query: auditEventsQuery(filter, metadata),
    }),
  eventEntries: (eventId, opts) =>
    get(CFG.paths.auditEventEntries, {
      ...opts,
      query: { eventId, limit: 1000, ...opts?.query },
    }),

  /* --- File --- */
  uploadFile(file, { participant, role, folder } = {}, opts) {
    const form = new FormData();
    form.append("file", file);
    return request(
      "POST",
      CFG.paths.fileUpload(folder),
      Object.assign(
        {
          form,
          headers: {
            filter: `PARTICIPANT:${participant || "DEFAULT_PARTICIPANT"}`,
            roles: role || CFG.uploadDefaultRole,
          },
        },
        opts,
      ),
    );
  },

  /* ==================================================================
   * Daily Schedule  (service terpisah di port 9091)
   *
   * Semua request di sini meneruskan opts.host = host daily schedule, bukan
   * host akun. Di mode proxy itu berarti request diteruskan ke port 9091
   * lewat header x-akun-target; di mode direct browser contacting 9091
   * secara langsung (butuh CORS).
   * ================================================================== */
  dsHost(opts) {
    return (
      (opts && opts.host) ||
      (Store ? Store.getDailyScheduleHost() : CFG.dailySchedule.defaultHost)
    );
  },

  /**
   * Gate halaman Daily Schedule: GET /dailyschedule/ping.
   *
   * Hanya 2xx yang berarti "ready". Status lain (401/403/404/500) dan
   * kegagalan jaringan/timeout semuanya berarti TIDAK ready - pemanggil
   * menampilkan "Service not ready" - tapi `error` tetap dikembalikan
   * lengkap dengan statusnya supaya halaman bisa menampilkan penyebabnya,
   * bukan cuma "gagal".
   *
   * Timeout-nya pendek (CFG.dailySchedule.pingTimeoutMs) supaya halaman
   * tidak menggantung lama kalau service-nya memang mati.
   */
  async pingDailySchedule(opts = {}) {
    const started = performance.now();
    const host = this.dsHost(opts);
    const res = await get(
      CFG.paths.dailySchedulePing,
      Object.assign(
        {
          host,
          auth: false, // token scheduler ditangani terpisah oleh request()
          timeout: CFG.dailySchedule.pingTimeoutMs,
        },
        opts,
      ),
    );
    return {
      ok: true,
      status: res.status,
      ms: Math.round(performance.now() - started),
      host,
      note: "Service merespons.",
    };
  },

  /**
   * GET /dailyschedule/business-services
   * Mengembalikan daftar business service untuk mengisi form filter.
   * Bentuk respons dinormalkan di api.rowsOf() supaya bisa berupa array
   * polos maupun object pembungkus.
   */
  listBusinessServices(opts) {
    return get(
      CFG.paths.dailyScheduleBusinessServices,
      Object.assign(
        {
          host: this.dsHost(opts),
          auth: false,
        },
        opts,
      ),
    ).then((r) => rowsOf(r.data));
  },

  /** Daftar DailyScheduleEventAction untuk detail/form event. */
  listDailyScheduleEventActions(opts) {
    return get(
      CFG.paths.dailyScheduleEventActions,
      Object.assign(
        {
          host: this.dsHost(opts),
          auth: false,
        },
        opts,
      ),
    ).then((r) => rowsOf(r.data));
  },

  /** Ambil objek ScheduledEventMsg lengkap; table scheduled hanya memberi kolom teks. */
  getDailyScheduleEvent(id, opts) {
    return get(
      CFG.paths.dailyScheduleEventById(id),
      Object.assign(
        {
          host: this.dsHost(opts),
          auth: false,
        },
        opts,
      ),
    ).then((r) => {
      const data = r.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new ApiError(`Detail scheduled event #${id} tidak valid.`, {
          status: r.status,
          body: data,
        });
      }
      return data;
    });
  },

  /** Trigger biasa, force run, dan repeat memakai objek event sebagai JSON. */
  triggerDailyScheduleEvent(event, operation, opts) {
    const endpoint =
      operation === "FORCED_TRIGGER"
        ? CFG.paths.dailyScheduleForcedRun
        : operation === "REPEAT"
          ? CFG.paths.dailyScheduleRepeat
          : CFG.paths.dailyScheduleTriggerEvent;
    return post(
      endpoint,
      Object.assign(
        {
          host: this.dsHost(opts),
          auth: false,
          json: event,
          timeout: CFG.dailySchedule.actionTimeoutMs,
        },
        opts,
      ),
    );
  },

  /**
   * GET /dailyschedule/event/scheduled
   *
   * Param filter mengikuti konvensi <qualifier><columnName> milik service ini
   * (lihat CFG.dailySchedule):
   *   _scheduleday = yyyyMMdd, TANPA tanda hubung - tanggal dari <input type="date">
   *                    selalu diubah ke bentuk itu sebelum dikirim.
   *   Istatus      = daftar status dipisah koma (I = SQL IN).
   *   _business_service = satu id business service, default 1 (Core CSD service).
   *
   * `_batch` dan `_maxItems` ikut diteruskan apa adanya.
   */
  listScheduledEvents(
    { scheduleDay, statuses, businessService, batch, maxItems } = {},
    opts,
  ) {
    const query = {
      _batch: batch === undefined ? CFG.dailySchedule.batch : batch,
      _maxItems: maxItems === undefined ? CFG.dailySchedule.maxItems : maxItems,
      _scheduleday: toScheduleDay(scheduleDay),
      Istatus: Array.isArray(statuses) ? statuses.join(",") : statuses,
      [CFG.dailySchedule.businessServiceParam]:
        businessService === undefined ||
        businessService === null ||
        businessService === ""
          ? CFG.dailySchedule.businessServiceId
          : businessService,
    };
    return get(
      CFG.paths.dailyScheduleEventScheduled,
      Object.assign(
        {
          host: this.dsHost(opts),
          query,
          auth: false,
        },
        opts,
      ),
    ).then((r) => rowsOf(r.data));
  },
};

export { API };
