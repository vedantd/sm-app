"""Track the last scanner version claimed for each linked account.

Revision ID: 0018
Revises: 0017
"""
from alembic import op
import sqlalchemy as sa

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("chess_handles", sa.Column("moment_sync_version", sa.Integer(), nullable=True))


def downgrade():
    op.drop_column("chess_handles", "moment_sync_version")
