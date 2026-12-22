"""Opt-in moment notifications, with a persistent per-user cooldown.

Revision ID: 0017
Revises: 0016
"""
import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("user_preferences", sa.Column("moments", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("user_preferences", sa.Column("moment_alerted_at", sa.DateTime(timezone=True)))


def downgrade():
    op.drop_column("user_preferences", "moment_alerted_at")
    op.drop_column("user_preferences", "moments")
