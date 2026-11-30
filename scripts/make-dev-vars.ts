// Writes .dev.vars (gitignored) from ../secrets/boat-api.env without printing the key. Local dev only.
import { KEY } from "./boat.ts";
await Bun.write(new URL("../.dev.vars", import.meta.url), `BOAT_API_KEY=${KEY}\nDEV_OWNER=1\nDEV_MODEL=1\nLABEL=tablins-dev\nIP_SALT=dev-salt\n`);
console.log(".dev.vars written (BOAT_API_KEY redacted)");
