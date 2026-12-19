import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { transaction } from "../src/lib/server/database";
import { mutate, view } from "../src/lib/server/social";
import { mockGames } from "../src/lib/mock-data";

test("SQLite commits shared state and rolls back partially valid multi-recipient sends", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sm-test-"));
  process.env.SAMEMOVE_DB = path.join(dir, "test.sqlite");
  try {
    const ids = transaction((db) =>
      ["tester_a", "tester_b", "tester_c"].map(
        (handle) => mutate(db, "", "demoLogin", { handle }, true).player!,
      ),
    );
    const [a, b, c] = ids;
    const ch = transaction((db) => {
      mutate(db, a, "friend", { target: b });
      mutate(db, b, "friendAccept", { target: a });
      return mutate(db, a, "publish", {
        draft: {
          game: mockGames[0],
          plyIndex: 2,
          question: "Test",
          note: "Private",
          includeLink: false,
        },
      }).value as string;
    });
    assert.throws(
      () =>
        transaction((db) =>
          mutate(db, a, "send", { challenge: ch, targets: [b, c] }),
        ),
      /accepted friends/,
    );
    assert.equal(transaction((db) => view(db, b), false).deliveries.length, 0);
    transaction((db) => mutate(db, a, "send", { challenge: ch, targets: [b] }));
    const pending = transaction((db) => view(db, b), false);
    assert.equal(pending.deliveries.length, 1);
    assert.equal(pending.challenges[0].gamePgn, "");
    transaction((db) =>
      mutate(db, b, "lock", {
        share: pending.deliveries[0].share,
        uci: "g1f3",
      }),
    );
    transaction((db) =>
      mutate(db, b, "lock", {
        share: pending.deliveries[0].share,
        uci: "e2e4",
      }),
    );
    assert.equal(
      transaction(
        (db) => db.challenges.find((c) => c.token === ch)?.replies.length,
        false,
      ),
      1,
    );
    assert.equal(
      transaction((db) => view(db, a), false).activity.filter(
        (n) => n.kind === "move",
      ).length,
      1,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
