import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "src/web",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    // "/api/" で区切る（"/api" だけだと画面のファイル /api.ts まで API に回ってしまう）
    proxy: { "^/api/": "http://localhost:3000" },
  },
});
