"use client";
import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { ChessBoard } from "@/components/ChessBoard";
import { Feedback, Flow, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { Timeline } from "@/components/Timeline";
import { readGame } from "@/lib/chess-utils";
import { mockGames, type Game } from "@/lib/mock-data";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { tagStyle } from "@/lib/moments";
import { useMoments } from "@/lib/use-moments";

export default function Page({
  params,
}: {
  params: Promise<{ gameId: string }>;
}) {
  const { gameId } = use(params);
  const { games, draft } = useApp();
  const game = [...games, ...(v1Mode ? [] : mockGames), draft?.game].find(
    (g) => g?.id === gameId,
  );
  if (!game)
    return (
      <Notice title="Game unavailable" action="Find another game" href="/games">
        {v1Mode ? "Try opening a game from your library." : "Imports are saved in the tab where you opened the game."}
      </Notice>
    );
  return <Picker key={game.id} game={game} />;
}
function Picker({ game }: { game: Game }) {
  const { draft, save } = useApp(),
    router = useRouter();
  const previous = draft?.game.id === game.id ? draft : null;
  const side = game.side === "white" ? "w" : "b";
  const { moves } = useMemo(() => readGame(game.pgn), [game.pgn]);
  const own = useMemo(
    () => moves.filter((m) => m.color === side),
    [moves, side],
  );
  const [index, setIndex] = useState(previous?.plyIndex ?? own[0]?.index ?? 0);
  const [after, setAfter] = useState(false),
    [mine, setMine] = useState(true),
    [flip, setFlip] = useState(false);
  const [error, setError] = useState("");
  const { progress, result, failed } = useMoments(game.id + game.pgn, moves, side);
  const suggestions = useMemo(() => result?.suggestions ?? [], [result]);
  const marks = useMemo(
    () =>
      Object.fromEntries(
        suggestions.map((s) => [s.index, tagStyle[s.tag].color]),
      ),
    [suggestions],
  );
  const m = moves[index];
  if (!own.length)
    return (
      <Notice
        title="No moves on your side"
        href="/games"
        action="Back to games"
      >
        Choose a game where you made at least one move.
      </Notice>
    );
  function select(i: number) {
    setIndex(i);
    setAfter(false);
  }
  function usePosition() {
    const picked = suggestions.find((s) => s.index === index);
    const same = previous?.plyIndex === index;
    try {
      save({
        draft: {
          game,
          plyIndex: index,
          question: (same && previous?.question) || picked?.question || "",
          note: (same && previous?.note) || picked?.note || "",
          includeLink: previous?.includeLink ?? false,
          gameEval: result?.gameEval,
          suggested: picked && { question: picked.question, note: picked.note },
        },
      });
      router.push("/create/question");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <Flow
      back="/games"
      heading={
        <>
          <div>
            <p className="eyebrow">
              You vs {game.opponent} · {game.side}
            </p>
            <h1 className="title !text-3xl">
              Pick a <em>position.</em>
            </h1>
          </div>
          <div className="flex justify-between gap-1">
            <button
              className="chip"
              aria-pressed={!after}
              onClick={() => setAfter(false)}
            >
              Before
            </button>
            <button
              className="chip"
              aria-pressed={after}
              onClick={() => setAfter(true)}
            >
              After {m.san}
            </button>
            <button
              className="chip"
              onClick={() => setFlip(!flip)}
              aria-label="Flip board"
            >
              Flip ↕
            </button>
          </div>
        </>
      }
      board={
        <ChessBoard
          fen={after ? m.after : m.before}
          orientation={flip ? (side === "w" ? "b" : "w") : side}
          highlightLast={after ? m : moves[index - 1]}
        />
      }
    >
      <section className="suggestions" aria-label="Suggested moments">
        <p className="eyebrow">
          {failed
            ? "Choose any move. Automatic suggestions unavailable."
            : result
            ? suggestions.length
              ? "Worth sharing"
              : "Nothing stood out. Pick any move."
            : "Finding good positions" +
              (progress
                ? ` · ${Math.round((progress[0] / progress[1]) * 100)}%`
                : "…")}
        </p>
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button
                key={s.index}
                className="chip suggestion-chip"
                aria-pressed={index === s.index}
                onClick={() => select(s.index)}
              >
                <span
                  className="suggestion-glyph"
                  style={{ background: tagStyle[s.tag].color }}
                  aria-hidden
                >
                  {tagStyle[s.tag].glyph}
                </span>
                {tagStyle[s.tag].label} · {moves[s.index].label}
              </button>
            ))}
          </div>
        )}
        {suggestions.find((s) => s.index === index) && (
          <p className="sub">
            “{suggestions.find((s) => s.index === index)!.question}”
          </p>
        )}
      </section>
      <div>
        <div className="flex items-center justify-between">
          <p className="eyebrow">
            {after ? "After" : "Before"} {m.label}
          </p>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input
              className="size-4 accent-ink"
              type="checkbox"
              checked={mine}
              onChange={() => {
                if (!mine && m.color !== side)
                  select(
                    (own.find((x) => x.index > index) ?? own[own.length - 1])
                      .index,
                  );
                setMine(!mine);
              }}
            />
            My moves only
          </label>
        </div>
        <Timeline
          moves={mine ? own : moves}
          shown={moves}
          marks={marks}
          current={index}
          onChange={select}
        />
      </div>
      <p className="sub">
        {m.color === side ? (
          <>
            Friends play {game.side} from just before <strong>{m.label}</strong>
            .
          </>
        ) : (
          "That’s your opponent’s turn. Select one of your moves to share."
        )}
      </p>
      <Feedback error={error} />
      <Button disabled={m.color !== side} onClick={usePosition}>
        Use this position
      </Button>
    </Flow>
  );
}
