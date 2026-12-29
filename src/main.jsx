import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles/terminal.css";
import "./styles/fintrack.css";
import "./styles/operations.css";
import "./styles/agent.css";
import "./styles/usability.css";

// The only DOM lookup is React's bootstrap mount.
createRoot(document.getElementById("root")).render(<App />);
