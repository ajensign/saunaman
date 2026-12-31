import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  preview: {
    host: true,
    port: Number(process.env.PORT) || 4173,
    allowedHosts: [".saunaman-sf.com", ".up.railway.app"],
  },
  server: {
    port: 3000,
    allowedHosts: [".saunaman-sf.com"],
    proxy: {
      "/api": "http://localhost:5001",
    },
  },
});
