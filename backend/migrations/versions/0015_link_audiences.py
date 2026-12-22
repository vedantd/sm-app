"""Separate unlisted, named and public challenge links.

Revision ID: 0015
Revises: 0014
"""
from alembic import op
import sqlalchemy as sa

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("challenges", sa.Column("public_collection", sa.String(48), nullable=True))
    op.add_column("challenge_shares", sa.Column("link_key", sa.String(100), nullable=False, server_default="default"))
    op.add_column("challenge_shares", sa.Column("link_label", sa.String(40), nullable=True))
    # Preserve old URLs and their author-only response visibility. Previously
    # listed links retain their public-feed identity.
    op.execute("""UPDATE challenge_shares AS s SET link_key =
        CASE WHEN c.listed_at IS NOT NULL AND s.revoked_at IS NULL THEN 'public' ELSE 'legacy' END
        FROM challenges AS c WHERE s.challenge_id = c.id AND s.kind = 'link'""")
    op.drop_index("active_public_link", table_name="challenge_shares")
    op.create_index("active_challenge_link", "challenge_shares", ["challenge_id", "link_key"],
                    unique=True, postgresql_where=sa.text("revoked_at IS NULL AND kind = 'link'"))


def downgrade():
    op.drop_column("challenges", "public_collection")
    # The old schema can represent only one active link. Keep the currently
    # listed link first, otherwise the default link. Historical attempts survive.
    op.execute("""WITH ranked AS (
        SELECT s.id, row_number() OVER (PARTITION BY s.challenge_id ORDER BY
            (s.link_key = 'public' AND c.listed_at IS NOT NULL) DESC,
            (s.link_key = 'default') DESC, s.created_at DESC, s.id DESC) AS n
        FROM challenge_shares s JOIN challenges c ON c.id = s.challenge_id
        WHERE s.kind = 'link' AND s.revoked_at IS NULL)
        UPDATE challenge_shares SET revoked_at = now() FROM ranked
        WHERE challenge_shares.id = ranked.id AND ranked.n > 1""")
    op.drop_index("active_challenge_link", table_name="challenge_shares")
    op.create_index("active_public_link", "challenge_shares", ["challenge_id"],
                    unique=True, postgresql_where=sa.text("revoked_at IS NULL AND kind = 'link'"))
    op.drop_column("challenge_shares", "link_label")
    op.drop_column("challenge_shares", "link_key")
