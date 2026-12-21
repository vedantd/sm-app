"""Explicit read projections; the preview type cannot contain the answer."""
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BoardView(DTO):
    owner: UUID
    question: str
    fen: str
    sideToMove: Literal["w", "b"]
    moveNumber: int
    challengeMode: Literal["move", "engine"] = "move"


class PreviewView(BoardView):
    state: Literal["preview"]
    token: UUID
    shareId: UUID
    creator: str
    audience: str
    accepted: bool
    alreadyPlayed: Literal[False]
    available: bool


class OwnerView(BoardView):
    state: Literal["owner"]
    id: UUID
    answerUci: str
    answerSan: str
    gamePgn: str
    plyIndex: int
    note: str
    intendedLine: list[str] = Field(default_factory=list)
    closed: bool
    sourceUrl: str | None = None


class LineMove(DTO):
    uci: str
    san: str
    by: Literal["player", "engine"]
    grade: Literal["strong", "inaccuracy", "mistake"] | None = None
    bestCp: int | None = None
    playedCp: int | None = None
    bestMate: int | None = None
    playedMate: int | None = None
    preferred: bool | None = None
    profile: int | None = None
    v: int | None = None


class AttemptView(DTO):
    id: UUID
    playerId: UUID
    player: str
    uci: str
    san: str
    sameMove: bool
    at: int
    read: bool
    line: list[LineMove] | None = None
    lineComplete: bool | None = None
    reasoning: str | None = None


class RevealView(BoardView):
    state: Literal["reveal"]
    id: UUID
    token: UUID
    shareId: UUID
    creator: str
    audience: str
    accepted: bool
    alreadyPlayed: Literal[True]
    available: bool
    answerUci: str
    answerSan: str
    gamePgn: str
    plyIndex: int
    note: str
    intendedLine: list[str] = Field(default_factory=list)
    closed: bool
    sourceUrl: str | None = None
    attemptId: UUID
    replies: list[AttemptView]


ShareView = Annotated[PreviewView | RevealView | OwnerView, Field(discriminator="state")]


class AcceptResult(DTO):
    deliveryId: UUID
    share: Annotated[PreviewView | RevealView, Field(discriminator="state")]


class SubmitResult(DTO):
    attemptId: UUID
    share: RevealView


class PublishResult(DTO):
    id: UUID
    challenge: OwnerView
