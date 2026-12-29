import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests-ts/setup.ts"],
    include: ["tests-ts/**/*.test.{ts,tsx}"]
  }
});
