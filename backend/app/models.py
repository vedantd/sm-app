"""Normalized persistence. No session, solution, or provider credential is exposed by ORM serialization."""
from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    Integer, String, Text, UniqueConstraint, Uuid, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Timestamped:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base, Timestamped):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    handle: Mapped[str | None] = mapped_column(String(18), unique=True)
    status: Mapped[str] = mapped_column(String(10), default="active")
    guest: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    public_profile: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (
        CheckConstraint("handle IS NULL OR handle ~ '^[a-z0-9_]{3,18}$'", name="handle_format"),
        CheckConstraint("status IN ('active','deleting')", name="user_status"),
    )


class Identity(Base, Timestamped):
    __tablename__ = "oauth_identities"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    issuer: Mapped[str] = mapped_column(String(200))
    subject: Mapped[str] = mapped_column(String(255))
    __table_args__ = (UniqueConstraint("issuer", "subject"),)


class AuthFlow(Base, Timestamped):
    __tablename__ = "auth_flows"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    flow_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    state_hash: Mapped[str] = mapped_column(String(64), unique=True)
    nonce: Mapped[str] = mapped_column(String(64))
    pkce_verifier: Mapped[str] = mapped_column(String(128))
    next_path: Mapped[str] = mapped_column(String(500))
    purpose: Mapped[str] = mapped_column(String(12), default="signin", server_default="signin")
    bound_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id",ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Session(Base, Timestamped):
    __tablename__ = "sessions"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    auth_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ChessHandle(Base):
    __tablename__ = "chess_handles"
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    provider: Mapped[str] = mapped_column(String(12), primary_key=True)
    username: Mapped[str] = mapped_column(String(50))
    moment_sync_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    moment_sync_version: Mapped[int | None] = mapped_column(Integer)
    moment_fetch_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    moment_archive_before: Mapped[int | None] = mapped_column(BigInteger)
    moment_archive_done: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    moment_priority: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    moment_lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    moment_failures: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    __table_args__ = (CheckConstraint("provider IN ('chesscom','lichess')", name="handle_provider"),)


class Game(Base, Timestamped):
    __tablename__ = "imported_games"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(12))
    external_key: Mapped[str | None] = mapped_column(String(100))
    canonical_url: Mapped[str | None] = mapped_column(String(250))
    imported_for: Mapped[str] = mapped_column(String(50))
    selected_side: Mapped[str] = mapped_column(String(1))
    raw_pgn: Mapped[str] = mapped_column(Text)
    replay_pgn: Mapped[str] = mapped_column(Text)
    pgn_hash: Mapped[str] = mapped_column(String(64))
    white_name: Mapped[str] = mapped_column(String(100))
    black_name: Mapped[str] = mapped_column(String(100))
    result: Mapped[str] = mapped_column(String(7))
    time_control: Mapped[str | None] = mapped_column(String(64))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_verified: Mapped[bool] = mapped_column(Boolean)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint("id", "owner_id"),
        Index("unique_provider_game", "owner_id", "provider", "external_key", "selected_side", unique=True,
              postgresql_where=text("external_key IS NOT NULL")),
        Index("unique_manual_game", "owner_id", "pgn_hash", "selected_side", unique=True,
              postgresql_where=text("external_key IS NULL")),
        CheckConstraint("selected_side IN ('w','b')", name="game_side"),
        CheckConstraint("result IN ('1-0','0-1','1/2-1/2')", name="finished_result"),
    )


class GameMomentScan(Base):
    """Owner-private, versioned results; empty results are cached too."""
    __tablename__ = "game_moment_scans"
    game_id: Mapped[UUID] = mapped_column(ForeignKey("imported_games.id", ondelete="CASCADE"), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    scanned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    suggestions: Mapped[list] = mapped_column(JSONB)


class Draft(Base):
    __tablename__ = "drafts"
    challenge_mode: Mapped[str] = mapped_column(String(12), default="move", server_default="move")
    intended_line: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    game_id: Mapped[UUID] = mapped_column(Uuid)
    ply_index: Mapped[int] = mapped_column(Integer)
    question: Mapped[str] = mapped_column(String(80))
    note: Mapped[str] = mapped_column(String(240))
    include_link: Mapped[bool] = mapped_column(Boolean)
    revision: Mapped[int] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (ForeignKeyConstraint(["game_id", "user_id"], ["imported_games.id", "imported_games.owner_id"], ondelete="CASCADE"),
                      CheckConstraint("challenge_mode IN ('move','engine')", name="drafts_challenge_mode"))


class Challenge(Base, Timestamped):
    __tablename__ = "challenges"
    challenge_mode: Mapped[str] = mapped_column(String(12), default="move", server_default="move")
    intended_line: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    game_id: Mapped[UUID] = mapped_column(Uuid)
    ply_index: Mapped[int] = mapped_column(Integer)
    fen: Mapped[str] = mapped_column(String(128))
    side_to_move: Mapped[str] = mapped_column(String(1))
    move_number: Mapped[int] = mapped_column(Integer)
    answer_uci: Mapped[str] = mapped_column(String(5))
    answer_san: Mapped[str] = mapped_column(String(20))
    question: Mapped[str] = mapped_column(String(80))
    private_note: Mapped[str] = mapped_column(String(240))
    include_source_link: Mapped[bool] = mapped_column(Boolean)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    listed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    public_collection: Mapped[str | None] = mapped_column(String(48))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (ForeignKeyConstraint(["game_id", "owner_id"], ["imported_games.id", "imported_games.owner_id"], ondelete="CASCADE"),
                      Index("listed_challenges_recent", "listed_at", "id", postgresql_where=text("listed_at IS NOT NULL")),
                      CheckConstraint("challenge_mode IN ('move','engine')", name="challenges_challenge_mode"))


class Share(Base, Timestamped):
    __tablename__ = "challenge_shares"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(8), default="link")
    target_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    group_id: Mapped[UUID | None] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    link_key: Mapped[str] = mapped_column(String(100), default="default", server_default="default")
    link_label: Mapped[str | None] = mapped_column(String(40))
    __table_args__ = (
        UniqueConstraint("id", "challenge_id"),
        CheckConstraint("(kind = 'link' AND target_user_id IS NULL AND group_id IS NULL) OR (kind = 'direct' AND target_user_id IS NOT NULL AND group_id IS NULL) OR (kind = 'group' AND target_user_id IS NULL AND group_id IS NOT NULL)", name="share_audience"),
        Index("active_direct_share", "challenge_id", "target_user_id", unique=True, postgresql_where=text("revoked_at IS NULL AND kind = 'direct'")),
        Index("active_group_share", "challenge_id", "group_id", unique=True, postgresql_where=text("revoked_at IS NULL AND kind = 'group'")),
        Index("active_challenge_link", "challenge_id", "link_key", unique=True, postgresql_where=text("revoked_at IS NULL AND kind = 'link'")),
    )


class Attempt(Base, Timestamped):
    __tablename__ = "attempts"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"))
    respondent_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    uci: Mapped[str] = mapped_column(String(5))
    san: Mapped[str] = mapped_column(String(20))
    played_line: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    line_complete: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    reasoning: Mapped[str | None] = mapped_column(String(240), nullable=True)
    author_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    public_attempt: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    engine_profile_id: Mapped[int | None] = mapped_column(ForeignKey("engine_profiles.id"), nullable=True)
    __table_args__ = (UniqueConstraint("challenge_id", "respondent_id"), UniqueConstraint("id", "challenge_id", "respondent_id"))


class LineProgress(Base):
    __tablename__ = "line_progress"
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True)
    respondent_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    moves: Mapped[list] = mapped_column(JSONB, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (Index("line_progress_respondent", "respondent_id"),)


class EngineProfile(Base):
    """Exactly which engine, search settings and grading rules produced a stored result."""
    __tablename__ = "engine_profiles"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    engine_id: Mapped[str] = mapped_column(String(80))
    search: Mapped[dict] = mapped_column(JSONB)
    grading_version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (UniqueConstraint("engine_id", "search", "grading_version"),)


class ChallengeEngineNode(Base):
    """The canonical engine defense from a position. Never rewritten once stored."""
    __tablename__ = "challenge_engine_nodes"
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True)
    fen: Mapped[str] = mapped_column(String(128), primary_key=True)
    analysis: Mapped[dict] = mapped_column(JSONB)
    profile_id: Mapped[int | None] = mapped_column(ForeignKey("engine_profiles.id"), nullable=True)


class ChallengeMoveEval(Base):
    """Mover-relative scores of moves searched from the same root under one profile."""
    __tablename__ = "challenge_move_evals"
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True)
    fen: Mapped[str] = mapped_column(String(128), primary_key=True)
    uci: Mapped[str] = mapped_column(String(5), primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("engine_profiles.id"), primary_key=True)
    best: Mapped[bool] = mapped_column(Boolean)
    cp: Mapped[int] = mapped_column(Integer)
    mate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    __table_args__ = (Index("challenge_move_evals_one_best", "challenge_id", "fen", "profile_id", unique=True,
                            postgresql_where=text("best")),)


class Delivery(Base, Timestamped):
    __tablename__ = "deliveries"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    share_id: Mapped[UUID] = mapped_column(Uuid)
    challenge_id: Mapped[UUID] = mapped_column(Uuid)
    recipient_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    attempt_id: Mapped[UUID | None] = mapped_column(Uuid)
    thread_id: Mapped[UUID | None] = mapped_column(ForeignKey("position_threads.id", ondelete="CASCADE"))
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint("share_id", "recipient_id"),
        ForeignKeyConstraint(["share_id", "challenge_id"], ["challenge_shares.id", "challenge_shares.challenge_id"], ondelete="CASCADE"),
        ForeignKeyConstraint(["attempt_id", "challenge_id", "recipient_id"], ["attempts.id", "attempts.challenge_id", "attempts.respondent_id"], ondelete="CASCADE"),
        CheckConstraint("(attempt_id IS NULL) = (posted_at IS NULL)", name="posted_attempt"),
        Index("deliveries_challenge_recipient", "challenge_id", "recipient_id"),
    )


class Idempotency(Base, Timestamped):
    __tablename__ = "idempotency_keys"
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    operation: Mapped[str] = mapped_column(String(40))
    request_hash: Mapped[str] = mapped_column(String(64))
    result_resource_id: Mapped[UUID] = mapped_column(Uuid)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class Activity(Base, Timestamped):
    __tablename__ = "activity"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    recipient_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    challenge_id: Mapped[UUID | None] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"))
    attempt_id: Mapped[UUID | None] = mapped_column(ForeignKey("attempts.id", ondelete="CASCADE"), unique=True)
    share_id: Mapped[UUID | None] = mapped_column(ForeignKey("challenge_shares.id", ondelete="CASCADE"))
    group_id: Mapped[UUID | None] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"))
    thread_id: Mapped[UUID | None] = mapped_column(ForeignKey("position_threads.id", ondelete="CASCADE"))
    request_id: Mapped[UUID | None] = mapped_column(Uuid)
    conversation_id: Mapped[UUID | None] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(24), default="move")
    event_key: Mapped[str] = mapped_column(String(100))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("recipient_id", "event_key"),)


class Preference(Base):
    __tablename__ = "user_preferences"
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    activity: Mapped[bool] = mapped_column(Boolean, default=True)
    invites: Mapped[bool] = mapped_column(Boolean, default=True)
    discussions: Mapped[bool] = mapped_column(Boolean, default=True)
    moments: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    moment_alerted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Friendship(Base, Timestamped):
    __tablename__ = "friendships"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    requester_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    addressee_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    user_low: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    user_high: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(12))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint("user_low", "user_high"), CheckConstraint("user_low < user_high AND ((requester_id = user_low AND addressee_id = user_high) OR (requester_id = user_high AND addressee_id = user_low))", name="friend_pair"),
                      CheckConstraint("status IN ('pending','accepted','declined','cancelled')", name="friend_state"))


class Follow(Base, Timestamped):
    __tablename__ = "follows"
    follower_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    followed_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    __table_args__ = (CheckConstraint("follower_id <> followed_id", name="no_self_follow"),)


class Block(Base, Timestamped):
    __tablename__ = "blocks"
    blocker_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    blocked_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    __table_args__ = (CheckConstraint("blocker_id <> blocked_id", name="no_self_block"),)


class Group(Base, Timestamped):
    __tablename__ = "groups"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(48))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Membership(Base, Timestamped):
    __tablename__ = "group_memberships"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    group_id: Mapped[UUID] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    state: Mapped[str] = mapped_column(String(12))
    request_kind: Mapped[str | None] = mapped_column(String(12))
    invited_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolution: Mapped[str | None] = mapped_column(String(12))
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    muted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index("active_group_membership", "group_id", "user_id", unique=True, postgresql_where=text("state <> 'left'")),
                      UniqueConstraint("id", "group_id", "user_id"),
                      CheckConstraint("state IN ('invited','requested','active','left')", name="membership_state"))


class GroupInvite(Base, Timestamped):
    __tablename__ = "group_invites"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    group_id: Mapped[UUID] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index("active_group_invite", "group_id", unique=True, postgresql_where=text("revoked_at IS NULL")),)


class Eligibility(Base):
    __tablename__ = "share_eligibility"
    share_id: Mapped[UUID] = mapped_column(ForeignKey("challenge_shares.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    membership_id: Mapped[UUID | None] = mapped_column(ForeignKey("group_memberships.id", ondelete="CASCADE"))


class Conversation(Base, Timestamped):
    __tablename__ = "conversations"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    kind: Mapped[str] = mapped_column(String(8))
    user_low: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    user_high: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    group_id: Mapped[UUID | None] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), unique=True)
    __table_args__ = (UniqueConstraint("user_low","user_high"), CheckConstraint(
        "(kind='group' AND group_id IS NOT NULL AND user_low IS NULL AND user_high IS NULL) OR (kind='personal' AND group_id IS NULL AND user_low IS NOT NULL AND user_high IS NOT NULL AND user_low < user_high)", name="conversation_kind"),)


class PositionThread(Base, Timestamped):
    __tablename__ = "position_threads"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    share_id: Mapped[UUID] = mapped_column(ForeignKey("challenge_shares.id", ondelete="CASCADE"), index=True)
    conversation_id: Mapped[UUID] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    recipient_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    __table_args__ = (
        Index("group_share_thread", "share_id", unique=True, postgresql_where=text("recipient_id IS NULL")),
        Index("personal_share_thread", "share_id", "recipient_id", unique=True, postgresql_where=text("recipient_id IS NOT NULL")),
        UniqueConstraint("id","conversation_id"),
    )


class Message(Base, Timestamped):
    __tablename__ = "messages"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    conversation_id: Mapped[UUID] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    thread_id: Mapped[UUID | None] = mapped_column(Uuid, index=True)
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    body: Mapped[str] = mapped_column(String(500))
    __table_args__ = (ForeignKeyConstraint(["thread_id","conversation_id"], ["position_threads.id","position_threads.conversation_id"], ondelete="CASCADE"),)


class Reaction(Base, Timestamped):
    __tablename__ = "thread_reactions"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    thread_id: Mapped[UUID] = mapped_column(ForeignKey("position_threads.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    emoji: Mapped[str] = mapped_column(String(12))
    __table_args__ = (UniqueConstraint("thread_id","user_id","emoji"),)


class PushSubscription(Base, Timestamped):
    __tablename__ = "push_subscriptions"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(String(1024), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    label: Mapped[str | None] = mapped_column(String(60))
    platform: Mapped[str | None] = mapped_column(String(12))
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ThreadMute(Base, Timestamped):
    __tablename__ = "thread_mutes"
    thread_id: Mapped[UUID] = mapped_column(ForeignKey("position_threads.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class Report(Base, Timestamped):
    __tablename__ = "reports"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    reporter_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    subject_type: Mapped[str] = mapped_column(String(30))
    subject_id: Mapped[UUID] = mapped_column(Uuid)
    reason: Mapped[str] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(12), default="open")


class RateBucket(Base):
    __tablename__ = "rate_limit_buckets"
    principal: Mapped[str] = mapped_column(String(64), primary_key=True)
    action: Mapped[str] = mapped_column(String(32), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=1)

class ShareStat(Base):
    """Daily public-link funnel counters. Aggregates only: no visitor, IP, or device is stored."""
    __tablename__ = "share_stats"
    share_id: Mapped[UUID] = mapped_column(ForeignKey("challenge_shares.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    source: Mapped[str] = mapped_column(String(8), primary_key=True, default="")
    opens: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    picks: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    signins: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    accepted: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    played: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class ProjectionRevision(Base):
    """Single beta invalidation clock (not a data or authorization cache)."""
    __tablename__ = "projection_revision"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(BigInteger, nullable=False)
    __table_args__ = (CheckConstraint("id = 1", name="projection_singleton"),)

# Composite access-path indexes for ordered projections and account deletion.
Index("games_owner_created", Game.owner_id, Game.created_at.desc(), Game.id.desc())
Index("challenges_owner_created", Challenge.owner_id, Challenge.created_at.desc(), Challenge.id.desc())
Index("deliveries_recipient_created", Delivery.recipient_id, Delivery.created_at.desc())
Index("activity_recipient_created", Activity.recipient_id, Activity.created_at.desc())
Index("activity_request", Activity.request_id)
Index("messages_conversation_created", Message.conversation_id, Message.created_at.desc())
Index("messages_thread_created", Message.thread_id, Message.created_at.desc())
Index("conversations_user_high", Conversation.user_high)
Index("shares_group", Share.group_id)
Index("shares_target", Share.target_user_id)
Index("attempts_respondent", Attempt.respondent_id)
Index("rate_buckets_window", RateBucket.window_start)
# Foreign keys that cascade on delete or are filtered on directly.
Index("activity_actor", Activity.actor_id)
Index("activity_challenge", Activity.challenge_id)
Index("activity_share", Activity.share_id)
Index("activity_group", Activity.group_id)
Index("activity_thread", Activity.thread_id)
Index("activity_conversation", Activity.conversation_id)
Index("deliveries_thread", Delivery.thread_id)
Index("deliveries_attempt", Delivery.attempt_id)
Index("share_eligibility_user", Eligibility.user_id)
Index("thread_reactions_user", Reaction.user_id)
Index("thread_mutes_user", ThreadMute.user_id)
Index("group_memberships_invited_by", Membership.invited_by)
Index("group_invites_created_by", GroupInvite.created_by)
Index("auth_flows_bound_user", AuthFlow.bound_user_id)
Index("position_threads_recipient", PositionThread.recipient_id)


class PuzzleAttempt(Base, Timestamped):
    """Separate from personal game shares and their social/profile metrics."""
    __tablename__ = "puzzle_attempts"
    puzzle_id: Mapped[str] = mapped_column(String(5), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    uci: Mapped[str] = mapped_column(String(5))
    san: Mapped[str] = mapped_column(String(20))
