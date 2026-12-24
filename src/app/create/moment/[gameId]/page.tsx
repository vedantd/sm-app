"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QuickHighlight } from "@/components/QuickHighlight";
import { Button } from "@/components/Button";
import { ChessBoard } from "@/components/ChessBoard";
import { LiveEvalBar } from "@/components/LiveEvalBar";
import { Feedback, Flow, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { Timeline } from "@/components/Timeline";
import { readGame } from "@/lib/chess-utils";
import { mockGames, type Game } from "@/lib/mock-data";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { tagStyle, whyShare } from "@/lib/moments";
import { momentPresentation } from "@/lib/moment-presentation";
import { momentRecommendationCache } from "@/lib/moment-recommendation-cache";
import { useRecommendedMoments } from "@/lib/use-recommended-moments";
import { useMoments } from "@/lib/use-moments";
import { formatScore, whiteScore } from "@/lib/grading";

export default function Page({
  params, searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ ply?: string | string[]; highlight?: string }>;
}) {
  const { gameId } = use(params);
  const { ply, highlight } = use(searchParams);
  const requested = typeof ply === "string" && /^\d+$/.test(ply) ? Number(ply) : undefined;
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
  if (v1Mode && highlight === "1" && requested !== undefined) return <QuickHighlight key={game.id + ":" + requested} game={game} index={requested}/>;
  return <Picker key={game.id + ":" + (requested ?? "")} game={game} requested={requested} />;
}
function Picker({ game, requested }: { game: Game; requested?: number }) {
  const { draft, save, user } = useApp(),
    router = useRouter();
  const previous = draft?.game.id === game.id ? draft : null;
  const side = game.side === "white" ? "w" : "b";
  const { moves } = useMemo(() => readGame(game.pgn, game.momentClockBoosts), [game.pgn, game.momentClockBoosts]);
  const replayPositions = useMemo(() => [moves[0].before, ...moves.map(m => m.after)], [moves]);
  const own = useMemo(
    () => moves.filter((m) => m.color === side),
    [moves, side],
  );
  const [index, setIndex] = useState(own.some(m => m.index === requested) ? requested! : (own.some(m=>m.index===previous?.plyIndex) ? previous!.plyIndex : own[0]?.index ?? 0));
  const [after, setAfter] = useState(false),
    [mine, setMine] = useState(true),
    [flip, setFlip] = useState(false);
  const [error, setError] = useState("");
  const [saving,setSaving]=useState(false);
  const selecting=useRef(false);
  const eligible = game.result !== "LOST";
  const cached = useRecommendedMoments(eligible ? user?.id : undefined, game.id);
  const fromServer = !eligible || cached.result?.ready === true;
  const { progress, result, failed } = useMoments((user?.id ?? "") + ":" + side + ":" + game.id + game.pgn + JSON.stringify(game.momentClockBoosts ?? []), moves, side, !cached.loading && !fromServer);
  const suggestions = (!eligible ? [] : fromServer ? cached.result?.moments ?? [] : result?.suggestions ?? [])
    .filter(s => moves[s.index]?.color === side && !momentRecommendationCache.isConsumed(user?.id ?? "",game.id,s.index));
  const ready = fromServer || !!result;
  const marks=Object.fromEntries(suggestions.map(s=>[s.index,tagStyle[s.tag].color]));
  const [openAny,setOpenAny]=useState<boolean | null>(null);
  const unavailable=failed || (!fromServer && !!result?.verificationFailed);
  const anyMove=openAny ?? (unavailable || (ready && !suggestions.length));
  const m=moves[index];
  const strip=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const rail=strip.current,active=rail?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if(rail&&active)rail.scrollLeft=active.offsetLeft-rail.offsetLeft-(rail.clientWidth-active.offsetWidth)/2;
  },[index]);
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
    if(selecting.current)return;
    setIndex(i);
    setAfter(false);
  }
  async function choosePosition() {
    if(selecting.current)return;
    selecting.current=true;setSaving(true);setError("");
    try {
      const picked = suggestions.find((s) => s.index === index);
      const same = previous?.plyIndex === index;
      await save({
        draft: {
          game,
          plyIndex: index,
          question: (same && previous?.question) || picked?.question || "",
          note: (same && previous?.note) || picked?.note || "",
          includeLink: previous?.includeLink ?? false,
          challengeMode: previous?.challengeMode,
          intendedLine: same ? previous?.intendedLine : [],
          gameEval: result?.gameEval,
          suggested: picked && { question: picked.question, note: picked.note },
        },
      });
      router.push("/create/question");
    } catch (e) {
      setError(errorMessage(e));
      selecting.current=false;setSaving(false);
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
        <div className="flex w-full items-stretch gap-1.5">
          <LiveEvalBar fen={after ? m.after : m.before} orientation={flip ? (side === "w" ? "b" : "w") : side} />
          <div className="min-w-0 flex-1">
            <ChessBoard
              fen={after ? m.after : m.before}
              orientation={flip ? (side === "w" ? "b" : "w") : side}
              highlightLast={after ? m : moves[index - 1]}
              replayPositions={replayPositions}
            />
          </div>
        </div>
      }
    >
      <section className="suggestions" aria-label="Suggested moments">
        <p className="eyebrow" role="status">
          {!eligible ? "Pick any move. Automatic highlights come from wins and draws." : unavailable
            ? "Automatic suggestions unavailable. Pick any move."
            : ready
            ? suggestions.length ? "Your highlights" : "No highlights yet. Pick any move."
            : progress?.stage === "confirming" ? "Checking the tactic with Stockfish…"
            : "Finding good positions" + (progress ? " · "+Math.round(progress.done/progress.total*100)+"%" : "…")}
        </p>
        {suggestions.map(s=>{
          const style=tagStyle[s.tag];
          const presentation=momentPresentation(s);
          return (
            <button key={s.index} className="moment-card" aria-pressed={index===s.index} onClick={()=>select(s.index)}>
              <span className="moment-card-head">
                <span className="suggestion-glyph" style={{background:style.color}} aria-hidden>{style.glyph}</span>
                <strong>{presentation.label}</strong>
                <span className="font-mono text-sm">{moves[s.index].label}</span>
              </span>
              <span className="moment-evidence">
                <span className="block mb-1">{presentation.description}</span>
                <span className="block mb-1">{whyShare(s)}</span>
                {s.bestSan && s.bestSan!==moves[s.index].san
                  ? `${s.bestSan} ${formatScore(whiteScore(s.best,moves[s.index].color))} was available · ${moves[s.index].san} ${formatScore(whiteScore(s.played,moves[s.index].color))}`
                  : `${moves[s.index].san} keeps ${formatScore(whiteScore(s.played,moves[s.index].color))}`}
                <span className="text-ink/50"> · Confirmed by Stockfish</span>
              </span>
              <span className="moment-prompt">“{s.question}”</span>
            </button>
          );
        })}
      </section>
      <div className="moment-scrubber" aria-label="Choose game position">
        <button className="chip" aria-label="Previous position" disabled={index<=own[0].index} onClick={()=>{const previous=[...own].reverse().find(x=>x.index<index);if(previous)select(previous.index);}}>←</button>
        <div ref={strip} className="moment-strip" role="group" aria-label="Your moves">
          {own.map(move=><button className="chip" key={move.index} aria-label={"Select "+move.label} aria-pressed={index===move.index} onClick={()=>select(move.index)}>{move.label}</button>)}
        </div>
        <button className="chip" aria-label="Next position" disabled={index>=own.at(-1)!.index} onClick={()=>{const next=own.find(x=>x.index>index);if(next)select(next.index);}}>→</button>
      </div>
      <details
        className="reveal-more"
        open={anyMove}
        onToggle={(e) => setOpenAny(e.currentTarget.open)}
      >
        <summary>Pick any move</summary>
        <div className="reveal-more-body">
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
      </details>
      <p className="sub">
        {m.color === side ? (
          <>
            Friends play {game.side} from just before <strong>{m.label}</strong>. They won’t see this move until they lock in their own.
          </>
        ) : (
          "That’s your opponent’s turn. Select one of your moves to share."
        )}
      </p>
      <Feedback error={error} />
      <Button disabled={saving || m.color !== side} onClick={() => void choosePosition()}>
        {saving ? "Saving position…" : "Use this position"}
      </Button>
    </Flow>
  );
}
