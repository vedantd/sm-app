import { spawn } from "node:child_process";
import path from "node:path";

// Demo-only auth, isolated DB, two local services. Stop both with Ctrl+C.
const port = process.env.SAMEMOVE_IMPORT_PORT || "8787";
const webPort = process.env.PORT || "3000";
const host = process.env.SAMEMOVE_HOST || "127.0.0.1";
const serviceOrigin = "http://127.0.0.1:" + port;
const env = {
  ...process.env,
  SAMEMOVE_DEMO: "1",
  SAMEMOVE_DB: process.env.SAMEMOVE_DB || path.resolve(".samemove/demo.sqlite"),
  SAMEMOVE_IMPORT_PORT: port,
  SAMEMOVE_IMPORT_ORIGIN: serviceOrigin,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:" + webPort,
};
const bin = (name) => path.resolve("node_modules/.bin", name + (process.platform === "win32" ? ".cmd" : ""));
const serverDir = path.resolve("node_modules/.cache/samemove-server");
const children = new Set();
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
}
function launch(command, args) {
  const child = spawn(command, args, { env, stdio: "inherit", shell: process.platform === "win32" });
  children.add(child);
  child.on("exit", () => children.delete(child));
  child.on("error", (error) => { console.error(error.message); stop(1); });
  return child;
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
const compiler = launch(bin("tsc"), ["server/index.ts", "--outDir", serverDir, "--target", "es2022", "--module", "commonjs", "--strict", "--skipLibCheck"]);
const code = await new Promise((resolve) => compiler.once("exit", resolve));
if (code !== 0 || stopping) { stop(1); }
else {
  const importer = launch(process.execPath, [path.join(serverDir, "server/index.js")]);
  importer.on("exit", (status) => stop(status || 1));
  let ready = false;
  for (let i = 0; i < 40 && !stopping; i++) {
    try {
      if ((await fetch(serviceOrigin + "/health", { signal: AbortSignal.timeout(500) })).ok) { ready = true; break; }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!ready) { console.error("Import server did not start."); stop(1); }
  else {
    console.log("Demo mode: fake sign-in, real Chess.com archives. Do not expose this instance publicly.");
    const app = launch(bin("next"), ["dev", "--turbopack", "--hostname", host, "--port", webPort]);
    app.on("exit", (status) => stop(status || 0));
  }
}
