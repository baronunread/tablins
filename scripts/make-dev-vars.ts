// Writes .dev.vars (gitignored). With BOAT_API_KEY set in the environment it turns on owner dev mode (your own boat key, no
// sign-in, local only); without it the dev server asks you to sign in with boat like any visitor. Never prints the key.
const key = process.env.BOAT_API_KEY ?? "";
const owner = key ? `BOAT_API_KEY=${key}\nDEV_OWNER=1\n` : "";
await Bun.write(
  new URL("../.dev.vars", import.meta.url),
  `${owner}DEV_MODEL=1\nLABEL=tablins-dev\nIP_SALT=dev-salt\n`,
);
console.log(
  key
    ? ".dev.vars written with owner dev mode (key not shown)"
    : ".dev.vars written without a boat key",
);
