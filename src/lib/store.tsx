"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/Button";
import { WebHeader } from "@/components/WebHeader";
import { PhoneShell } from "@/components/PhoneShell";
import type { Draft, Game } from "./mock-data";
import type { Player } from "./challenges";
import { emptyView, type SocialView } from "./social-types";

const ACTIVE = "samemove-demo-session";
type Workspace = { draft?: Draft; games: Game[] };
const workspaceKey = (id: string) => "samemove-work-" + id;
function work(id: string): Workspace {
  try {
    return JSON.parse(
      sessionStorage.getItem(workspaceKey(id)) || '{"games":[]}',
    );
  } catch {
    return { games: [] };
  }
}
function endpoint(path: string) {
  const match = path.match(
    /^\/(c|play|reveal|ending|inbox|people|join)\/([\w-]+)$/,
  );
  const params = new URLSearchParams();
  if (match)
    params.set(
      match[1] === "people"
        ? "profile"
        : match[1] === "join"
          ? "invite"
          : "token",
      match[2],
    );
  return "/api/social?" + params;
}
function clearLocal(id: string) {
  try {
    sessionStorage.removeItem(workspaceKey(id));
    sessionStorage.removeItem("samemove-share-target");
  } catch {}
}
function pruneLocal(keep: string) {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("samemove-work-") && key !== workspaceKey(keep))
        sessionStorage.removeItem(key);
    }
    if (!keep) {
      sessionStorage.removeItem(ACTIVE);
      sessionStorage.removeItem("samemove-share-target");
    }
  } catch {}
}
function demoToken() {
  try {
    return sessionStorage.getItem(ACTIVE);
  } catch {
    return null;
  }
}
function headers() {
  const token = demoToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: "Bearer " + token } : {}),
  };
}
function useSocialApp() {
  const path = usePathname();
  const pathRef = useRef(path);
  pathRef.current = path;
  const [data, setData] = useState<SocialView>(emptyView);
  const [workspace, setWorkspace] = useState<Workspace>({ games: [] });
  const [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState("");
  const currentId = useRef(""),
    seq = useRef(0);
  const apply = useCallback((v: SocialView, requestPath: string) => {
    setLoaded(requestPath);
    setData(v);
    setReady(true);
    setError("");
    const id = v.user?.id || "";
    pruneLocal(id);
    if (currentId.current !== id) {
      // Drafts are tab-local; never retain private workspace data after
      // sign-out, account deletion or switching to another identity.
      if (currentId.current) clearLocal(currentId.current);
      currentId.current = id;
      setWorkspace(work(id));
    }
  }, []);
  const refresh = useCallback(async () => {
    const n = ++seq.current,
      requestPath = pathRef.current;
    try {
      const res = await fetch(endpoint(requestPath), {
        headers: headers(),
        cache: "no-store",
      });
      const v = await res.json();
      if (!res.ok) throw Error(v.error || "Couldn’t load SameMove.");
      if (n === seq.current) apply(v, requestPath);
    } catch (e) {
      if (n === seq.current)
        setError(e instanceof Error ? e.message : "Connection problem.");
    }
  }, [apply]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 3500);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [path, refresh]);
  const act = useCallback(
    async <T = unknown,>(
      action: string,
      input: Record<string, unknown> = {},
    ): Promise<T> => {
      ++seq.current;
      const requestPath = pathRef.current;
      const res = await fetch(endpoint(requestPath), {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ action, input }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Try again.");
      if (result.demoToken) sessionStorage.setItem(ACTIVE, result.demoToken);
      if (result.logout) {
        try {
          sessionStorage.removeItem(ACTIVE);
        } catch {}
        clearLocal(currentId.current);
      }
      ++seq.current;
      apply(result.view, requestPath);
      if (requestPath !== pathRef.current) void refresh();
      return result.value as T;
    },
    [apply, refresh],
  );
  const signIn = (handle: string, existing: boolean) =>
    act(data.needsName ? "name" : "demoLogin", { handle, existing });
  const signOut = () => act("logout");
  const signOutAll = () => act("logoutAll");
  const editProfile = (patch: Partial<Omit<Player, "id">>) =>
    act(
      "profile",
      Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? null])),
    );
  const deleteProfile = (confirm: string) => act("delete", { confirm });
  function clearWorkspace() {
    clearLocal(currentId.current);
    setWorkspace({ games: [] });
  }
  function save(patch: Partial<Workspace>) {
    const next = { ...workspace, ...patch };
    try {
      sessionStorage.setItem(
        workspaceKey(currentId.current),
        JSON.stringify(next),
      );
    } catch {}
    setWorkspace(next);
  }
  const publish = (draft: Draft) => act<string>("publish", { draft });
  const lockMove = (share: string, uci: string) => act("lock", { share, uci });
  const manage = useCallback(
    (challenge: string, action: "read" | "revoke") =>
      act(action === "read" ? "readChallenge" : "revoke", { challenge }),
    [act],
  );
  const sent = data.challenges.filter(
    (c) => c.owner === data.user?.id && !c.shareId,
  );
  return {
    ...data,
    ...workspace,
    sent,
    ready: ready && endpoint(loaded) === endpoint(path),
    error,
    refresh,
    act,
    signIn,
    signOut,
    signOutAll,
    clearWorkspace,
    editProfile,
    deleteProfile,
    save,
    publish,
    lockMove,
    manage,
  };
}
const Context = createContext<ReturnType<typeof useSocialApp> | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const app = useSocialApp(),
    path = usePathname();
  const privatePage =
    /^\/(games|create|inbox|profile|people|requests|circles|talk|chat)(\/|$)/.test(
      path,
    );
  if (!app.ready)
    return (
      <PhoneShell>
        <p role="status" className="m-auto p-6 font-semibold">
          {app.error || "Loading SameMove…"}
        </p>
        {app.error && (
          <div className="p-6">
            <Button onClick={() => void app.refresh()}>Retry</Button>
          </div>
        )}
      </PhoneShell>
    );
  return (
    <Context.Provider value={app}>
      <WebHeader
        path={path}
        signedIn={!!app.user}
        unread={
          new Set(
            app.activity
              .filter(
                (n) =>
                  !n.read &&
                  (n.kind !== "friend" || n.text !== "sent a friend request"),
              )
              .map((n) => n.thread || n.share || n.id),
          ).size
        }
        friendRequests={
          app.requests.filter(
            (r) => r.status === "pending" && r.direction === "incoming",
          ).length
        }
      />
      {!app.user && privatePage ? (
        <PhoneShell>
          <div className="m-auto max-w-md space-y-6 p-6">
            <h1 className="title">
              Make it <em>yours.</em>
            </h1>
            <p>Sign in to connect with friends and save your games.</p>
            <Button
              href={
                (app.needsName ? "/username" : "/sign-in") +
                "?next=" +
                encodeURIComponent(path)
              }
            >
              {app.needsName ? "Pick a name" : "Sign in"}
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
