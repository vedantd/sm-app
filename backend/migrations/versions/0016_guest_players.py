"""Restricted nickname-only players, upgradable in place.
Revision ID: 0016
Revises: 0015
"""
from alembic import op
import sqlalchemy as sa

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("guest", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    # Never turn unverified guest sessions into unrestricted accounts on rollback.
    op.execute("""DO $$ BEGIN IF EXISTS (SELECT 1 FROM users WHERE guest) THEN RAISE EXCEPTION 'Resolve guest accounts before downgrading 0016'; END IF; END $$""")
    op.drop_column("users", "guest")
