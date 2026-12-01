// One `emulate start` process: the AI service, driven by the scripted rules. Port is EMULATE_BASE (default 4214).
import { defineConfig } from "emulate";
import { rules } from "./emulators/rules.ts";

const base = Number(process.env.EMULATE_BASE ?? 4214);
// SAFETY: emulate's config types do not list the ai service's seed, which the service reads at runtime.
const config = defineConfig({
  services: {
    ai: { emulator: "ai", port: base, seed: { rules } },
  },
} as any);
export default config;
