"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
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
import { confirmSuggestion, neutralPrompt, tagStyle, whyShare, type Suggestion } from "@/lib/moments";
import { useRecommendedMoments } from "@/lib/use-recommended-moments";
import { useMoments } from "@/lib/use-moments";
import { analyzePosition } from "@/lib/engine";
import { formatScore, whiteScore } from "@/lib/grading";
import type { PositionEval } from "@/lib/mock-data";

type Check = "checking" | "yes" | "no" | "failed";
const deep = new Map<string, Promise<PositionEval>>();
/** Full-depth analysis of a position, once per session. */
function deepCheck(fen: string) {
  let job = deep.get(fen);
  if (!job) {
    job = analyzePosition(fen, { includePv: true });
    deep.set(fen, job);
    job.catch(() => deep.delete(fen));
  }
  return job;
}

export default function Page({
  params, searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ ply?: string | string[] }>;
}) {
  const { gameId } = use(params);
  const { ply } = use(searchParams);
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
  return <Picker key={game.id + ":" + (requested ?? "")} game={game} requested={requested} />;
}
function Picker({ game, requested }: { game: Game; requested?: number }) {
  const { draft, save, user } = useApp(),
    router = useRouter();
  const previous = draft?.game.id === game.id ? draft : null;
  const side = game.side === "white" ? "w" : "b";
  const { moves } = useMemo(() => readGame(game.pgn, game.momentClockBoosts), [game.pgn, game.momentClockBoosts]);
  const own = useMemo(
    () => moves.filter((m) => m.color === side),
    [moves, side],
  );
  const [index, setIndex] = useState(own.some(m => m.index === requested) ? requested! : previous?.plyIndex ?? own[0]?.index ?? 0);
  const [after, setAfter] = useState(false),
    [mine, setMine] = useState(true),
    [flip, setFlip] = useState(false);
  const [error, setError] = useState("");
  const [saving,setSaving]=useState(false);
  const selecting=useRef(false);
  const cached = useRecommendedMoments(user?.id, game.id);
  const fromServer = cached.result?.ready === true;
  const { progress, result, failed } = useMoments(game.id + game.pgn + JSON.stringify(game.momentClockBoosts ?? []), moves, side, !cached.loading && !fromServer);
  const suggestions = useMemo(() => fromServer
    ? (cached.result?.moments ?? []).filter(s => moves[s.index]?.color === side)
    : result?.suggestions ?? [], [fromServer, cached.result, result, moves, side]);
  const ready = fromServer || !!result;
  const verified = useRef<Record<number, Suggestion>>({});
  const [confirmed, setConfirmed] = useState<Record<number, Suggestion>>({});
  const [checks, setChecks] = useState<Record<number, Check>>({});
  const marks = useMemo(
    () => Object.fromEntries(suggestions.filter(s=>checks[s.index]!=="no").map(s=>
      [s.index, tagStyle[(confirmed[s.index] ?? s).tag].color])),
    [suggestions,checks,confirmed],
  );
  const [openAny, setOpenAny] = useState<boolean | null>(null);
  const anyMove = openAny ?? (failed || (ready && !suggestions.length));
  const m = moves[index];
  const strip=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const rail=strip.current, active=rail?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if(rail&&active) rail.scrollLeft=active.offsetLeft - rail.offsetLeft - (rail.clientWidth-active.offsetWidth)/2;
  },[index]);
  async function verify(i: number): Promise<Check | undefined> {
    const s = suggestions.find((x) => x.index === i);
    if (!s) return;
    if (fromServer) return "yes";
    if (checks[i] && checks[i] !== "checking") return checks[i];
    setChecks((c) => ({ ...c, [i]: "checking" }));
    const move = moves[i];
    const outcome: Check = await deepCheck(move.before)
      .then((e) => {
        const updated = confirmSuggestion(s, move, e, moves[i - 1]);
        if (updated) {
          verified.current[i] = updated;
          setConfirmed(c=>({...c,[i]:updated}));
        }
        return (updated ? "yes" : "no") as Check;
      })
      .catch(() => "failed" as Check);
    setChecks((c) => ({ ...c, [i]: outcome }));
    return outcome;
  }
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
    void verify(i);
  }
  async function choosePosition() {
    if(selecting.current)return;
    selecting.current=true;setSaving(true);setError("");
    try {
      const found = suggestions.find((s) => s.index === index);
      const check = found ? await verify(index) : undefined;
      const picked = found && check === "no" ? { ...found, ...neutralPrompt } : verified.current[index] ?? found;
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
            : ready
            ? suggestions.length
              ? "Worth sharing"
              : "Nothing stood out. Pick any move."
            : "Finding good positions" +
              (progress
                ? ` · ${Math.round((progress[0] / progress[1]) * 100)}%`
                : "…")}
        </p>
        {suggestions.map((quick) => {
          const s = confirmed[quick.index] ?? quick;
          const check = fromServer ? "yes" : checks[s.index];
          const downgraded = check === "no";
          const style = tagStyle[s.tag];
          const prompt = downgraded ? neutralPrompt : s;
          return (
            <button
              key={s.index}
              className="moment-card"
              aria-pressed={index === s.index}
              onClick={() => select(s.index)}
            >
              <span className="moment-card-head">
                <span
                  className="suggestion-glyph"
                  style={{ background: downgraded ? "#8a8a8a" : style.color }}
                  aria-hidden
                >
                  {downgraded ? "·" : style.glyph}
                </span>
                <strong>{downgraded ? "Interesting moment" : style.label}</strong>
                <span className="font-mono text-sm">{moves[s.index].label}</span>
              </span>
              <span className="moment-evidence">
                <span className="moment-kicker">
                  Why share this?
                </span>
                {!downgraded && <span className="block mb-1">{whyShare(s)}</span>}
                {s.bestSan && s.bestSan !== moves[s.index].san
                  ? `${s.bestSan} ${formatScore(whiteScore(s.best, moves[s.index].color))} was available · ${moves[s.index].san} ${formatScore(whiteScore(s.played, moves[s.index].color))}`
                  : `${moves[s.index].san} keeps ${formatScore(whiteScore(s.played, moves[s.index].color))}`}
                <span className="text-ink/50">
                  {" · "}
                  {check === "yes"
                    ? fromServer ? "cached engine search" : "confirmed by deeper search"
                    : check === "no"
                      ? "not confirmed at full depth"
                      : check === "checking"
                        ? "checking at full depth…"
                        : "quick scan"}
                </span>
              </span>
              {prompt.question && (
                <span className="moment-prompt">
                  <span className="moment-kicker">Suggested prompt · edit next</span>
                  “{prompt.question}”
                </span>
              )}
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
      <Button disabled={saving || m.color !== side || checks[index] === "checking"} onClick={() => void choosePosition()}>
        {saving ? "Saving position…" : checks[index] === "checking" ? "Checking with Stockfish…" : "Use this position"}
      </Button>
    </Flow>
  );
}
