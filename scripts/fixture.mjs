import { build } from "vite"
import pins from "./pins.json" with { type: "json" }

// Sign a separate update candidate one build ahead of the app under test.
process.env.PADUX_RELEASE = String(Number(process.env.PADUX_RELEASE || pins.release) + 1)
process.env.PADUX_NEXT = "1"
await build({ build: { outDir: ".cache/next" } })
await import("./release.mjs")
