import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { IconContext } from "@phosphor-icons/react";
import { DemoFixtureClient } from "../adapters/api/demo";
import { DEFAULT_API_BASE_URL, HttpCopilotClient } from "../adapters/api/http";
import { ChromeBridgeAdapter } from "../adapters/mail/chromeBridge";
import { CopilotPanel } from "../components/copilot/CopilotPanel";
import { readLocalStorage, writeLocalStorage } from "../lib/utils";
import "../styles/tokens.css";
import "../styles/studio.css";

function writeSetting(key: string, value: string): void {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    void Promise.resolve(chrome.storage.local.set({ [key]: value })).catch(() => {});
    return;
  }
  writeLocalStorage(key, value);
}

function SidePanelApp() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [apiMode, setApiMode] = useState<"http" | "demo">("http");
  const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_API_BASE_URL);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate persisted settings first before writing back, avoiding overwriting saved "dark" theme.
  useEffect(() => {
    let mounted = true;
    const keys = ["hhd_theme", "hhd_api_mode", "hhd_api_url"];
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get(keys, (res) => {
        if (!mounted) return;
        if (res?.hhd_theme === "dark" || res?.hhd_theme === "light") {
          setTheme(res.hhd_theme);
        }
        if (res?.hhd_api_mode === "demo" || res?.hhd_api_mode === "http") {
          setApiMode(res.hhd_api_mode);
        }
        if (typeof res?.hhd_api_url === "string" && res.hhd_api_url.trim()) {
          setApiBaseUrl(res.hhd_api_url);
        }
        setHydrated(true);
      });
      return () => {
        mounted = false;
      };
    }

    setTheme(readLocalStorage("hhd_theme", "light") === "dark" ? "dark" : "light");
    setApiMode(readLocalStorage("hhd_api_mode", "http") === "demo" ? "demo" : "http");
    setApiBaseUrl(readLocalStorage("hhd_api_url", DEFAULT_API_BASE_URL));
    setHydrated(true);
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (hydrated) {
      writeSetting("hhd_theme", theme);
    }
  }, [hydrated, theme]);

  const mailAdapter = useMemo(() => new ChromeBridgeAdapter(), []);
  const apiClient = useMemo(
    () => (apiMode === "demo" ? new DemoFixtureClient(150) : new HttpCopilotClient(apiBaseUrl)),
    [apiMode, apiBaseUrl],
  );

  return (
    <IconContext.Provider value={{ weight: "duotone", size: 20 }}>
      <div className="h-screen w-screen overflow-hidden">
        <CopilotPanel
          mailAdapter={mailAdapter}
          apiClient={apiClient}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          apiBaseUrl={apiBaseUrl}
          onChangeApiBaseUrl={(url) => {
            if (url) {
              setApiBaseUrl(url);
              writeSetting("hhd_api_url", url);
              setApiMode("http");
              writeSetting("hhd_api_mode", "http");
            }
          }}
          onSwitchToDemo={() => {
            setApiMode("demo");
            writeSetting("hhd_api_mode", "demo");
          }}
          onSwitchToLive={() => {
            setApiMode("http");
            writeSetting("hhd_api_mode", "http");
          }}
        />
      </div>
    </IconContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SidePanelApp />
  </StrictMode>,
);
