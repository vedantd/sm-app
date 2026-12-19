"""Normalized persistence. No session, solution, or provider credential is exposed by ORM serialization."""
from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    Integer, String, Text, UniqueConstraint, Uuid, func, text,
)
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


class Draft(Base):
    __tablename__ = "drafts"
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    game_id: Mapped[UUID] = mapped_column(Uuid)
    ply_index: Mapped[int] = mapped_column(Integer)
    question: Mapped[str] = mapped_column(String(80))
    note: Mapped[str] = mapped_column(String(240))
    include_link: Mapped[bool] = mapped_column(Boolean)
    revision: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (ForeignKeyConstraint(["game_id", "user_id"], ["imported_games.id", "imported_games.owner_id"], ondelete="CASCADE"),)


class Challenge(Base, Timestamped):
    __tablename__ = "challenges"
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
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (ForeignKeyConstraint(["game_id", "owner_id"], ["imported_games.id", "imported_games.owner_id"], ondelete="CASCADE"),)


class Share(Base, Timestamped):
    # This tranche only creates link shares. Migration for direct/group adds audience keys.
    __tablename__ = "challenge_shares"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(8), default="link")
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint("id", "challenge_id"),
        CheckConstraint("kind = 'link'", name="link_only_initial"),
        Index("active_public_link", "challenge_id", unique=True, postgresql_where=text("revoked_at IS NULL AND kind = 'link'")),
    )


class Attempt(Base, Timestamped):
    __tablename__ = "attempts"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"))
    respondent_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    uci: Mapped[str] = mapped_column(String(5))
    san: Mapped[str] = mapped_column(String(20))
    author_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("challenge_id", "respondent_id"), UniqueConstraint("id", "challenge_id", "respondent_id"))


class Delivery(Base, Timestamped):
    __tablename__ = "deliveries"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    share_id: Mapped[UUID] = mapped_column(Uuid)
    challenge_id: Mapped[UUID] = mapped_column(Uuid)
    recipient_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    attempt_id: Mapped[UUID | None] = mapped_column(Uuid)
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
    challenge_id: Mapped[UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"))
    attempt_id: Mapped[UUID] = mapped_column(ForeignKey("attempts.id", ondelete="CASCADE"), unique=True)
    kind: Mapped[str] = mapped_column(String(24), default="move")
    event_key: Mapped[str] = mapped_column(String(100))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("recipient_id", "event_key"),)
