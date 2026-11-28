import { defineConfig } from "vite";

export default defineConfig({
  optimizeDeps: {
    include: [
      "@pollen-robotics/reachy-mini-sdk",
      "@pollen-robotics/reachy-mini-sdk/host/embed",
      "@pollen-robotics/reachy-mini-sdk/host/auto",
    ],
  },
  server: {
    port: 5173,
    strictPort: false,
    host: true,
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
  test: {
    include: ["tests/**/*.test.js"],
  },
});
