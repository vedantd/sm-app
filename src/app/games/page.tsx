"use client";

import { ProviderIcon } from "@/components/ProviderIcon";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/Button";
import Link from "next/link";
import { useRecommendedMoments, type RecommendedMoment } from "@/lib/use-recommended-moments";
import { TacticMark } from "@/components/TacticMark";
import { HighlightCard } from "@/components/HighlightCard";
import { MomentScanStatus } from "@/components/MomentScanStatus";
import { momentPresentation } from "@/lib/moment-presentation";
import { TimeControlIcon } from "@/components/TimeControlIcon";
import { categoryName, type TimeCategory } from "@/lib/time-control";
import { dateGroup, formatWhen, spokenWhen } from "@/lib/when";
import { gameDetails } from "@/lib/game-meta";
import { BottomNav } from "@/components/BottomNav";
import { TabHeader } from "@/components/TabHeader";
import { PageLoading, PhoneShell } from "@/components/PhoneShell";
import { mockGames } from "@/lib/mock-data";
import { v1Mode, v1Request, gameDto, importOlderV1 } from "@/lib/api/compat";
import type { Game as ApiGame } from "@/lib/api/v1";
import { useApp } from "@/lib/store";
import { gamesHref, makeIntent, storeIntent } from "@/lib/share-intent";
import { importGames } from "@/lib/imports";
import { normalizeName } from "@/lib/challenges";
import { Feedback } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import type { Game } from "@/lib/mock-data";

const resultTone = {
  WON: "bg-lime",
  LOST: "bg-coral",
  DRAW: "bg-cream-deep",
} as const;

export default function GamesPage() {
  return <Suspense fallback={<PageLoading/>}><GamesContent/></Suspense>;
}

function GamesContent() {
  const params = useSearchParams();
  const router = useRouter();
  const query = {circle: params.get("circle") ?? undefined, friend: params.get("friend") ?? undefined, from: params.get("from") ?? undefined};
  const { games, user, save, editProfile, refresh, players, circles, friends } = useApp();
  const { result: recommendationResult, loading: recommendationsLoading, unavailable: recommendationsUnavailable, dismiss: dismissHighlight } = useRecommendedMoments(user?.id, undefined, "history");
  const highlights = new Map<string, RecommendedMoment>();
  for (const moment of recommendationResult?.moments ?? []) {
    if (!highlights.has(moment.gameId)) highlights.set(moment.gameId, moment);
  }
  const reply=query.from==="reply";
  const requestedGroup=typeof query.circle==="string"&&circles.find(g=>g.id===query.circle&&g.myStatus==="active"&&!g.archived);
  const requestedFriend=typeof query.friend==="string"&&friends.some(f=>f.status==="accepted"&&((f.from===user?.id&&f.to===query.friend)||(f.to===user?.id&&f.from===query.friend)))&&players.find(p=>p.id===query.friend);
  const audience=requestedGroup?requestedGroup.name:requestedFriend?"@"+requestedFriend.handle:"";
  const [chosenProvider,setChosenProvider]=useState<"chesscom"|"lichess">();
  const provider=chosenProvider??(!user?.chesscom&&user?.lichess?"lichess":"chesscom");
  const providerLabel=provider==="chesscom"?"Chess.com":"Lichess";
  const [username, setUsername] = useState(user?.[provider] || "");
  const [editing, setEditing] = useState(false);
  const saved = editing ? "" : user?.[provider] || "";
  const returning = !!saved && games.length > 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<{
    owner?: string;
    games: Game[];
    cursor: string | null;
    archives?: Record<string,number|null>;
  } | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [olderNotice, setOlderNotice] = useState("");
  const [toast, setToast] = useState(0);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(0), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  const older = history?.owner === user?.id ? history : null;
  const allGames = useMemo(() => {
    const seen = new Set(games.map(g => g.id));
    const additional = (older?.games || []).filter(g => {
      if (seen.has(g.id)) return false;
      seen.add(g.id);
      return true;
    });
    return [...games, ...additional].sort((a, b) => (b.finishedAt ?? Infinity) - (a.finishedAt ?? Infinity));
  }, [games, older]);
  const cursor = older
    ? older.cursor
    : games.length === 100
      ? games.at(-1)?.id
      : null;
  const archiveName = (
    user?.[provider] ||
    allGames.find((g) => g.source === provider)?.importedFor ||
    ""
  ).toLowerCase();
  const archived = allGames.filter(
    (g) =>
      g.source === provider && g.importedFor === archiveName && g.finishedAt,
  );
  const oldest = archived.length
    ? Math.min(...archived.map((g) => g.finishedAt!))
    : undefined;
  const archiveKey=provider+":"+archiveName;
  const beforeArchive=older?.archives?.[archiveKey];
  const moreInArchive = !!oldest && beforeArchive !== null;
  async function loadOlder() {
    if (historyBusy) return;
    setHistoryBusy(true);
    setError("");
    setOlderNotice("");
    try {
      if (cursor) {
        const page = await v1Request<{
          games: ApiGame[];
          nextCursor: string | null;
        }>("/games?limit=30&before=" + encodeURIComponent(cursor));
        setHistory({
          owner: user?.id,
          games: [...(older?.games || []), ...page.games.map(gameDto)],
          cursor: page.nextCursor,
          archives: older?.archives,
        });
        return;
      }
      if (!oldest) return;
      // A page can come back empty when whole months had no standard games; keep going back a little.
      let before: number | null = beforeArchive ?? oldest,
        found: Game[] = [];
      for (let i = 0; i < 3 && before !== null && !found.length; i++) {
        const page = await importOlderV1(provider, archiveName, before);
        found = page.games;
        before = page.nextBefore;
      }
      setHistory({
        owner: user?.id,
        games: [...(older?.games || []), ...found],
        cursor: null,
        archives:{...older?.archives,[archiveKey]:before},
      });
      if (found.length) setToast(found.length);
      setOlderNotice(
        found.length
          ? found.length + " older games added from @" + archiveName + "."
          : before === null
            ? "That’s every game in @" + archiveName + "’s "+providerLabel+" archive."
            : "No standard games in those months. Try again to go further back.",
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setHistoryBusy(false);
    }
  }
  async function importRecent() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const name = normalizeName(saved || username);
    try {
      const records = await importGames(provider, name);
      if (v1Mode) {
        setHistory(null);
        await refresh();
      } else {
        await editProfile({ [provider]: name });
        await save({
          games: [
            ...records,
            ...games.filter((g) => g.source !== provider),
          ].slice(0, 30),
          draft: undefined,
        });
      }
      setUsername(name);
      setEditing(false);
      setNotice(records.length + " games imported from @" + name + ".");
      setToast(records.length);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const uid=user?.id;
  const groupId=requestedGroup?requestedGroup.id:undefined;
  const friendId=requestedFriend?requestedFriend.id:undefined;
  const continuation=gamesHref({circle:groupId,friend:friendId,from:reply?"reply":undefined});
  const alternateImport="/create/import?source=lichess"+(continuation.includes("?")?"&"+continuation.split("?")[1]:"");
  useEffect(() => {
    // Ordinary Send starts fresh. A reply without a valid private target
    // remains a reply-intent so the share screen leads with the external link.
    storeIntent(uid ? makeIntent(uid,{circle:groupId,friend:friendId,from:reply?"reply":undefined}) : undefined);
  }, [uid, groupId, friendId, reply]);
  const highlightsHref = continuation + (continuation.includes("?") ? "&" : "?") + "filter=highlights";
  if (params.get("filter") === "highlights") return (
    <PhoneShell className="wide">
      <main className="flow dashboard highlight-collection">
        <TabHeader/>
        <header className="home-title-row">
          <h1 className="title">Your <em>highlights.</em></h1>
          <Link href={continuation} className="chip">All games</Link>
        </header>
        <MomentScanStatus progress={recommendationResult?.scanProgress} discovery={recommendationResult?.discovery} loading={recommendationsLoading} unavailable={recommendationsUnavailable}/>
        <HighlightGallery moments={[...highlights.values()]} dismissHighlight={dismissHighlight} loading={recommendationsLoading} unavailable={recommendationsUnavailable}/>
      </main>
      <BottomNav/>
    </PhoneShell>
  );
  return (
    <PhoneShell className="wide">
      <main className="dashboard games-layout px-5 pb-4">
        <section>
          <TabHeader />
          <h1 className="title">
            {reply ? <>Send one <em>back.</em></> : <>Send a <em>position.</em></>}
          </h1>
          <p className="sub">
            {audience? "Pick a moment to send to "+audience+". You’ll confirm the destination before sharing." : "Share a highlight, or choose any move from your games."}
          </p>
          {highlights.size>0 && !audience && <section className="share-tab-highlight home-section" aria-label="Recommended highlight">
            <div className="home-section-heading"><h2>Your best highlight</h2><Link href={highlightsHref}>See all</Link></div>
            <HighlightCard moment={[...highlights.values()][0]}/>
          </section>}
          {v1Mode && <div className="chat-filters provider-switch" aria-label="Import provider">
            {(["chesscom","lichess"] as const).map(p=><button key={p} type="button" className="provider-icon-only" aria-label={(p==="chesscom"?"Chess.com":"Lichess")+(user?.[p]?", connected":"")} title={p==="chesscom"?"Chess.com":"Lichess"} aria-pressed={provider===p} disabled={busy||historyBusy} onClick={()=>{setChosenProvider(p);setUsername(user?.[p]||"");setEditing(false);setError("");setNotice("");setOlderNotice("");}}><ProviderIcon provider={p}/>{user?.[p]&&<span aria-hidden>✓</span>}</button>)}
          </div>}
          {returning ? (
            <div className="games-import-row">
              <button
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => void importRecent()}
              >
                {busy ? "Importing…" : "↻ Import new games"}
              </button>
              <span className="min-w-0 truncate">from @{saved}</span>
              {v1Mode ? (
                <Link className="underline" href="/profile/edit">
                  Change
                </Link>
              ) : (
                <button type="button" className="underline" onClick={() => setEditing(true)}>
                  Change
                </button>
              )}
              <Link className="underline" href={alternateImport}>
                More ways
              </Link>
            </div>
          ) : saved && !editing ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                className="!w-auto"
                disabled={busy}
                onClick={() => void importRecent()}
              >
                {busy ? "Importing games…" : "Import new games"}
              </Button>
              <span className="sub">
                from @{saved} ·{" "}
                {v1Mode ? (
                  <Link className="underline" href="/profile/edit">
                    Change
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setEditing(true)}
                  >
                    Change
                  </button>
                )}
              </span>
            </div>
          ) : (
            <form
              className="panel mt-5 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void importRecent();
              }}
            >
              <label className="block">
                <span className="eyebrow">{providerLabel} username</span>
                <input
                  className="field"
                  placeholder={"Your "+providerLabel+" username"}
                  aria-label={providerLabel+" username"}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError("");
                    setNotice("");
                  }}
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={31}
                  disabled={busy}
                  required
                />
              </label>
              <Button type="submit" disabled={busy || !username.trim()}>
                {busy ? "Importing games…" : "Import my games"}
              </Button>
              {!busy && (
                <p className="sub">Public games only. Your username helps us find highlights from your games.</p>
              )}
            </form>
          )}
          {busy && (
            <p className="sub mt-2" role="status">
              Fetching your recent games from {providerLabel}.
            </p>
          )}
          {notice && (
            <p className="mt-2 text-sm font-bold" role="status">
              {notice}
            </p>
          )}
          <Feedback error={error} />
          {!returning && (
            <Link
              href={alternateImport}
              className="mt-3 inline-block text-sm font-bold underline"
            >
              {provider==="chesscom"?"Use Lichess, a game link or PGN":"Use a game link or PGN"}
            </Link>
          )}
        </section>
        <section className="game-list">
          <div className="flex items-center justify-between">
            <p className="eyebrow">
              {games.length ? "Imported games" : "Your imported games"}
            </p>
            {toast > 0 && (
              <span className="pill pill-success" role="status">
                +<CountUp to={toast} /> games
              </span>
            )}
          </div>
          {v1Mode && (user?.chesscom || user?.lichess || highlights.size>0) && (
            <MomentScanStatus progress={recommendationResult?.scanProgress} discovery={recommendationResult?.discovery} loading={recommendationsLoading} unavailable={recommendationsUnavailable}/>
          )}
          {busy && <GameSkeleton />}
          {games.length || highlights.size ? (
            <FilteredGames games={allGames} highlights={highlights} onHighlights={()=>router.push(highlightsHref)} />
          ) : (
            <div className="panel mt-3 space-y-2">
              <h2 className="text-lg font-extrabold">Your games will appear here.</h2>
              <p className="sub">Pick any moment from a finished game, then share it with a friend.</p>
            </div>
          )}
          {v1Mode && (cursor || moreInArchive) && (
            <Button
              variant="secondary"
              disabled={historyBusy}
              onClick={() => void loadOlder()}
            >
              {historyBusy ? "Loading older games…" : "Load older games"}
            </Button>
          )}
          {olderNotice && (
            <p className="sub mt-2 text-center" role="status">
              {olderNotice}
            </p>
          )}
          {!v1Mode && !games.length && (
            <details className="mt-5">
              <summary className="cursor-pointer text-sm font-bold underline">
                Try a sample game instead
              </summary>
              <GameList games={mockGames} sample />
            </details>
          )}
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

type Filter = "all" | "highlights" | TimeCategory | "won" | "lost";
const categories: TimeCategory[] = [
  "bullet",
  "blitz",
  "rapid",
  "classical",
  "daily",
];

function HighlightGallery({moments, dismissHighlight, loading, unavailable}: {
  moments: RecommendedMoment[]; dismissHighlight: (moment:RecommendedMoment)=>Promise<void>; loading:boolean; unavailable:boolean;
}) {
  const [shownCount, setShownCount] = useState(12);
  const [dismissBusy, setDismissBusy] = useState(false);
  const [dismissError, setDismissError] = useState("");
  return <>
    {moments.length ? <section className="highlight-gallery" aria-label="Highlights ranked by quality">
      {moments.slice(0, shownCount).map(moment => <HighlightCard key={moment.gameId + ":" + moment.index} moment={moment} busy={dismissBusy} onDismiss={async () => {
        setDismissBusy(true); setDismissError("");
        try { await dismissHighlight(moment); } catch(e) { setDismissError(errorMessage(e)); } finally { setDismissBusy(false); }
      }}/>)}
    </section> : <p className="sub mt-4 text-center">{loading ? "Loading highlights…" : unavailable ? "Highlights temporarily unavailable." : "No highlights yet."}</p>}
    {moments.length > shownCount && <Button variant="secondary" onClick={()=>setShownCount(n=>n+12)}>See more highlights</Button>}
    {dismissError && <p className="sub" role="alert">{dismissError}</p>}
  </>;
}

function FilteredGames({games, highlights, onHighlights}: {games:Game[]; highlights:Map<string,RecommendedMoment>; onHighlights:()=>void}) {
  const [filter, setFilter] = useState<Exclude<Filter,"highlights">>("all");
  const [source,setSource]=useState<"all"|Game["source"]>("all");
  const count = (f: Filter) => f === "highlights" ? highlights.size : games.filter(g=>matches(g,f)).length;
  const chips: [Filter,string][] = [
    ["all","All"],
    ...(highlights.size ? [["highlights", "Highlights · " + highlights.size] as [Filter,string]] : []),
    ...categories.filter(c=>count(c)>0).map((c):[Filter,string]=>[c,categoryName[c]]),
    ...(["won","lost"] as const).filter(f=>count(f)>0).map((f):[Filter,string]=>[f,f==="won"?"Won":"Lost"]),
  ];
  const shown = games.filter(g=>matches(g,filter)&&(source==="all"||g.source===source));
  return <>
    {new Set(games.map(g=>g.source)).size>1&&<div className="chat-filters" aria-label="Game source">{(["all","chesscom","lichess","pgn"] as const).filter(p=>p==="all"||games.some(g=>g.source===p)).map(p=><button key={p} className={p==="chesscom"||p==="lichess"?"provider-icon-only":undefined} aria-label={p==="all"?"All sources":p==="chesscom"?"Chess.com":p==="lichess"?"Lichess":"PGN"} title={p==="chesscom"?"Chess.com":p==="lichess"?"Lichess":undefined} aria-pressed={source===p} onClick={()=>setSource(p)}><ProviderIcon provider={p}/>{p==="all"?"All sources":p==="pgn"?"PGN":null}</button>)}</div>}
    {(chips.length > 2 || highlights.size > 0) && <div className="chat-filters games-filters" aria-label="Filter games">
      {chips.map(([id,label])=><button key={id} aria-pressed={filter===id}
        className={id==="highlights"?"game-highlight-filter":undefined}
        onClick={()=>id==="highlights"?onHighlights():setFilter(id)}>{label}</button>)}
    </div>}
    {shown.length ? <GameList games={shown} grouped highlights={highlights}/> : <p className="sub mt-4 text-center">No {filter === "won" ? "wins" : filter === "lost" ? "losses" : filter === "all" ? "" : categoryName[filter as TimeCategory].toLowerCase()} games yet.</p>}
  </>;
}

function matches(game: Game, filter: Exclude<Filter, "highlights">) {
  if (filter === "all") return true;
  if (filter === "won") return game.result === "WON";
  if (filter === "lost") return game.result === "LOST";
  return game.timeCategory === filter;
}

const resultLetter = { WON: "W", LOST: "L", DRAW: "D" } as const;
const resultWord = { WON: "won", LOST: "lost", DRAW: "drew" } as const;

function GameList({
  games,
  sample = false,
  grouped = false,
  highlights,
}: {
  games: Game[];
  sample?: boolean;
  grouped?: boolean;
  highlights?: Map<string, RecommendedMoment>;
}) {
  const sections: [string, Game[]][] = [];
  for (const game of games) {
    const heading = grouped ? dateGroup(game.finishedAt) : "";
    const last = sections.at(-1);
    if (last && last[0] === heading) last[1].push(game);
    else sections.push([heading, [game]]);
  }
  if (sections.length === 1 && sections[0][0] === dateGroup())
    sections[0][0] = "";
  if (sections.length === 1 && sections[0][0] === dateGroup())
    sections[0][0] = "";
  return (
    <div className="mt-2">
      {sections.map(([heading, list]) => (
        <section key={heading || "all"} aria-label={heading || undefined}>
          {heading && <h3 className="games-group">{heading}</h3>}
          <ul className="space-y-1.5">
            {list.map((game) => (
              <li key={game.id}>
                <GameRow game={game} sample={sample} highlight={highlights?.get(game.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function GameRow({ game, sample, highlight }: { game: Game; sample: boolean; highlight?: RecommendedMoment }) {
  const { opponentElo, ending } = gameDetails(game);
  const when = game.finishedAt
    ? formatWhen(game.finishedAt)
    : game.playedAgo === "Imported"
      ? ""
      : game.playedAgo;
  const speed = game.timeCategory ? categoryName[game.timeCategory] : "";
  const side = game.side === "white" ? "White" : "Black";
  const label =
    (speed ? speed + " game" : "Game") +
    " against " +
    game.opponent +
    ", you " +
    resultWord[game.result] +
    (ending ? " by " + ending : "") +
    (game.finishedAt ? ", " + spokenWhen(game.finishedAt) : "") +
    (game.source==="chesscom"?", Chess.com":game.source==="lichess"?", Lichess":"") +
    (game.importedFor ? ", imported for " + game.importedFor : "") +
    (highlight ? ", highlight, " + momentPresentation(highlight).label + ", move " + highlight.moveNumber : "");
  return (
    <Link
      href={`/create/moment/${game.id}` + (highlight ? "?ply=" + highlight.index : "")}
      className={"game-row" + (highlight ? " game-row-highlight" : "")}
      aria-label={label}
    >
      <span
        className={"game-tile game-tile-" + (game.timeCategory || "none")}
        title={speed || "Game"}
      >
        <TimeControlIcon category={game.timeCategory} />
        <span
          className={"game-side game-side-" + game.side}
          title={"You played " + side}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-extrabold">
          {!sample&&<ProviderIcon provider={game.source}/>}vs @{game.opponent}
          {opponentElo && (
            <span className="ml-1 font-semibold text-ink/50">
              ({opponentElo})
            </span>
          )}
        </span>
        <span className="block truncate text-[12.5px] font-medium text-ink/60">
          {[
            speed,
            game.timeControl !== "Standard" || !speed ? game.timeControl : "",
            "You played " + side,
            when,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {highlight && <span className="game-highlight-badge"><TacticMark motif={highlight.motif??(highlight.tag==="foundMate"?"matingCombination":highlight.tag==="sacrifice"?"sacrifice":undefined)}/> {momentPresentation(highlight).label} · Move {highlight.moveNumber}</span>}
        {(sample||game.source==="pgn")&&<span className="block truncate text-[11px] font-semibold text-ink/45">
          {sample?"Sample game":"PGN import"}
        </span>}
      </span>
      <span className="flex shrink-0 flex-col items-center gap-0.5">
        <span className={"game-result " + resultTone[game.result]} aria-hidden>
          {resultLetter[game.result]}
        </span>
        {ending && (
          <span
            className="max-w-[72px] truncate text-[10px] font-semibold text-ink/50"
            aria-hidden
          >
            {ending}
          </span>
        )}
      </span>
      <span className="game-chevron" aria-hidden>
        ›
      </span>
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
