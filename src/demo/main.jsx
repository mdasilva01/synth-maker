import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import "../App.css";
import "./math-demo.css";
import MathDemo from "./MathDemo.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <MathDemo />
  </StrictMode>
);
