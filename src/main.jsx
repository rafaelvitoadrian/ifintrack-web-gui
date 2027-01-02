import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import App from "./App.jsx";
import { ErrorBoundary } from "./components/ErrorBoundary.jsx";
import { getSnapshot } from "./store/session.js";
import { reloadForUpdate } from "./utils/errors.js";
import "./styles/terminal.css";
import "./styles/fintrack.css";
import "./styles/operations.css";
import "./styles/agent.css";
import "./styles/usability.css";
import "./styles/login.css";
import "./styles/workspace.css";
import "./styles/controls.css";
import "./styles/layout.css";
import "./styles/reports.css";

// Each deploy renames the page files, so an open tab asks for ones that are gone.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForUpdate()) event.preventDefault();
});

// The only DOM lookup is React's bootstrap mount.
createRoot(document.getElementById("root")).render(
  <ErrorBoundary
    className="terminal error-page"
    theme={getSnapshot().theme}
    title="iFintrack gagal ditampilkan"
  >
    <App />
  </ErrorBoundary>,
);
