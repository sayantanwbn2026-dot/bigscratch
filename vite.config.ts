import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(root, "src") } },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        /* libraries change rarely: kept apart so a content update doesn't re-download them */
        manualChunks: (id) => (!id.includes("node_modules") ? undefined : /[\\/]node_modules[\\/]three[\\/]/.test(id) ? "three" : "vendor"),
      },
    },
  },
});
