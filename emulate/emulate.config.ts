// One `emulate start` process: the AI service (scripted rules) plus the two Cloudflare emulators.
// Ports are EMULATE_BASE (default 4214), +1 and +2.
import { defineConfig } from "emulate";
import cfSearch from "./emulators/cf-websearch.ts";
import cfBrowser from "./emulators/cf-browser.ts";
import { rules } from "./emulators/rules.ts";

const base = Number(process.env.EMULATE_BASE ?? 4214);
export default defineConfig({
  services: {
    ai: { emulator: "ai", port: base, seed: { rules } },
    "cf-websearch": { emulator: cfSearch, port: base + 1 },
    "cf-browser": { emulator: cfBrowser, port: base + 2 },
  },
} as any);
