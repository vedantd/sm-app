"""Aggregate public-link move selections, without move or visitor data.

Revision ID: 0010
Revises: 0009
"""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("share_stats", sa.Column("picks", sa.Integer(), server_default="0", nullable=False))


def downgrade():
    op.drop_column("share_stats", "picks")
