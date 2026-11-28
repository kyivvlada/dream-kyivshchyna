import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base: "./" — відносні шляхи, тож сайт працює за будь-якою адресою:
// https://<організація>.github.io/<репозиторій>/, власний домен або локальна тека.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
