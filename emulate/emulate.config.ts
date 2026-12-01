// One `emulate start` process: the AI service, driven by the scripted rules. Port is EMULATE_BASE (default 4214).
import { defineConfig } from "emulate";
import { rules } from "./emulators/rules.ts";

const base = Number(process.env.EMULATE_BASE ?? 4214);
export default defineConfig({
  services: {
    ai: { emulator: "ai", port: base, seed: { rules } },
  },
} as any);
