import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { resolve } from "node:path";

// Round 37: vite-plugin-pwa adds the member app's manifest to every page.
// admin.html keeps only its own (admin.webmanifest).
const adminManifestOnly = {
  name: "loquiex-admin-manifest-only",
  enforce: "post",
  generateBundle(_options, bundle) {
    const page = bundle["admin.html"];
    if (page && page.type === "asset") {
      page.source = String(page.source).replace(
        /\s*<link rel="manifest" href="\/manifest\.webmanifest"\s*\/?>/g,
        "",
      );
    }
  },
};

// https://vite.dev/config/
export default defineConfig({
  // Round 37 (Sheriff): admin.html is served for /admin (see vercel.json) so
  // the Loquiex Admin Home Screen app installs properly on phones.
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        admin: resolve(__dirname, "admin.html"),
      },
    },
  },
  plugins: [
    react(),
    adminManifestOnly,
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Loquiex",
        short_name: "Loquiex",
        description:
          "Build confidence and clarity through daily speaking practice.",
        theme_color: "#131513",
        background_color: "#131513",
        display: "standalone",
        // Round 17: "/" is the coming soon page, so the installed app opens
        // straight into Loquiex.
        start_url: "/app/home",
        scope: "/",
        icons: [
          {
            src: "/icons/app-icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/app-icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/app-icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ["**/*.{css,html,ico,js,png,svg,webp,woff2}"],
        // Shows streak reminders sent by the server (Web Push).
        importScripts: ["push-sw.js"],
        // Round 37: admin pages always load admin.html from the server (with
        // the admin app details), never the member app's index.html.
        navigateFallbackDenylist: [/^\/admin(\/|$)/],
      },
    }),
  ],
});
