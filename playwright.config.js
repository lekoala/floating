import { defineConfig, devices } from "@playwright/test";

const PORT = 4174;
const viewport = { width: 900, height: 700 };

export default defineConfig({
  testDir: "./test/browser",
  fullyParallel: true,
  workers: 4,
  reporter: "list",
  webServer: {
    command: "bun scripts/serve.js",
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}/`,
  },
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport } },
  ],
});
