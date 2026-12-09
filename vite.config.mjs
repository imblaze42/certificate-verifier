import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { loginOrigin, loopbackHost, websitePort } from "./app-config.mjs";

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    host: loopbackHost,
    port: websitePort,
    strictPort: true,
    proxy: {
      "/api": loginOrigin,
    },
  },
  build: {
    rolldownOptions: {
      input: ["index.html", "admin.html", "student.html", "verify.html"].map(
        (file) => fileURLToPath(new URL(file, import.meta.url)),
      ),
    },
  },
});
