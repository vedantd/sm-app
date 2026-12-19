"""Opt-in public profiles, listed positions and directional follows.

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("public_profile", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    op.add_column("challenges", sa.Column("listed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("attempts", sa.Column("public_attempt", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    op.create_index("listed_challenges_recent", "challenges", ["listed_at", "id"], postgresql_where=sa.text("listed_at IS NOT NULL"))
    op.create_table(
        "follows",
        sa.Column("follower_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("followed_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("follower_id <> followed_id", name="no_self_follow"),
    )
    op.create_index("ix_follows_followed_id", "follows", ["followed_id"])
    op.execute("CREATE TRIGGER projection_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON follows FOR EACH STATEMENT EXECUTE FUNCTION bump_projection_revision()")


def downgrade():
    op.drop_table("follows")
    op.drop_index("listed_challenges_recent", table_name="challenges")
    op.drop_column("attempts", "public_attempt")
    op.drop_column("challenges", "listed_at")
    op.drop_column("users", "public_profile")
