"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { v1Mode, importV1 } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { Button } from "./Button";
import { Flow, Feedback } from "./Flow";
import { errorMessage } from "@/lib/errors";
import {
  asPlayer,
  gameLink,
  importGames,
  parseGame,
  providerName,
} from "@/lib/imports";
import { readGame } from "@/lib/chess-utils";
import { type Game, NIGHTOWL_PGN } from "@/lib/mock-data";
import { importSources, type ImportSource } from "@/lib/import-sources";
import { normalizeName } from "@/lib/challenges";

const sourceName: Record<ImportSource, string> = {
  chesscom: "Chess.com",
  lichess: "Lichess",
  link: "Game link",
  pgn: "PGN",
};
const hint: Record<ImportSource, string> = {
  chesscom: "Your recent public games. No password needed.",
  lichess: "Your recent public games. No password needed.",
  link: "On Chess.com, tap Share and copy the game link. Lichess links work too.",
  pgn: "Paste one finished game, including its result.",
};

export function ImportGame({ initial = "chesscom", returnHref="/games" }: { initial?: ImportSource;returnHref?:string }) {
  const { user, save, editProfile, games, refresh } = useApp();
  const router = useRouter();
  const [tab, setTab] = useState<ImportSource>(initial);
  const [pgnName, setPgnName] = useState(user?.chesscom || user?.lichess || "");
  const [text, setText] = useState("");
  const [names, setNames] = useState({
    chesscom: user?.chesscom || "",
    lichess: user?.lichess || "",
  });
  const [month, setMonth] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Game | null>(null);
  const link = tab === "link" ? gameLink(text) : null;
  const isName = tab === "chesscom" || tab === "lichess";
  const source = isName ? tab : link?.source || "chesscom";
  function change() {
    setError("");
    setFound(null);
  }
  function switchTab(next: ImportSource) {
    change();
    setText("");
    setTab(next);
  }
  async function lookup() {
    setError("");
    setBusy(true);
    try {
      if (tab === "pgn") {
        if (v1Mode) setFound((await importV1("pgn", pgnName.trim(), { pgn: text }))[0]);
        else setFound(parseGame(text, "pgn"));
        return;
      }
      if (!isName && !link) throw Error("Paste a Chess.com or Lichess game link.");
      const name = normalizeName(names[source]);
      const records = await importGames(source, name, link || undefined, month);
      if (isName) {
        if (v1Mode) await refresh();
        else {
          if (!user?.[source]) await editProfile({ [source]: name });
          save({ games: [...records, ...games.filter((g) => g.source !== source)].slice(0, 30) });
        }
        router.push(returnHref);
      } else setFound(records[0]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function pick(game: Game) {
    try {
      save({ games: [game, ...games.filter((g) => g.id !== game.id)].slice(0, v1Mode ? 100 : 30), ...(!v1Mode ? { draft: undefined } : {}) });
      router.push("/create/moment/" + game.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const headers = found && readGame(found.pgn).headers;
  return (
    <Flow back={returnHref}>
      <h1 className="title">
        Import a <em>game.</em>
      </h1>
      <div className="import-tabs" role="tablist" aria-label="Import from">
        {importSources.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={tab === s}
            onClick={() => switchTab(s)}
          >
            {sourceName[s]}
          </button>
        ))}
      </div>
      <p className="sub">{hint[tab]}</p>
      <form
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !found) void lookup();
        }}
      >
        <fieldset className="space-y-4" disabled={busy}>
          {tab === "link" && (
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
          {tab === "pgn" && (
            <>
              <label className="block">
                <span className="eyebrow">PGN</span>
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
              {v1Mode && (
                <label className="block">
                  <span className="eyebrow">Your name in this game</span>
                  <input
                    className="field"
                    value={pgnName}
                    onChange={(e) => {
                      change();
                      setPgnName(e.target.value);
                    }}
                    placeholder="Your chess username"
                  />
                </label>
              )}
              {!v1Mode && (
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    change();
                    setText(NIGHTOWL_PGN);
                  }}
                >
                  Load sample PGN
                </button>
              )}
            </>
          )}
          {(isName || (link && (v1Mode || link.source === "chesscom"))) && (
            <label className="block">
              <span className="eyebrow">Your {providerName[source]} username</span>
              <input
                className="field"
                autoCapitalize="none"
                spellCheck={false}
                value={names[source]}
                placeholder="Your username"
                onChange={(e) => {
                  change();
                  setNames({ ...names, [source]: e.target.value });
                }}
              />
              {v1Mode && <span className="sub block mt-1">Saved for future game imports and private position suggestions.</span>}
            </label>
          )}
          {link?.source === "chesscom" && (
            <details>
              <summary className="sub cursor-pointer">Older game?</summary>
              <label className="mt-2 block">
                <span className="eyebrow">Month the game ended</span>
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
          <section className="card card-info space-y-3">
            <p className="eyebrow">Game found · {headers.Result || "Finished"}</p>
            <h2 className="text-xl font-extrabold">
              {v1Mode ? "You played " + found.side : "Which side did you play?"}
            </h2>
            {!v1Mode &&
              (["white", "black"] as const).map((side) => (
                <button
                  type="button"
                  className="chip w-full"
                  key={side}
                  aria-pressed={found.side === side}
                  onClick={() => setFound(asPlayer(found, side))}
                >
                  {side === "white" ? "White · " + (headers.White || "White") : "Black · " + (headers.Black || "Black")}
                </button>
              ))}
          </section>
        )}
        <Feedback error={error} />
        <div className="foot">
          {found ? (
            <Button onClick={() => pick(found)}>
              Pick a position <span aria-hidden>→</span>
            </Button>
          ) : (
            <Button type="submit" disabled={busy}>
              {busy ? "Looking up games…" : isName ? "Import games" : tab === "link" ? "Load game" : "Check PGN"}
            </Button>
          )}
        </div>
      </form>
    </Flow>
  );
}
