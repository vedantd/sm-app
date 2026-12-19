"""daily public-link funnel counters

Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "share_stats",
        sa.Column("share_id", sa.Uuid(), sa.ForeignKey("challenge_shares.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("opens", sa.Integer(), server_default="0", nullable=False),
        sa.Column("signins", sa.Integer(), server_default="0", nullable=False),
        sa.Column("accepted", sa.Integer(), server_default="0", nullable=False),
        sa.Column("played", sa.Integer(), server_default="0", nullable=False),
        sa.PrimaryKeyConstraint("share_id", "day", "source"),
    )


def downgrade():
    op.drop_table("share_stats")
