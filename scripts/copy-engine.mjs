// Ships the unmodified GPL-3.0 Stockfish.js lite single-threaded build as
// static files; the app talks to it over UCI from a Web Worker.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";

const require = createRequire(import.meta.url);
let bin;
try {
  bin = path.join(path.dirname(require.resolve("stockfish/package.json")), "bin");
} catch {
  console.warn("stockfish not installed; skipping engine copy");
  process.exit(0);
}
const out = path.join(process.cwd(), "public", "engine");
mkdirSync(out, { recursive: true });
for (const file of [
  "stockfish-19-lite-single.js",
  "stockfish-19-lite-single.wasm",
]) {
  const src = path.join(bin, file);
  if (!existsSync(src)) throw new Error("Missing engine file " + file);
  copyFileSync(src, path.join(out, file));
}
copyFileSync(
  path.join(bin, "..", "Copying.txt"),
  path.join(out, "STOCKFISH-LICENSE.txt"),
);
