import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "../components/console/AppShell";
import "../styles/tokens.css";
import "../styles/studio.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
