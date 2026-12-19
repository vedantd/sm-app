"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { v1Mode, importV1 } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { Button } from "./Button";
import { Flow, Feedback, message } from "./Flow";
import {
  asPlayer,
  gameLink,
  importGames,
  parseGame,
  providerName,
  type Provider,
} from "@/lib/imports";
import { readGame } from "@/lib/chess-utils";
import { type Game, NIGHTOWL_PGN } from "@/lib/mock-data";

export function ImportGame({
  mode,
  initial = "chesscom",
}: {
  mode: "link" | "pgn" | "player";
  initial?: Provider;
}) {
  const { user, save, editProfile, games, refresh } = useApp();
  const router = useRouter();
  const [pgnName,setPgnName]=useState(user?.chesscom||user?.lichess||"");
  const [text, setText] = useState(""),
    [names, setNames] = useState({
      chesscom: user?.chesscom || "",
      lichess: user?.lichess || "",
    });
  const [provider, setProvider] = useState(initial),
    [month, setMonth] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Game | null>(null);
  const link = mode === "link" ? gameLink(text) : null;
  const source = link?.source || provider;
  const isName = mode === "player";
  function change() {
    setError("");
    setFound(null);
  }
  async function lookup() {
    setError("");
    setBusy(true);
    try {
      if (mode === "pgn") {
        if(v1Mode){const records=await importV1("pgn",pgnName.trim(),{pgn:text});setFound(records[0]);}
        else setFound(parseGame(text, "pgn"));
        return;
      }
      if (!isName && !link)
        throw Error(
          "Paste a Chess.com or Lichess game link, including the game ID.",
        );
      const name = names[source].trim().replace(/^@/, "").toLowerCase();
      const records = await importGames(source, name, link || undefined, month);
      if (isName) {
        if(v1Mode)await refresh();
        else {await editProfile({ [source]: name });
        save({
          games: [
            ...records,
            ...games.filter((g) => g.source !== source),
          ].slice(0, 30),
        });}
        router.push("/games");
      } else setFound(records[0]);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function pick(game: Game) {
    try {
      save({ games: [game, ...games.filter((g) => g.id !== game.id)].slice(0, v1Mode?100:30), ...(!v1Mode ? {draft:undefined} : {}) });
      router.push("/create/moment/" + game.id);
    } catch (e) {
      setError(message(e));
    }
  }
  const headers = found && readGame(found.pgn).headers;
  return (
    <Flow back="/games">
      <h1 className="title">
        {isName ? (
          <>
            Find <em>games.</em>
          </>
        ) : mode === "link" ? (
          <>
            Paste a <em>link.</em>
          </>
        ) : (
          <>
            Paste a <em>game.</em>
          </>
        )}
      </h1>
      <p className="sub">
        {isName
          ? "Look up a public profile and save its username here."
          : mode === "link"
            ? "On Chess.com, choose Share Game and copy the link. Lichess links work here too."
            : "Copy one finished standard game, including its recorded result. PGN imports are unverified."}
      </p>
      <form
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !found) lookup();
        }}
      >
        <fieldset className="space-y-4" disabled={busy}>
          {mode === "link" && (
            <label className="block">
              <span className="eyebrow">Game link</span>
              <input
                className="field"
                inputMode="url"
                autoCapitalize="none"
                placeholder="https://www.chess.com/game/…"
                value={text}
                onChange={(e) => {
                  change();
                  setText(e.target.value);
                }}
              />
            </label>
          )}
          {mode === "pgn" && (
            <>
              <label className="block">
                <span className="eyebrow">Game notation / PGN</span>
                <textarea
                  className="field h-44 font-mono text-xs"
                  placeholder="1. e4 e5 2. Nf3 …"
                  value={text}
                  spellCheck={false}
                  onChange={(e) => {
                    change();
                    setText(e.target.value);
                  }}
                />
              </label>
              {v1Mode && <label className="block"><span className="eyebrow">Your player name in the PGN</span><input className="field" value={pgnName} onChange={e=>{change();setPgnName(e.target.value);}} placeholder="Your chess username"/></label>}
              {!v1Mode && <button
                type="button"
                className="chip"
                onClick={() => {
                  change();
                  setText(NIGHTOWL_PGN);
                }}
              >
                Load sample PGN
              </button>}
            </>
          )}
          {isName && (
            <div className="flex gap-2">
              {(["chesscom", "lichess"] as const).map((p) => (
                <button
                  type="button"
                  key={p}
                  className="chip flex-1"
                  aria-pressed={source === p}
                  onClick={() => {
                    change();
                    setProvider(p);
                  }}
                >
                  {providerName[p]}
                </button>
              ))}
            </div>
          )}
          {(isName || (link && (v1Mode || link.source==="chesscom"))) && (
            <label className="block">
              <span className="eyebrow">{providerName[source]} username</span>
              <input
                className="field"
                autoCapitalize="none"
                spellCheck={false}
                value={names[source]}
                placeholder="Player name"
                onChange={(e) => {
                  change();
                  setNames({ ...names, [source]: e.target.value });
                }}
              />
            </label>
          )}
          {link?.source === "chesscom" && (
            <details>
              <summary className="sub cursor-pointer">
                Searching recent archive months. Older game?
              </summary>
              <label className="mt-2 block">
                <span className="eyebrow">Month the game ended (UTC)</span>
                <input
                  className="field"
                  type="month"
                  value={month}
                  onChange={(e) => {
                    change();
                    setMonth(e.target.value);
                  }}
                />
              </label>
            </details>
          )}
        </fieldset>
        {found && headers && (
          <section className="panel space-y-3 !bg-violet-soft">
            <p className="eyebrow">
              Game found · {headers.Result || "Finished"}
            </p>
            <h2 className="text-xl font-extrabold">{v1Mode?"Your side: "+found.side:"Which side did you play?"}</h2>
            {!v1Mode && (["white", "black"] as const).map((side) => (
              <button
                type="button"
                className="chip w-full"
                key={side}
                aria-pressed={found.side === side}
                onClick={() => setFound(asPlayer(found, side))}
              >
                {side === "white"
                  ? "♔ White · " + (headers.White || "White")
                  : "♚ Black · " + (headers.Black || "Black")}
              </button>
            ))}
          </section>
        )}
        <Feedback error={error} />
        <div className="foot">
          {found ? (
            <Button onClick={() => pick(found)}>Pick a moment →</Button>
          ) : (
            <Button type="submit" disabled={busy}>
              {busy
                ? "Looking up games…"
                : isName
                  ? "Find my games"
                  : mode === "link"
                    ? "Load game"
                    : "Check PGN"}
            </Button>
          )}
          {mode !== "pgn" && (
            <Button variant="ghost" href="/create/pgn">
              Paste a PGN instead
            </Button>
          )}
        </div>
      </form>
    </Flow>
  );
}
