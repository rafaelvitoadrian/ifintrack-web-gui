'use strict';

// Keep every server-side backend client consistent, including current .app
// tunnels and older .dev/.io domains. Match DNS boundaries, not lookalikes.
function ngrokHeaders(target) {
  const hostname = new URL(target).hostname;
  return /(?:^|\.)ngrok(?:-free)?\.(?:app|dev)$|(?:^|\.)ngrok\.io$/i.test(hostname)
    ? { 'ngrok-skip-browser-warning': '1' }
    : {};
}

module.exports = { ngrokHeaders };
