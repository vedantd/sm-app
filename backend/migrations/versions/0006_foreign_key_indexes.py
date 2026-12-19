"""indexes for cascading and directly queried foreign keys

Revision ID: 0006
Revises: 0005
"""
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

# Without these, deleting a user, group, challenge or thread scans each referencing table.
INDEXES = (
    ("activity_actor", "activity", "actor_id"),
    ("activity_challenge", "activity", "challenge_id"),
    ("activity_share", "activity", "share_id"),
    ("activity_group", "activity", "group_id"),
    ("activity_thread", "activity", "thread_id"),
    ("activity_conversation", "activity", "conversation_id"),
    ("deliveries_thread", "deliveries", "thread_id"),
    ("deliveries_attempt", "deliveries", "attempt_id"),
    ("share_eligibility_user", "share_eligibility", "user_id"),
    ("thread_reactions_user", "thread_reactions", "user_id"),
    ("thread_mutes_user", "thread_mutes", "user_id"),
    ("group_memberships_invited_by", "group_memberships", "invited_by"),
    ("group_invites_created_by", "group_invites", "created_by"),
    ("auth_flows_bound_user", "auth_flows", "bound_user_id"),
    ("position_threads_recipient", "position_threads", "recipient_id"),
)


def upgrade():
    # CONCURRENTLY cannot run inside a transaction; it avoids blocking writes on live tables.
    with op.get_context().autocommit_block():
        for name, table, column in INDEXES:
            op.create_index(name, table, [column], postgresql_concurrently=True, if_not_exists=True)


def downgrade():
    with op.get_context().autocommit_block():
        for name, table, _ in INDEXES:
            op.drop_index(name, table_name=table, postgresql_concurrently=True, if_exists=True)
