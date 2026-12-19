# Abuse report review (private beta)

Reports are stored in the PostgreSQL `reports` table. There is no admin UI. Review is done by the operator (currently the project owner) with direct database access. Nobody else gets database credentials.

## What a report contains

Users file reports from the app (`compat/actions/report`). Each row has:

| Column | Meaning |
| --- | --- |
| `reporter_id` | the reporting user (set to NULL if that account is deleted) |
| `subject_type` | `player`, `thread`, `challenge`, `group` or `share` |
| `subject_id` | the id of a row in `users`, `position_threads`, `challenges`, `groups` or `challenge_shares` |
| `reason` | free text, max 500 characters |
| `status` | `open` on creation; the operator sets `actioned` or `dismissed` |

Each reporter can file at most 10 reports per day and one per subject per day. Deleting an account removes the reports it filed.

## Cadence

- Check for open reports at least twice a week, and within 24 hours of any user telling you they filed one.
- Act on threats, harassment, sexual content, or doxxing (real names, addresses, phone numbers) the same day. For anything else, a reply within a week is fine during the beta.

## Access

```sh
railway link            # project: samemove, environment: production
railway connect Postgres
```

This opens `psql` against production. Start every session read-only and switch only when you intend to change something:

```sql
SET default_transaction_read_only = on;
-- later, deliberately:
SET default_transaction_read_only = off;
```

Never copy report contents, PGNs, messages or user ids into chat tools, tickets or logs outside the database.

## Triage queries

Open reports, oldest first, with the reporter's handle and the number of reports against the same subject:

```sql
SELECT r.created_at, r.id, r.subject_type, r.subject_id, r.reason,
       u.handle AS reporter,
       count(*) OVER (PARTITION BY r.subject_id) AS reports_on_subject
FROM reports r
LEFT JOIN users u ON u.id = r.reporter_id
WHERE r.status = 'open'
ORDER BY r.created_at;
```

Resolve the subject to its owner (replace the id):

```sql
-- player
SELECT id, handle, status, created_at FROM users WHERE id = '<subject_id>';
-- challenge: the position, question and note its owner wrote
SELECT c.id, u.handle AS owner, c.question, c.private_note, c.created_at, c.closed_at
FROM challenges c JOIN users u ON u.id = c.owner_id WHERE c.id = '<subject_id>';
-- share: the challenge it belongs to
SELECT s.id, s.kind, s.revoked_at, c.id AS challenge_id, u.handle AS owner
FROM challenge_shares s JOIN challenges c ON c.id = s.challenge_id JOIN users u ON u.id = c.owner_id
WHERE s.id = '<subject_id>';
-- group
SELECT g.id, g.name, u.handle AS owner, g.archived_at FROM groups g JOIN users u ON u.id = g.owner_id
WHERE g.id = '<subject_id>';
-- thread: its messages
SELECT m.created_at, u.handle AS author, m.body
FROM messages m JOIN users u ON u.id = m.author_id
WHERE m.thread_id = '<subject_id>' ORDER BY m.created_at;
```

Recent messages by a reported player, across all conversations:

```sql
SELECT m.created_at, m.conversation_id, m.body
FROM messages m WHERE m.author_id = '<user_id>'
ORDER BY m.created_at DESC LIMIT 50;
```

## Actions

Run each action inside a transaction, check the row count, then `COMMIT` (or `ROLLBACK`).

| Situation | Action |
| --- | --- |
| Not abusive | Dismiss the report |
| One offensive message | Delete the message |
| Offensive challenge (question or note) or share link spread to strangers | Revoke the shares and close the challenge |
| Abusive group name or group used for harassment | Archive the group |
| Repeated or serious abuse by one account | Revoke all sessions, then delete the account's content or the account |

```sql
BEGIN;
-- delete a single message
DELETE FROM messages WHERE id = '<message_id>';
-- take a challenge down everywhere
UPDATE challenge_shares SET revoked_at = now() WHERE challenge_id = '<challenge_id>' AND revoked_at IS NULL;
UPDATE challenges SET closed_at = now() WHERE id = '<challenge_id>' AND closed_at IS NULL;
-- archive a group
UPDATE groups SET archived_at = now() WHERE id = '<group_id>' AND archived_at IS NULL;
-- sign a user out of every device
UPDATE sessions SET revoked_at = now() WHERE user_id = '<user_id>' AND revoked_at IS NULL;
COMMIT;
```

Then record the outcome on every report about that subject:

```sql
UPDATE reports SET status = 'actioned' WHERE subject_id = '<subject_id>' AND status = 'open';
-- or
UPDATE reports SET status = 'dismissed' WHERE id = '<report_id>';
```

### Known gap: no ban

`users.status` only allows `active` and `deleting`, so there is no suspended state. Revoking sessions signs the user out, but they can sign in again with the same Google account. Deleting a `users` row cascades through its games, challenges, attempts, messages and memberships, but the person can still sign up again as a new user. Prefer using the in-app account deletion flow (Settings, Delete account), which also reassigns group ownership. Deleting the row directly is a last resort. If abuse recurs, add a `suspended` status and enforce it in `auth.py`. That needs a migration.

## Record keeping

Keep a private log (outside the repository) with: date, report ids, subject type, the action taken, and who decided. Do not copy message contents into it. Delete log entries for accounts that have been deleted, once the matter is closed.
