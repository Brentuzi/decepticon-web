import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          xyflow: ["@xyflow/react"],
          xterm: ["@xterm/xterm", "@xterm/addon-fit"],
          lucide: ["lucide-react"],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8790",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:8790",
        ws: true,
      },
    },
  },
});
