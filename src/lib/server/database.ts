import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { initialDB, type DB } from "./social";
const dbPath = () =>
  process.env.SAMEMOVE_DB ||
  path.join(process.cwd(), ".samemove", "social.sqlite");
let connection: DatabaseSync | undefined;
const keys = Object.keys(initialDB()) as (keyof DB)[];
function open() {
  if (connection) return connection;
  const file = dbPath();
  if (file !== ":memory:")
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;",
  );
  // One table per entity collection. JSON columns keep the pilot schema flexible.
  for (const k of keys)
    db.exec(
      `CREATE TABLE IF NOT EXISTS "${k}" (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)))`,
    );
  db.exec(
    "CREATE TABLE IF NOT EXISTS initialized (id INTEGER PRIMARY KEY); BEGIN IMMEDIATE",
  );
  try {
    if (!db.prepare("SELECT id FROM initialized WHERE id=1").get()) {
      write(db, initialDB());
      db.prepare("INSERT INTO initialized VALUES(1)").run();
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    db.close();
    throw e;
  }
  connection = db;
  return db;
}
function read(db: DatabaseSync): DB {
  return Object.fromEntries(
    keys.map((k) => [
      k,
      db
        .prepare(`SELECT data FROM "${k}" ORDER BY rowid`)
        .all()
        .map((r) => JSON.parse(String(r.data))),
    ]),
  ) as DB;
}
function write(db: DatabaseSync, state: DB) {
  for (const k of keys) {
    const old = new Map(
      db
        .prepare(`SELECT id,data FROM "${k}"`)
        .all()
        .map((r) => [String(r.id), String(r.data)]),
    );
    const up = db.prepare(
      `INSERT INTO "${k}"(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`,
    );
    for (const r of state[k]) {
      const key = "token" in r ? r.token : r.id;
      const data = JSON.stringify(r);
      if (old.get(key) !== data) up.run(key, data);
      old.delete(key);
    }
    const del = db.prepare(`DELETE FROM "${k}" WHERE id=?`);
    for (const key of old.keys()) del.run(key);
  }
}
export function transaction<T>(fn: (db: DB) => T, writeable = true): T {
  const db = open();
  db.exec(writeable ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const state = read(db);
    const out = fn(state);
    if (writeable) write(db, state);
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
