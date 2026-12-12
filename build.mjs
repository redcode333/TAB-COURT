// Builds dist/, the loadable extension: bundles the court with @openuidev/lang-core and zod.
// Usage: npm install && npm run build, then load dist/ via chrome://extensions -> Load unpacked.
import { build } from "esbuild";
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");

await rm(dist, { recursive: true, force: true });
await cp(path.join(root, "extension"), dist, { recursive: true });

await build({
  entryPoints: { court: path.join(root, "src/court.js"), background: path.join(root, "src/background.js") },
  outdir: dist,
  bundle: true,
  format: "esm",
  target: "chrome120",
  logLevel: "info",
});
// The same courtroom as a web page (dist-web/), for GitHub Pages: one link, no install.
const web = path.join(root, "dist-web");
await rm(web, { recursive: true, force: true });
await cp(path.join(root, "extension"), web, { recursive: true, filter: (f) => !f.endsWith("manifest.json") });
await cp(path.join(web, "court.html"), path.join(web, "index.html"));
await build({
  entryPoints: { court: path.join(root, "src/court.js") },
  outdir: web, bundle: true, format: "esm", target: "es2022", logLevel: "info",
});
console.log("Built dist-web/: the courtroom as a web page (sample trial).");
console.log("\nBuilt dist/ on @openuidev/lang-core. Load it via chrome://extensions -> Load unpacked.");
