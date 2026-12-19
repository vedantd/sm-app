"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import Link from "next/link";
import { PushPrompt } from "@/components/PushPrompt";
import { TimeControlIcon } from "@/components/TimeControlIcon";
import { categoryName, type TimeCategory } from "@/lib/time-control";
import { dateGroup, formatWhen, spokenWhen } from "@/lib/when";
import { gameDetails } from "@/lib/game-meta";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { mockGames } from "@/lib/mock-data";
import { v1Mode, v1Request, gameDto, importOlderV1 } from "@/lib/api/compat";
import type { Game as ApiGame } from "@/lib/api/v1";
import { useApp } from "@/lib/store";
import { importGames } from "@/lib/imports";
import { Feedback, message } from "@/components/Flow";
import type { Game } from "@/lib/mock-data";

const resultTone = {
  WON: "bg-lime",
  LOST: "bg-coral",
  DRAW: "bg-cream-deep",
} as const;

export default function GamesPage() {
  const { games, user, sent, save, editProfile, refresh } = useApp();
  const [username, setUsername] = useState(user?.chesscom || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history,setHistory]=useState<{owner?:string;games:Game[];cursor:string|null;archiveDone?:string}|null>(null);
  const [historyBusy,setHistoryBusy]=useState(false);
  const [olderNotice,setOlderNotice]=useState("");
  const [toast,setToast]=useState(0);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(0),3200);return()=>clearTimeout(t);},[toast]);
  const older=history?.owner===user?.id?history:null;
  const allGames=[...games,...(older?.games||[]).filter(g=>!games.some(x=>x.id===g.id))]
    .sort((a,b)=>(b.finishedAt??Infinity)-(a.finishedAt??Infinity));
  const cursor=older?older.cursor:games.length===100?games.at(-1)?.id:null;
  const archiveName=(user?.chesscom||allGames.find(g=>g.source==="chesscom")?.importedFor||"").toLowerCase();
  const archived=allGames.filter(g=>g.source==="chesscom"&&g.importedFor===archiveName&&g.finishedAt);
  const oldest=archived.length?Math.min(...archived.map(g=>g.finishedAt!)):undefined;
  const moreInArchive=!!oldest&&older?.archiveDone!==archiveName;
  async function loadOlder(){
    if(historyBusy)return;
    setHistoryBusy(true);setError("");setOlderNotice("");
    try{
      if(cursor){
        const page=await v1Request<{games:ApiGame[];nextCursor:string|null}>("/games?limit=30&before="+encodeURIComponent(cursor));
        setHistory({owner:user?.id,games:[...(older?.games||[]),...page.games.map(gameDto)],cursor:page.nextCursor,archiveDone:older?.archiveDone});
        return;
      }
      if(!oldest)return;
      // A page can come back empty when whole months had no standard games; keep going back a little.
      let before:number|null=oldest,found:Game[]=[];
      for(let i=0;i<3&&before!==null&&!found.length;i++){
        const page=await importOlderV1("chesscom",archiveName,before);
        found=page.games;before=page.nextBefore;
      }
      setHistory({owner:user?.id,games:[...(older?.games||[]),...found],cursor:null,archiveDone:before===null?archiveName:undefined});
      if(found.length)setToast(found.length);
      setOlderNotice(found.length?found.length+" older games added from @"+archiveName+".":before===null?"That’s every game in @"+archiveName+"’s Chess.com archive.":"No standard games in those months. Try again to go further back.");
    }catch(e){setError(message(e));}finally{setHistoryBusy(false);}
  }
  async function importRecent() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const name = username.trim().replace(/^@/, "").toLowerCase();
    try {
      const records = await importGames("chesscom", name);
      if(v1Mode){setHistory(null);await refresh();}
      else {await editProfile({ chesscom: name });
      save({ games: [...records, ...games.filter((g) => g.source !== "chesscom")].slice(0, 30), draft: undefined });}
      setUsername(name);
      setNotice(records.length + " finished games imported from @" + name + ".");
      setToast(records.length);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const newMoves = sent.reduce(
    (n, c) => n + c.replies.filter((r) => !r.read).length,
    0,
  );
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const circle = params.get("circle"),
      friend = params.get("friend");
    if (circle || friend)
      sessionStorage.setItem(
        "samemove-share-target",
        circle ? "circle:" + circle : "friend:" + friend,
      );
  }, [user?.id]);
  return (
    <PhoneShell className="wide">
      <div className="mobile-only flex items-center justify-between px-4 py-2">
        <Logo size="sm" />
        <Link href="/profile" aria-label="Profile">
          <Rook color="lime" size={32} />
        </Link>
      </div>

      <main className="dashboard games-layout px-5 pb-4">
        <section>
          <h1 className="text-[42px] font-extrabold leading-none tracking-tight text-ink">
            Your <span className="font-display italic font-bold">games.</span>
          </h1>
          <p className="mt-2 text-[14px] font-medium text-ink/60">
            Pick a finished game to share a moment.
          </p>

          <form className="panel mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); void importRecent(); }}>
            <label className="block">
              <span className="eyebrow">Chess.com username</span>
              <input
                className="field"
                placeholder="Your chess username"
                aria-label="Chess.com username"
                value={username}
                onChange={(e) => { setUsername(e.target.value); setError(""); setNotice(""); }}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                maxLength={31}
                disabled={busy}
                required
              />
            </label>
            <Button type="submit" disabled={busy || !username.trim()}>
              {busy ? "Importing games…" : games.some((g) => g.source === "chesscom" && g.importedFor === username.toLowerCase()) ? "Refresh Chess.com games" : "Import my games →"}
            </Button>
            {busy && <p className="sub" role="status">Fetching your recent finished games from Chess.com.</p>}
            {notice && <p className="text-sm font-bold" role="status">{notice}</p>}
            <Feedback error={error} />
            {!busy && <p className="sub">Public game history only. No Chess.com password needed.</p>}
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/create/link" className="chip">Paste game link</Link>
            <Link href="/create/pgn" className="chip">Paste PGN</Link>
            <Link href="/create/find" className="chip">Other player / Lichess</Link>
          </div>
          <Link href="/responses" className="results-inbox-shortcut">
            <span className="result-shortcut-icon" aria-hidden>
              ♟
            </span>{" "}
            Responses{" "}
            <span className="result-shortcut-count">
              {newMoves
                ? newMoves + (newMoves === 1 ? " new move" : " new moves")
                : "Track replies"}
            </span>
            <span aria-hidden>›</span>
          </Link>
          {v1Mode && <PushPrompt context="games" />}
        </section>
        <section className="game-list">
          <div className="flex items-center justify-between">
            <p className="eyebrow">{games.length ? "Imported games" : "Your imported games"}</p>
            {toast > 0 && <span className="games-toast" role="status">+<CountUp to={toast} /> games</span>}
          </div>
          {busy && <GameSkeleton />}
          {games.length ? (
            <FilteredGames games={allGames} />
          ) : (
            <div className="panel mt-3 space-y-2">
              <h2 className="text-lg font-extrabold">Find your first position.</h2>
              <p className="sub">Enter your Chess.com username to load actual games, then pick a move to share with friends.</p>
            </div>
          )}
          {v1Mode && (cursor || moreInArchive) && <Button variant="secondary" disabled={historyBusy} onClick={()=>void loadOlder()}>{historyBusy?"Loading older games…":"Load older games"}</Button>}
          {olderNotice && <p className="sub mt-2 text-center" role="status">{olderNotice}</p>}
          {!v1Mode && !games.length && (
            <details className="mt-5">
              <summary className="cursor-pointer text-sm font-bold underline">Try a sample game instead</summary>
              <GameList games={mockGames} sample />
            </details>
          )}
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}


type Filter = "all" | TimeCategory | "won" | "lost";
const categories: TimeCategory[] = ["bullet", "blitz", "rapid", "classical", "daily"];

function FilteredGames({ games }: { games: Game[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const count = (f: Filter) =>
    f === "all" ? games.length : games.filter((g) => matches(g, f)).length;
  const chips: [Filter, string][] = [
    ["all", "All"],
    ...categories.filter((c) => count(c) > 0).map((c): [Filter, string] => [c, categoryName[c]]),
    ...(["won", "lost"] as const).filter((f) => count(f) > 0).map((f): [Filter, string] => [f, f === "won" ? "Won" : "Lost"]),
  ];
  const shown = games.filter((g) => matches(g, filter));
  const wins = games.filter((g) => g.result === "WON").length;
  const [top, runnerUp] = categories
    .map((c) => [c, count(c)] as const)
    .sort((a, b) => b[1] - a[1]);
  const mostly =
    top[1] > runnerUp[1] && top[1] / Math.max(1, games.length) >= 0.4
      ? categoryName[top[0]]
      : "";
  return (
    <>
      <p className="games-stats">
        <strong>{games.length}</strong> {games.length === 1 ? "game" : "games"}
        <span aria-hidden>·</span>
        <strong>{Math.round((wins / Math.max(1, games.length)) * 100)}%</strong> wins
        {mostly && (
          <>
            <span aria-hidden>·</span>mostly {mostly}
          </>
        )}
      </p>
      {chips.length > 2 && (
        <div className="chat-filters games-filters" aria-label="Filter games">
          {chips.map(([id, label]) => (
            <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label} <span className="games-filter-count">{count(id)}</span>
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <GameList games={shown} grouped />
      ) : (
        <p className="sub mt-4 text-center">
          No {filter === "won" ? "wins" : filter === "lost" ? "losses" : filter === "all" ? "" : categoryName[filter as TimeCategory].toLowerCase()} games yet.
        </p>
      )}
    </>
  );
}

function matches(game: Game, filter: Filter) {
  if (filter === "all") return true;
  if (filter === "won") return game.result === "WON";
  if (filter === "lost") return game.result === "LOST";
  return game.timeCategory === filter;
}

const resultLetter = { WON: "W", LOST: "L", DRAW: "D" } as const;
const resultWord = { WON: "won", LOST: "lost", DRAW: "drew" } as const;

function GameList({ games, sample = false, grouped = false }: { games: Game[]; sample?: boolean; grouped?: boolean }) {
  const sections: [string, Game[]][] = [];
  for (const game of games) {
    const heading = grouped ? dateGroup(game.finishedAt) : "";
    const last = sections.at(-1);
    if (last && last[0] === heading) last[1].push(game);
    else sections.push([heading, [game]]);
  }
  if (sections.length === 1 && sections[0][0] === dateGroup()) sections[0][0] = "";
  if (sections.length === 1 && sections[0][0] === dateGroup()) sections[0][0] = "";
  return (
    <div className="mt-2">
      {sections.map(([heading, list]) => (
        <section key={heading || "all"} aria-label={heading || undefined}>
          {heading && <h3 className="games-group">{heading}</h3>}
          <ul className="space-y-1.5">
            {list.map((game) => (
              <li key={game.id}>
                <GameRow game={game} sample={sample} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function GameRow({ game, sample }: { game: Game; sample: boolean }) {
  const { opponentElo, ending } = gameDetails(game);
  const when = game.finishedAt
    ? formatWhen(game.finishedAt)
    : game.playedAgo === "Imported" ? "" : game.playedAgo;
  const speed = game.timeCategory ? categoryName[game.timeCategory] : "";
  const side = game.side === "white" ? "White" : "Black";
  const label =
    (speed ? speed + " game" : "Game") +
    " against " + game.opponent +
    ", you " + resultWord[game.result] +
    (ending ? " by " + ending : "") +
    (game.finishedAt ? ", " + spokenWhen(game.finishedAt) : "");
  return (
    <Link href={`/create/moment/${game.id}`} className="game-row" aria-label={label}>
      <span className={"game-tile game-tile-" + (game.timeCategory || "none")} title={speed || "Game"}>
        <TimeControlIcon category={game.timeCategory} />
        <span className={"game-side game-side-" + game.side} title={"You played " + side} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-extrabold">
          vs @{game.opponent}
          {opponentElo && <span className="ml-1 font-semibold text-ink/50">({opponentElo})</span>}
        </span>
        <span className="block truncate text-[12.5px] font-medium text-ink/60">
          {[speed, game.timeControl !== "Standard" || !speed ? game.timeControl : "", "You played " + side, when].filter(Boolean).join(" · ")}
        </span>
        <span className="block truncate text-[11px] font-semibold text-ink/45">
          {sample ? "Sample game" : game.source === "chesscom" ? "Chess.com" + (game.importedFor ? " · @" + game.importedFor : "") : game.source === "lichess" ? "Lichess" : "PGN import"}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-center gap-0.5">
        <span className={"game-result " + resultTone[game.result]} aria-hidden>
          {resultLetter[game.result]}
        </span>
        {ending && <span className="max-w-[72px] truncate text-[10px] font-semibold text-ink/50" aria-hidden>{ending}</span>}
      </span>
      <span className="game-chevron" aria-hidden>›</span>
    </Link>
  );
}

function GameSkeleton() {
  return (
    <ul className="mt-2 space-y-1.5" aria-label="Importing games" aria-busy>
      {[0, 1, 2].map((i) => (
        <li key={i} className="game-row game-row-skeleton" aria-hidden>
          <span className="game-tile skeleton" />
          <span className="flex-1 space-y-2">
            <span className="skeleton block h-3.5 w-2/5 rounded" />
            <span className="skeleton block h-3 w-3/4 rounded" />
          </span>
          <span className="skeleton h-8 w-8 rounded-full" />
        </li>
      ))}
    </ul>
  );
}

function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(to);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      setN(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <>{n}</>;
}
