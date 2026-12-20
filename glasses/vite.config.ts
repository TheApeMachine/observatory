import solidPlugin from "vite-plugin-solid";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [solidPlugin()],
  build: {
    target: "es2022",
  },
  server: {
    port: 5173,
    host: true,
  },
});