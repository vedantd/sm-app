import { DatabaseSync } from "node:sqlite";
import path from "node:path";
// Operator-only. Keep this output private: reports may contain user-supplied text.
const db = new DatabaseSync(
  process.env.SAMEMOVE_DB ||
    path.join(process.cwd(), ".samemove/social.sqlite"),
  { readOnly: true },
);
for (const row of db
  .prepare("SELECT data FROM reports ORDER BY rowid DESC")
  .all())
  console.log(JSON.stringify(JSON.parse(row.data)));
db.close();
