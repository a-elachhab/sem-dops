import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const serverTarget = process.env.VITE_PROXY_TARGET ?? "http://127.0.0.1:3001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Le navigateur ne parle qu'au front : les appels /api sont relayés au backend,
    // ce qui évite CORS et garde les clés côté serveur.
    proxy: {
      "/api": {
        target: serverTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
