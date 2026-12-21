"""Server-controlled defensive challenges and immutable played lines."""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("drafts", "challenges"):
        op.add_column(table, sa.Column("challenge_mode", sa.String(12), nullable=False, server_default="move"))
        op.add_column(table, sa.Column("intended_line", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")))
        op.create_check_constraint(table + "_challenge_mode", table, "challenge_mode IN ('move','engine')")
    op.add_column("attempts", sa.Column("played_line", JSONB, nullable=True))
    op.add_column("attempts", sa.Column("line_complete", sa.Boolean(), nullable=True))
    op.add_column("attempts", sa.Column("reasoning", sa.String(240), nullable=True))
    op.create_table(
        "line_progress",
        sa.Column("challenge_id", sa.Uuid(), sa.ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("respondent_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("moves", JSONB, nullable=False),
    )
    op.create_table(
        "challenge_engine_nodes",
        sa.Column("challenge_id", sa.Uuid(), sa.ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("fen", sa.String(128), primary_key=True),
        sa.Column("analysis", JSONB, nullable=False),
    )


def downgrade():
    op.drop_table("challenge_engine_nodes")
    op.drop_table("line_progress")
    for column in ("reasoning", "line_complete", "played_line"):
        op.drop_column("attempts", column)
    for table in ("drafts", "challenges"):
        op.drop_constraint(table + "_challenge_mode", table, type_="check")
        op.drop_column(table, "intended_line")
        op.drop_column(table, "challenge_mode")
