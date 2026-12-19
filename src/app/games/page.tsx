"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Piece } from "@/components/Piece";
import Link from "next/link";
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
  DRAW: "bg-violet-soft",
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
        </section>
        <section className="game-list">
          <div className="flex items-center justify-between">
            <p className="eyebrow">{games.length ? "Imported games" : "Your imported games"}</p>
            {!!games.length && <span className="text-xs font-bold text-ink/55">{allGames.length} games</span>}
          </div>
          {games.length ? (
            <GameList games={allGames} />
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


function GameList({ games, sample = false }: { games: Game[]; sample?: boolean }) {
  return (
    <ul className="mt-2 divide-y divide-ink/10">
      {games.map((game) => (
        <li key={game.id}>
          <Link href={`/create/moment/${game.id}`} className="flex items-center gap-3 rounded-xl px-2 py-3.5 transition hover:bg-violet-soft/40 active:opacity-80">
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border-2 border-ink text-lg ${game.side === "white" ? "bg-white" : "bg-ink text-cream"}`}>
              <span className="size-8"><Piece type="n" color={game.side === "white" ? "b" : "w"} /></span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[16px] font-extrabold">{game.opponent}</p>
              <p className="text-[13px] font-medium text-ink/55">{game.timeControl} · {game.playedAgo} · {game.side}</p>
              <p className="text-[11px] font-semibold text-ink/55">
                {sample ? "Sample game" : game.source === "chesscom" ? "Chess.com" + (game.importedFor ? " · @" + game.importedFor : "") : game.source === "lichess" ? "Lichess" : "PGN import"}
              </p>
            </div>
            <span className={`shrink-0 rounded-full border border-ink/20 px-2.5 py-1 text-[11px] font-extrabold ${resultTone[game.result]}`}>{game.result}</span>
            <span className="text-ink/40">›</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
