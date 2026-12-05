// The model on a shared project's page on Enclose Cloud (src/web/share-viewer.ts): built
// into the server's own files (apps/cloud/public/viewer/), which it serves as they are.
// The server's `npm run dev` and `npm run deploy` build it first.
import { build } from "esbuild"

await build({
  entryPoints: ["src/web/share-viewer.ts"],
  outfile: "../cloud/public/viewer/share-viewer.js",
  platform: "browser",
  format: "iife",
  globalName: "EncloseViewer",
  target: "es2022",
  bundle: true,
  minify: true,
  // (what three.js and the rest are under, kept with them, at the end)
  legalComments: "eof",
  alias: { "@": "./src", "@shared": "./shared" },
  logLevel: "warning",
})
