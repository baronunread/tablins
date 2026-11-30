// Seeded world shared by the two Cloudflare emulators: what search finds and what a page reads as.
export type Doc = { url: string; title: string; description: string; keywords: string[]; markdown: string };

export const DOCS: Doc[] = [
  {
    url: "https://unkernel.dev/",
    title: "unkernel: Linux in WebAssembly",
    description: "unkernel runs a real Linux kernel built to WebAssembly in a browser tab or in Node, with SMP, a persistent disk and vsock.",
    keywords: ["unkernel", "linux", "webassembly", "wasm", "browser", "kernel", "tab"],
    markdown: "# unkernel\n\nA real Linux kernel built to WebAssembly. It boots in a browser tab in under a second.\n\n- Runs in a Web Worker with up to 4 CPUs (needs cross-origin isolation)\n- Persistent data disk in IndexedDB or OPFS\n- vsock between page and guest, `vm.exec()` for programs\n\n[Docs](https://docs.unkernel.dev/) | [GitHub](https://github.com/pithings/unkernel)",
  },
  {
    url: "https://docs.unkernel.dev/sdk/worker",
    title: "Workers and SMP | unkernel docs",
    description: "Run the kernel off the main thread, on one or several CPUs, with createKernel({ worker: true, cpus: 4 }).",
    keywords: ["unkernel", "worker", "smp", "cpus", "sdk", "cross-origin", "isolation"],
    markdown: "# Workers and SMP\n\nRun the kernel off the main thread, on one or several CPUs.\n\n```js\nconst vm = await createKernel({ worker: true, cpus: 2, distro });\n```\n\nIn browsers several CPUs need a cross-origin isolated page.",
  },
  {
    url: "https://developers.cloudflare.com/workers/",
    title: "Cloudflare Workers overview",
    description: "Build serverless applications on Cloudflare's global network with Workers, Durable Objects and bindings.",
    keywords: ["cloudflare", "workers", "serverless", "durable", "objects", "bindings", "edge"],
    markdown: "# Cloudflare Workers\n\nWorkers run your code on Cloudflare's network.\n\n- Bindings for D1, R2, Durable Objects, Workers AI and Browser Run\n- Deploy with `wrangler deploy`\n\nSee [Durable Objects](https://developers.cloudflare.com/durable-objects/).",
  },
  {
    url: "https://developers.cloudflare.com/browser-run/quick-actions/markdown-endpoint/",
    title: "/markdown - Extract Markdown from a webpage",
    description: "Convert webpage content to Markdown format using the Browser Run /markdown endpoint.",
    keywords: ["browser", "run", "markdown", "endpoint", "quick", "actions", "cloudflare", "webpage"],
    markdown: "# /markdown\n\nRetrieves a webpage and converts it into Markdown. Provide `url` or `html`.\n\n```json\n{ \"url\": \"https://example.com\" }\n```",
  },
  {
    url: "https://example.com/",
    title: "Example Domain",
    description: "This domain is for use in illustrative examples in documents.",
    keywords: ["example", "domain", "illustrative"],
    markdown: "# Example Domain\n\nThis domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission.\n\n[More information...](https://www.iana.org/domains/example)",
  },
  {
    url: "https://tablins.example/pricing",
    title: "Bot teams in your browser tab: pricing",
    description: "Bring your own model key and your own compute. Free to try, cloud director on the waitlist.",
    keywords: ["tablins", "pricing", "bots", "team", "browser", "byok", "waitlist"],
    markdown: "# Pricing\n\nBring your own model key. The page runs the bots; nothing is hosted for you.\n\n| Plan | Price |\n|---|---|\n| Tab | free |\n| Cloud director | waitlist |\n",
  },
];

// Pages that fail on purpose (Browser Run error shapes).
export const SLOW_URL = "https://slow.example/"; // 422 navigation timeout
export const QUOTA_URL = "https://quota.example/"; // 429 browser time limit
