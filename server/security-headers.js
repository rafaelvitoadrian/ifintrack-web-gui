/* Browser protection shared by the Cloudflare gateway and the local server. */
"use strict";

/** Headers for one response. `api` is for data that must never run as a page;
 *  `nonce` allows only our own inline scripts on the HTML page. */
function securityHeaders({ api = false, nonce = "" } = {}) {
  const policy = api
    ? "default-src 'none'; frame-ancestors 'none'; sandbox"
    : nonce &&
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join("; ");
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000",
    // Only the chat's dictation button needs a device feature.
    "Permissions-Policy":
      "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
    ...(policy ? { "Content-Security-Policy": policy } : {}),
  };
}

/** Adds the page nonce to every script tag we ship. */
const nonceScripts = (html, nonce) =>
  html.replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`);

module.exports = { securityHeaders, nonceScripts };
