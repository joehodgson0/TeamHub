import { createRoot } from "react-dom/client";
import App from "./App";
import { installApiOrigin } from "./lib/api-origin";
import "./index.css";

async function boot() {
  if (import.meta.env.VITE_BRAND === "tidi") {
    await import("./brand/tidi.css");
    document.documentElement.dataset.brand = "tidi";
    document.title = "TiDI Sports Academy";
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/webp";
    icon.href = "/crest.webp";
    document.head.appendChild(icon);
  }
  installApiOrigin();
  createRoot(document.getElementById("root")!).render(<App />);
}

void boot();
