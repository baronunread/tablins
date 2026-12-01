// Response headers for the page, shared by dev.ts and the Workers deploy (build.ts writes public/_headers).
// Cross-origin isolation is required: unkernel needs SharedArrayBuffer.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://mirror.unkernel.dev https://api.anthropic.com https://api.openai.com https://openrouter.ai https://api.x.ai https://api.groq.com https://api.mistral.ai https://api.deepseek.com https://api.github.com https://raw.githubusercontent.com",
  "frame-src https://*.on.boat.dev",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join("; ");

export const ISO = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
  "content-security-policy": CSP,
};

/** Cloudflare Workers static assets `_headers` file with the same headers on every page and file. */
export const headersFile = () =>
  "/*\n" +
  Object.entries({ ...ISO, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" })
    .map(([k, v]) => `  ${k}: ${v}`)
    .join("\n") +
  "\n" +
  // Link previews show the share image from other sites, which same-origin CORP would block.
  PUBLIC_IMAGES.map(
    (p) => `${p}\n  ! cross-origin-resource-policy\n  cross-origin-resource-policy: cross-origin\n`,
  ).join("");
const PUBLIC_IMAGES = ["/og.png", "/icon.svg", "/brand/*"];
