import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Terminal } from "@/components/pred/terminal";
import "./styles.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root was not found");
}

createRoot(root).render(
  <StrictMode>
    <Terminal />
  </StrictMode>,
);
