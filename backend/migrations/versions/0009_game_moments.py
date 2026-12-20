"""Private game moment cache and durable handle refresh schedule.

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("chess_handles", sa.Column("moment_sync_after", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "game_moment_scans",
        sa.Column("game_id", sa.Uuid(), sa.ForeignKey("imported_games.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("scanned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("suggestions", JSONB(), nullable=False),
    )


def downgrade():
    op.drop_table("game_moment_scans")
    op.drop_column("chess_handles", "moment_sync_after")
