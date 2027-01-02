/** Names of a status, not explanations: "Bad Request", "Internal Server Error". */
const statusName =
  /^(?:bad request|unauthorized|forbidden|not found|method not allowed|conflict|internal(?: server error)?|bad gateway|service unavailable|gateway time-?out|unknown|no message available)\.?$/i;
const technical =
  /^[[{]|<[a-z!/]|\bat [\w.$]+\(|[\w.]+(?:Exception|Error)\b|sqlstate/i;

/** `text` when a user can act on it, otherwise "". */
export function readable(text) {
  const value = typeof text === "string" ? text.trim() : "";
  if (!value || statusName.test(value) || technical.test(value)) return "";
  return value.length > 300 ? value.slice(0, 300) + "…" : value;
}

/** What to tell the user when the server sent no explanation of its own. */
export function statusText(status) {
  if (status === 401) return "Sesi Anda berakhir. Silakan masuk kembali.";
  if (status === 403) return "Anda tidak punya izin untuk tindakan ini.";
  if (status === 404 || status === 405)
    return "Data atau layanan ini tidak ditemukan di server.";
  if (status === 413) return "Ukuran data terlalu besar untuk server.";
  if (status >= 500)
    return "Server sedang bermasalah. Coba lagi beberapa saat lagi.";
  return "Permintaan ditolak server. Periksa isian Anda lalu coba lagi.";
}

/**
 * The message of an error for the screen. Mistakes of the program itself
 * ("Cannot read properties of…") say nothing to a user.
 */
export function errorText(error) {
  if (typeof error === "string") return error;
  const program = [TypeError, RangeError, ReferenceError, SyntaxError].some(
    (type) => error instanceof type,
  );
  return (
    (!program && error?.message) ||
    "Data dari server tidak lengkap atau tidak dikenali. Coba lagi beberapa saat lagi."
  );
}

/** A page file that is gone because a newer version of the site was deployed. */
export const isStaleFile = (error) =>
  /dynamically imported module|module script|preload CSS/i.test(
    error?.message || "",
  );

const reloadKey = "fintrack.reloadedAt";
/** Reload once to get the newer version; false when that was just tried. */
export function reloadForUpdate() {
  try {
    if (!navigator.onLine) return false;
    if (Date.now() - Number(sessionStorage.getItem(reloadKey)) < 60000)
      return false;
    sessionStorage.setItem(reloadKey, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
