"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/Button";
import { WebHeader } from "@/components/WebHeader";
import { PhoneShell } from "@/components/PhoneShell";
import { maya, type Draft, type Game } from "./mock-data";
import {
  challengeFromDraft,
  commitMove,
  nameError,
  type LocalData,
  type Player,
} from "./challenges";

// Profiles and replies are shared by tabs. Each tab keeps its own active player and draft.
const KEY = "samemove-mock-v2";
const ACTIVE = "samemove-active";
function read(): LocalData {
  const raw = localStorage.getItem(KEY);
  return raw
    ? JSON.parse(raw)
    : { players: [], challenges: [structuredClone(maya)] };
}
type Workspace = { draft?: Draft; games: Game[] };
function workspaceKey(id: string) {
  return "samemove-work-" + id;
}
function work(id: string): Workspace {
  return JSON.parse(sessionStorage.getItem(workspaceKey(id)) || '{"games":[]}');
}

function useLocalApp() {
  const [data, setData] = useState<LocalData>({ players: [], challenges: [] });
  const [id, setId] = useState("");
  const [workspace, setWorkspace] = useState<Workspace>({ games: [] });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    try {
      const current = sessionStorage.getItem(ACTIVE) || "";
      setData(read());
      setId(current);
      setWorkspace(work(current));
      setReady(true);
    } catch {
      setError("Enable browser storage and reload to use this local demo.");
    }
    function sync(e: StorageEvent) {
      if (e.key === KEY || !e.key) setData(read());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const update = useCallback(async <T,>(edit: (db: LocalData) => T) => {
    const write = () => {
      const db = read();
      const result = edit(db);
      try {
        localStorage.setItem(KEY, JSON.stringify(db));
      } catch {
        throw Error("Couldn’t save. Check browser storage and try again.");
      }
      setData(db);
      return result;
    };
    return navigator.locks ? navigator.locks.request(KEY, write) : write();
  }, []);
  const user = data.players.find((p) => p.id === id);
  const sent = user ? data.challenges.filter((c) => c.owner === id) : [];
  const unread = sent.reduce(
    (n, c) => n + c.replies.filter((r) => !r.read).length,
    0,
  );

  function activate(playerId: string) {
    sessionStorage.setItem(ACTIVE, playerId);
    setId(playerId);
    setWorkspace(work(playerId));
  }
  async function signIn(handle: string, existing: boolean) {
    const playerId = await update((db) => {
      if (existing) {
        const p = db.players.find((p) => p.handle === handle);
        if (!p)
          throw Error("No local profile with that name. Create one first.");
        return p.id;
      }
      const err = nameError(handle, db.players);
      if (err) throw Error(err);
      const p = { id: crypto.randomUUID(), handle };
      db.players.push(p);
      return p.id;
    });
    activate(playerId);
  }
  function editProfile(patch: Partial<Omit<Player, "id">>) {
    return update((db) => {
      const p = db.players.find((p) => p.id === id);
      if (!p) throw Error("Please sign in again.");
      if (patch.handle !== undefined) {
        const err = nameError(patch.handle, db.players, id);
        if (err) throw Error(err);
        for (const c of db.challenges) {
          if (c.owner === id) c.creator = patch.handle;
          for (const r of c.replies)
            if (r.playerId === id) r.handle = patch.handle;
        }
      }
      Object.assign(p, patch);
    });
  }
  async function deleteProfile() {
    await update((db) => {
      db.players = db.players.filter((p) => p.id !== id);
      db.challenges = db.challenges.filter((c) => c.owner !== id);
      for (const c of db.challenges)
        c.replies = c.replies.filter((r) => r.playerId !== id);
    });
    sessionStorage.removeItem(workspaceKey(id));
    activate("");
  }
  function save(patch: Partial<Workspace>) {
    const next = { ...workspace, ...patch };
    try {
      sessionStorage.setItem(workspaceKey(id), JSON.stringify(next));
      setWorkspace(next);
    } catch {
      throw Error("Couldn’t save your game. Check browser storage.");
    }
  }
  function publish(draft: Draft) {
    return update((db) => {
      const player = db.players.find((p) => p.id === id);
      if (!player) throw Error("Please sign in again.");
      const c = challengeFromDraft(player, draft, crypto.randomUUID());
      db.challenges.unshift(c);
      return c.token;
    });
  }
  function lockMove(token: string, uci: string) {
    return update((db) => {
      const player = db.players.find((p) => p.id === id);
      const c = db.challenges.find((c) => c.token === token);
      if (!player || !c) throw Error("Reopen the link and sign in again.");
      return commitMove(c, player, uci);
    });
  }
  const manage = useCallback(
    (token: string, action: "read" | "revoke") =>
      update((db) => {
        const c = db.challenges.find(
          (c) => c.token === token && c.owner === id,
        );
        if (!c) throw Error("Challenge unavailable.");
        if (action === "revoke") c.revoked = true;
        else for (const r of c.replies) r.read = true;
      }),
    [id, update],
  );
  return {
    ...data,
    ...workspace,
    ready,
    error,
    user,
    sent,
    unread,
    signIn,
    signOut: () => activate(""),
    editProfile,
    deleteProfile,
    save,
    publish,
    lockMove,
    manage,
  };
}
const Context = createContext<ReturnType<typeof useLocalApp> | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const app = useLocalApp();
  const path = usePathname();
  const privatePage = /^\/(games|create|inbox|profile)(\/|$)/.test(path);
  if (!app.ready)
    return (
      <PhoneShell>
        <p role="status" className="m-auto p-6 font-semibold">
          {app.error || "Loading SameMove…"}
        </p>
      </PhoneShell>
    );
  return (
    <Context.Provider value={app}>
      <WebHeader path={path} signedIn={!!app.user} unread={app.unread} />
      {!app.user && privatePage ? (
        <PhoneShell>
          <div className="m-auto space-y-6 p-6">
            <h1 className="title">
              Make it <em>yours.</em>
            </h1>
            <p>Choose a username to save your games and see replies.</p>
            <Button href={"/sign-in?next=" + encodeURIComponent(path)}>
              Sign in
            </Button>
            <Button variant="ghost" href="/">
              Back home
            </Button>
          </div>
        </PhoneShell>
      ) : (
        children
      )}
    </Context.Provider>
  );
}
export function useApp() {
  const value = useContext(Context);
  if (!value) throw Error("Missing AppProvider");
  return value;
}
