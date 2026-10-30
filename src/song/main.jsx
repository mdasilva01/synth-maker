import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
// Shared tokens and components (buttons, scope, wave previews) from the synth.
import "../App.css";
import SongApp from "./SongApp.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <SongApp />
  </StrictMode>
);
