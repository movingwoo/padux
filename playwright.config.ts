import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: "tests",
  testMatch: /.*\.spec\.ts/,
  use: {
    baseURL: "http://127.0.0.1:4191",
    viewport: { width: 1194, height: 834 },
    locale: "ko-KR",
    screenshot: "only-on-failure",
  },
  timeout: 180000,
  expect: { timeout: 20000 },
  workers: 1,
  reporter: "list",
  webServer: {
    command: "npm run preview -- --port 4191 --host 127.0.0.1 --strictPort --bypass-lock",
    url: "http://127.0.0.1:4191",
    timeout: 60000,
  },
})
