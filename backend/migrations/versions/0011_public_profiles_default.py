"""Make SameMove identities public by default, without listing any positions.

Revision ID: 0011
Revises: 0010
"""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("users", "public_profile", server_default=sa.text("true"))
    op.execute("UPDATE users SET public_profile = true WHERE public_profile = false")


def downgrade():
    # Preserve existing values: previously private accounts cannot be distinguished
    # from those intentionally enabled after this migration.
    op.alter_column("users", "public_profile", server_default=sa.text("false"))
