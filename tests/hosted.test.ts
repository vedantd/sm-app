import { test } from "node:test";
import { strict as assert } from "node:assert";
import { snapshotTransaction, socialTransaction, type StateStore } from "../src/lib/server/persistence";
import { initialDB, mutate, playerFor, view } from "../src/lib/server/social";
import { settings } from "../src/lib/server/auth";

const login = (handle: string, password: string, existing = false) =>
  (db: ReturnType<typeof initialDB>) => mutate(db, "", "demoLogin", { handle, password, existing }, true, true);

test("hosted demo accounts require individual passwords, never expose credentials", () => {
  const db = initialDB();
  assert.throws(() => login("alice", "short")(db), /8 characters/);
  const a = login("alice", "a demo passphrase")(db);
  assert.equal(playerFor(db, a.token!), a.player);
  assert.throws(() => login("alice", "wrong passphrase", true)(db), /incorrect/);
  assert.throws(() => login("alice", "a demo passphrase")(db), /taken|already/i);
  assert.equal(login("alice", "a demo passphrase", true)(db).player, a.player);
  assert.notEqual(db.accounts[0].demoPassword, "a demo passphrase");
  const exposed = JSON.stringify(view(db, a.player!, {}, { demo: true, google: false, hostedDemo: true }));
  assert.ok(!exposed.includes("demoPassword"));
  assert.ok(!exposed.includes(db.accounts[0].demoPassword!));
});

test("CAS retries preserve simultaneous signups, and rejected mutations leave state unchanged", async () => {
  let state = initialDB(), version = 0, conflicts = 0;
  const store: StateStore = {
    async load() { return { state: structuredClone(state), version: version ? String(version) : null }; },
    async save(next, previous) {
      if (previous !== (version ? String(version) : null)) { conflicts++; return false; }
      state = structuredClone(next);
      version++;
      return true;
    },
  };
  const results = await Promise.all([
    snapshotTransaction(store, login("alice", "a good password")),
    snapshotTransaction(store, login("bobby", "another good password")),
    snapshotTransaction(store, login("carol", "third good password")),
  ]);
  assert.ok(conflicts >= 1);
  assert.equal(state.accounts.length, 3);
  assert.equal(new Set(results.map((r) => r.player)).size, 3);
  for (const r of results) assert.equal(playerFor(state, r.token!), r.player);
  const before = version;
  await assert.rejects(snapshotTransaction(store, (db) => {
    db.accounts.length = 0;
    throw new Error("abort");
  }), /abort/);
  assert.equal(state.accounts.length, 3);
  await snapshotTransaction(store, (db) => db.accounts.length, false);
  assert.equal(version, before);
});

test("Vercel fails closed if persistent storage or hosted authentication is not configured", async () => {
  const old = { ...process.env };
  try {
    process.env.VERCEL = "1";
    process.env.SAMEMOVE_DEMO = "1";
    delete process.env.SAMEMOVE_HOSTED_DEMO;
    delete process.env.SAMEMOVE_STORAGE;
    assert.equal(settings().demo, false);
    await assert.rejects(socialTransaction(() => true), /SAMEMOVE_STORAGE/);
    process.env.SAMEMOVE_HOSTED_DEMO = "1";
    assert.equal(settings().hostedDemo, true);
    process.env.SAMEMOVE_STORAGE = "blob";
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    await assert.rejects(socialTransaction(() => true), /not configured/);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in old)) delete process.env[key];
    Object.assign(process.env, old);
  }
});
