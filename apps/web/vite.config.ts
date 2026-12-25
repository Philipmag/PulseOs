import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The API's content security policy allows fonts from files, not data: URLs.
  build: { assetsInlineLimit: 0 },
  server: { proxy: { "/api": "http://localhost:4000" } },
});
