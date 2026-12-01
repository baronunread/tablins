import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { headersFile } from "./headers.ts";
for (const f of await readdir("public"))
  if (/^chunk-.*\.js$|^(app|main)\.js$/.test(f)) await rm("public/" + f);
// Split chunks load on demand (highlighting languages, providers). A tab older than the last deploy may ask for a chunk
// that is gone: src/stale.ts catches that and offers a reload.
const res = await Bun.build({
  entrypoints: ["src/main.tsx"],
  outdir: "public",
  naming: "[name].[ext]",
  target: "browser",
  minify: true,
  splitting: true,
  sourcemap: "none",
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!res.success) {
  for (const l of res.logs) console.error(l);
  process.exit(1);
}
await Bun.$`mv public/main.js public/app.js`.quiet();
await mkdir("public/fonts", { recursive: true });
await cp(
  "node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
  "public/fonts/Geist-Variable.woff2",
);
await cp(
  "node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
  "public/fonts/GeistMono-Variable.woff2",
);
await cp("node_modules/unkernel/dist/unkernel.wasm", "public/unkernel.wasm");
await Bun.write("public/_headers", headersFile());
await Bun.write("public/app.css", await Bun.file("src/app.css").text());
for (const o of res.outputs)
  console.log(o.path.split("/").pop(), (o.size / 1024).toFixed(0) + " KiB");
