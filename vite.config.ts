import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

export default defineConfig(async ({ mode }) => {
  const isTidi = mode === "tidi";
  const isStandaloneWebsite = mode === "teamhub" || isTidi;
  const apiPort = process.env.PORT || "5000";

  return {
    plugins: [
      react(),
      runtimeErrorOverlay(),
      {
        name: "tidi-html",
        transformIndexHtml(html: string) {
          if (!isTidi) return html;
          return html.replace(
            /\s*<script[^>]*replit-dev-banner\.js[^>]*><\/script>/,
            "",
          );
        },
      },
      ...(process.env.NODE_ENV !== "production" &&
      process.env.REPL_ID !== undefined
        ? [
            await import("@replit/vite-plugin-cartographer").then((m) =>
              m.cartographer(),
            ),
          ]
        : []),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "client", "src"),
        "@shared": path.resolve(import.meta.dirname, "shared"),
        "@assets": path.resolve(import.meta.dirname, "attached_assets"),
      },
    },
    root: path.resolve(import.meta.dirname, "client"),
    envDir: path.resolve(import.meta.dirname),
    ...(isTidi
      ? { publicDir: path.resolve(import.meta.dirname, "client/public-tidi") }
      : {}),
    build: {
      outDir: path.resolve(
        import.meta.dirname,
        isStandaloneWebsite ? `dist/${mode}` : "dist/public",
      ),
      emptyOutDir: true,
    },
    server: {
      host: "0.0.0.0",
      port: isTidi ? 5174 : 5173,
      proxy: isTidi
        ? {
            "/api": {
              target: process.env.TIDI_API_PROXY || `http://127.0.0.1:${apiPort}`,
              changeOrigin: true,
            },
          }
        : undefined,
      fs: {
        strict: true,
        deny: ["**/.*"],
      },
    },
  };
});
