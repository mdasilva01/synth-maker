// The sound check-up's own page (checkup.html): just the check-up, with
// none of the synth's page under it.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./checkup.css";
import { CheckupPage } from "./components/CheckupPage.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <CheckupPage />
  </StrictMode>
);
