"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import { readGame } from "@/lib/chess-utils";
import type { Challenge } from "@/lib/mock-data";
import { ChessBoard } from "./ChessBoard";
import { Flow } from "./Flow";
import { Timeline } from "./Timeline";

export function Replay({
  back,
  heading,
  children,
  challenge: c,
  viewer,
  initial,
}: {
  back: string;
  heading: ReactNode;
  children: ReactNode;
  challenge: Challenge;
  viewer: string;
  initial?: string;
}) {
  const game = useMemo(() => readGame(c.gamePgn), [c.gamePgn]);
  const line = useMemo(() => game.moves.slice(c.plyIndex), [game, c.plyIndex]);
  const [index, setIndex] = useState(c.plyIndex);
  const [flip, setFlip] = useState(false);
  const [player, setPlayer] = useState(initial || "");
  const reply = c.replies.find((r) => r.playerId === player);
  const replyMove = reply ? new Chess(c.fen).move(reply.san) : null;
  const m = game.moves[index],
    last = index === game.moves.length - 1;
  const start = player === "start";
  const caption = start
    ? "Shared position"
    : reply
      ? "From the shared position"
      : last
        ? (game.checkmate ? "Checkmate" : "Final position") +
          " · " +
          game.result
        : "Original game";
  const orientation = flip ? (c.sideToMove === "w" ? "b" : "w") : c.sideToMove;
  return (
    <Flow
      back={back}
      heading={
        <>
          {heading}
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="eyebrow">{caption}</p>
              <p className="text-xl font-extrabold">
                {start
                  ? (c.sideToMove === "w" ? "White" : "Black") + " to move"
                  : reply
                    ? reply.san
                    : m.label}
              </p>
            </div>
            <button className="chip" onClick={() => setFlip(!flip)}>
              Flip ↕
            </button>
          </div>
        </>
      }
      board={
        <ChessBoard
          fen={start ? c.fen : replyMove?.after || m.after}
          orientation={orientation}
          highlightLast={start ? undefined : replyMove || m}
        />
      }
    >
      <div className="flex flex-wrap gap-2">
        <button
          className="chip"
          aria-pressed={start}
          onClick={() => setPlayer("start")}
        >
          Position
        </button>
        <button
          className="chip"
          aria-pressed={!reply && !start}
          onClick={() => {
            setPlayer("");
            setIndex(c.plyIndex);
          }}
        >
          Original · {c.answerSan}
        </button>
        {c.replies.map((r) => (
          <button
            key={r.playerId}
            className="chip"
            aria-pressed={reply === r}
            onClick={() => setPlayer(r.playerId)}
          >
            {r.playerId === viewer ? "You" : r.handle} · {r.san}
          </button>
        ))}
      </div>
      {start ? (
        <p className="sub">Choose a move to compare positions.</p>
      ) : reply ? (
        <p className="sub">
          This is one friend’s line. Choose Original to replay the real game.
        </p>
      ) : (
        <Timeline current={index} moves={line} onChange={setIndex} />
      )}
      {c.sourceUrl && (
        <a
          href={c.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="text-center font-bold underline"
        >
          Open original game <span aria-hidden>↗</span>
        </a>
      )}
      {children}
    </Flow>
  );
}
