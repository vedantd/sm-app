"""Versioned engine profiles, same-root move evaluations and progress lifecycle.

Revision ID: 0014
Revises: 0013
"""
import json

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

LEGACY_SEARCH = {"nodes": 100000, "seconds": 1.5, "threads": 1, "hash": 16, "multipv": 1}


def upgrade():
    op.create_table(
        "engine_profiles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("engine_id", sa.String(80), nullable=False),
        sa.Column("search", JSONB, nullable=False),
        sa.Column("grading_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("engine_id", "search", "grading_version"),
    )
    op.add_column("challenge_engine_nodes", sa.Column("profile_id", sa.Integer(), sa.ForeignKey("engine_profiles.id"), nullable=True))
    op.add_column("attempts", sa.Column("engine_profile_id", sa.Integer(), sa.ForeignKey("engine_profiles.id"), nullable=True))
    op.create_table(
        "challenge_move_evals",
        sa.Column("challenge_id", sa.Uuid(), sa.ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("fen", sa.String(128), primary_key=True),
        sa.Column("uci", sa.String(5), primary_key=True),
        sa.Column("profile_id", sa.Integer(), sa.ForeignKey("engine_profiles.id"), primary_key=True),
        sa.Column("best", sa.Boolean(), nullable=False),
        sa.Column("cp", sa.Integer(), nullable=False),
        sa.Column("mate", sa.Integer(), nullable=True),
    )
    op.create_index("challenge_move_evals_one_best", "challenge_move_evals", ["challenge_id", "fen", "profile_id"],
                    unique=True, postgresql_where=sa.text("best"))
    op.add_column("line_progress", sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index("line_progress_respondent", "line_progress", ["respondent_id"])
    # Everything stored before 0014 came from the unpinned Debian Stockfish and grading v1.
    bind = op.get_bind()
    legacy = bind.execute(sa.text(
        "INSERT INTO engine_profiles (engine_id, search, grading_version) "
        "VALUES ('pre-0014 (unpinned)', CAST(:search AS jsonb), 1) RETURNING id"),
        {"search": json.dumps(LEGACY_SEARCH)}).scalar_one()
    bind.execute(sa.text("UPDATE challenge_engine_nodes SET profile_id = :id"), {"id": legacy})
    bind.execute(sa.text("UPDATE attempts SET engine_profile_id = :id WHERE played_line IS NOT NULL"), {"id": legacy})


def downgrade():
    op.drop_index("line_progress_respondent", table_name="line_progress")
    op.drop_column("line_progress", "updated_at")
    op.drop_table("challenge_move_evals")
    op.drop_column("attempts", "engine_profile_id")
    op.drop_column("challenge_engine_nodes", "profile_id")
    op.drop_table("engine_profiles")
