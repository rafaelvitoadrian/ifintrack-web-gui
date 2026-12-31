import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import App from "./App.jsx";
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

// The only DOM lookup is React's bootstrap mount.
createRoot(document.getElementById("root")).render(<App />);
