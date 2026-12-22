import { test } from "node:test";
import * as assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { errorAction, errorMessage, errorText } from "../src/lib/errors";

const FALLBACK = "Something went wrong. Try again.";

test("every backend error code has its own friendly text", () => {
  const dir = join(__dirname, "../../../../backend/app");
  const codes = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".py")))
    for (const m of readFileSync(join(dir, file), "utf8").matchAll(/(?:fail|problem)\(\s*\d+,\s*"([A-Z_]+)"/g))
      codes.add(m[1]);
  assert.ok(codes.size > 40);
  for (const code of codes) {
    const text = errorText(code, code.replaceAll("_", " "));
    assert.ok(!text.includes("_") && text !== code, code);
    assert.ok(!/^[A-Z ]+$/.test(text), code);
  }
});

test("raw codes and generic server text never reach the screen", () => {
  assert.equal(errorText("SOMETHING_NEW", "Something new"), FALLBACK);
  assert.equal(errorText("SOMETHING_NEW", "SOMETHING_NEW"), FALLBACK);
  assert.equal(errorText(), FALLBACK);
  assert.equal(errorText("SOMETHING_NEW", "Pick another name."), "Pick another name.");
  assert.equal(errorText("CSRF_INVALID", "Csrf invalid"), "Your session refreshed. Try again.");
});

test("errors offer the right next step", () => {
  assert.equal(errorAction(errorText("AUTH_REQUIRED")), "signIn");
  assert.equal(errorAction(errorText("PROVIDER_TIMEOUT")), "pgn");
  assert.equal(errorAction(errorText("BUSY")), "retry");
  assert.equal(errorAction(errorText("HANDLE_TAKEN")), undefined);
  assert.match(errorText("LINK_AUDIENCE_LIMIT"), /Disable an unused link/);
  assert.match(errorText("INVALID_LINK_LABEL"), /shorter link name/);
});

test("network failures and code bugs read differently", () => {
  assert.match(errorMessage(new TypeError("Failed to fetch")), /connection/);
  assert.equal(errorMessage(new TypeError("x is undefined")), FALLBACK);
  assert.equal(errorMessage("nope"), FALLBACK);
  assert.equal(errorMessage(new Error("That username is taken.")), "That username is taken.");
});
