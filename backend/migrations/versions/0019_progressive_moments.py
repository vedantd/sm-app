"""Durable progressive discovery state (existing scans are retained).

Revision ID: 0019
Revises: 0018
"""
from alembic import op
import sqlalchemy as sa

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("chess_handles", sa.Column("moment_fetch_after", sa.DateTime(timezone=True)))
    op.add_column("chess_handles", sa.Column("moment_archive_before", sa.BigInteger()))
    op.add_column("chess_handles", sa.Column("moment_archive_done", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("chess_handles", sa.Column("moment_priority", sa.Integer(), server_default="0", nullable=False))
    op.add_column("chess_handles", sa.Column("moment_lease_until", sa.DateTime(timezone=True)))
    op.add_column("chess_handles", sa.Column("moment_failures", sa.Integer(), server_default="0", nullable=False))
    # Wake existing accounts without deleting results or changing engine version.
    op.execute("UPDATE chess_handles SET moment_sync_after = NULL")


def downgrade():
    for name in ("moment_failures", "moment_lease_until", "moment_priority", "moment_archive_done",
                 "moment_archive_before", "moment_fetch_after"):
        op.drop_column("chess_handles", name)
