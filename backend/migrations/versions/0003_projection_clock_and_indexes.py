"""projection invalidation clock and ordered access paths

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

# Statement-level invalidation excludes sessions, OAuth, idempotency and rate counters.
# Expiry is separately bounded by a short time bucket in the read token.
TABLES = (
    "users", "chess_handles", "imported_games", "drafts", "challenges", "challenge_shares",
    "attempts", "deliveries", "activity", "user_preferences", "friendships", "blocks",
    "groups", "group_memberships", "group_invites", "share_eligibility", "conversations",
    "position_threads", "messages", "thread_reactions", "thread_mutes",
)
INDEXES = (
    ("games_owner_created", "imported_games", ["owner_id", sa.text("created_at DESC"), sa.text("id DESC")]),
    ("challenges_owner_created", "challenges", ["owner_id", sa.text("created_at DESC"), sa.text("id DESC")]),
    ("deliveries_recipient_created", "deliveries", ["recipient_id", sa.text("created_at DESC")]),
    ("activity_recipient_created", "activity", ["recipient_id", sa.text("created_at DESC")]),
    ("activity_request", "activity", ["request_id"]),
    ("messages_conversation_created", "messages", ["conversation_id", sa.text("created_at DESC")]),
    ("messages_thread_created", "messages", ["thread_id", sa.text("created_at DESC")]),
    ("conversations_user_high", "conversations", ["user_high"]),
    ("shares_group", "challenge_shares", ["group_id"]),
    ("shares_target", "challenge_shares", ["target_user_id"]),
    ("attempts_respondent", "attempts", ["respondent_id"]),
    ("rate_buckets_window", "rate_limit_buckets", ["window_start"]),
)


def upgrade():
    op.create_table("projection_revision",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.BigInteger(), nullable=False),
        sa.CheckConstraint("id = 1", name="projection_singleton"))
    op.execute("INSERT INTO projection_revision (id, revision) VALUES (1, 1)")
    op.execute("""
        CREATE FUNCTION bump_projection_revision() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            UPDATE projection_revision SET revision = revision + 1 WHERE id = 1;
            RETURN NULL;
        END; $$;
    """)
    for table in TABLES:
        op.execute(f"CREATE TRIGGER projection_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON {table} FOR EACH STATEMENT EXECUTE FUNCTION bump_projection_revision()")
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns)


def downgrade():
    for table in TABLES:
        op.execute(f"DROP TRIGGER projection_changed ON {table}")
    op.execute("DROP FUNCTION bump_projection_revision()")
    for name, table, _ in INDEXES:
        op.drop_index(name, table_name=table)
    op.drop_table("projection_revision")
