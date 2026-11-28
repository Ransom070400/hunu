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
    // The host shell chunk (React + MUI, ~850 kB) only loads on the standalone
    // sign-in page, never inside the app iframe. See guide §12 FAQ.
    chunkSizeWarningLimit: 1000,
  },
  test: {
    include: ["tests/**/*.test.js"],
  },
});
