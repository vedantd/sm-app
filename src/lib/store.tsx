"use client";
import { SHARE_INTENT_KEY } from "./share-intent";

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/Button";
import { WebHeader } from "@/components/WebHeader";
import { BottomNav } from "@/components/BottomNav";
import { TabHeader } from "@/components/TabHeader";
import { errorMessage, LOAD_FAILED } from "./errors";
import { PhoneShell } from "@/components/PhoneShell";
import type { Draft, Game } from "./mock-data";
import type { Player } from "./challenges";
import { emptyView, type SocialView } from "./social-types";
import { signInHref, projectionEndpoint as endpoint, canRenderBeforeBootstrap, shouldPollProjection } from "./navigation";
import {
  v1Mode,
  bootstrap,
  applySession,
  actionV1,
  convertWorkspace,
  positionBody,
  v1Request,
  ApiError,
  type Bootstrap,
} from "./api/compat";
import { disablePush, registerWorker, setBadge, syncPush } from "./push";
import { momentRecommendationCache } from "./moment-recommendation-cache";

const ACTIVE = "samemove-demo-session";
/** sessionStorage key for the friend or group a new position should be sent to. */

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
function clearLocal(id: string) {
  try {
    sessionStorage.removeItem(workspaceKey(id));
    sessionStorage.removeItem(SHARE_INTENT_KEY);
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
      sessionStorage.removeItem(SHARE_INTENT_KEY);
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
  const [data, setData] = useState<SocialView>(emptyView);
  const dataRef = useRef(data);
  useLayoutEffect(() => {
    pathRef.current = path;
    dataRef.current = data;
  }, [path, data]);
  const [workspace, setWorkspace] = useState<Workspace>({ games: [] });
  const [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState("");
  const [loadFailure, setLoadFailure] = useState<{scope:string;message:string}>();
  const revision = useRef(0),
    draftPending = useRef(0),
    workspaceEpoch = useRef(0),
    draftQueue = useRef<Promise<void>>(Promise.resolve()),
    publishReceipt = useRef<{ fingerprint: string; key: string; prepareLink: boolean } | null>(null);
  const currentId = useRef(""),
    seq = useRef(0);
  const lastPoll = useRef<{ query: string; version: string } | null>(null);
  const loadedScope = useRef("");
  const pollController = useRef<AbortController | null>(null);
  const writes = useRef(0);
  const retryAt = useRef(0);
  const pollFailures = useRef(0);
  const apply = useCallback((v: SocialView, requestPath: string, readEpoch = workspaceEpoch.current) => {
    loadedScope.current = endpoint(requestPath);
    setLoaded(requestPath);
    setData(v);
    setReady(true);
    setError("");
    setLoadFailure(undefined);
    const id = v.user?.id || "";
    if (v1Mode) {
      applySession(v as Bootstrap);
      const w = (v as Bootstrap).workspace;
      if (currentId.current !== id) {
        if (currentId.current) momentRecommendationCache.clear(currentId.current);
        currentId.current = id;
        draftQueue.current = Promise.resolve();
        draftPending.current = 0;
        publishReceipt.current = null;
        revision.current = 0;
        workspaceEpoch.current++;
        readEpoch = workspaceEpoch.current;
      }
      if (w && !draftPending.current && readEpoch === workspaceEpoch.current) {
        revision.current = w.revision;
        setWorkspace(convertWorkspace(w));
      }
      if (!w) setWorkspace({ games: [] });
      return;
    }
    pruneLocal(id);
    if (currentId.current !== id) {
      // Drafts are tab-local; never retain private workspace data after
      // sign-out, account deletion or switching to another identity.
      if (currentId.current) clearLocal(currentId.current);
      currentId.current = id;
      setWorkspace(work(id));
    }
  }, []);
  const refresh = useCallback(
    async (force = true) => {
      if (
        v1Mode &&
        !force &&
        (pollController.current ||
          writes.current ||
          draftPending.current ||
          Date.now() < retryAt.current)
      )
        return;
      const n = ++seq.current,
        requestPath = pathRef.current;
      const readEpoch = workspaceEpoch.current;
      try {
        if (v1Mode) {
          pollController.current?.abort();
          const controller = new AbortController();
          pollController.current = controller;
          const query = endpoint(requestPath).split("?")[1] || "";
          try {
            const known =
              !force && lastPoll.current?.query === query
                ? lastPoll.current.version
                : undefined;
            const v = await bootstrap(query, known, controller.signal);
            if (n === seq.current && endpoint(requestPath) === endpoint(pathRef.current)) {
              if ("unchanged" in v) {
                setError("");
                setLoadFailure(undefined);
              } else {
                apply(v, requestPath, readEpoch);
                lastPoll.current = v.version && readEpoch === workspaceEpoch.current && !draftPending.current
                  ? { query, version: v.version }
                  : null;
              }
              pollFailures.current = 0;
              retryAt.current = 0;
            }
          } finally {
            if (pollController.current === controller)
              pollController.current = null;
          }
          return;
        }
        const res = await fetch(endpoint(requestPath), {
          headers: headers(),
          cache: "no-store",
        });
        const v = await res.json();
        if (!res.ok) throw Error(v.error || LOAD_FAILED);
        if (n === seq.current && endpoint(requestPath) === endpoint(pathRef.current)) apply(v, requestPath);
      } catch (e) {
        if (n === seq.current && endpoint(requestPath) === endpoint(pathRef.current)) {
          if (v1Mode) {
            pollFailures.current++;
            retryAt.current =
              Date.now() +
              Math.max(
                e instanceof ApiError ? e.retryAfter * 1000 : 0,
                Math.min(60000, 2000 * 2 ** Math.min(5, pollFailures.current)),
              );
          }
          const message=errorMessage(e);
          setLoadFailure({scope:endpoint(requestPath),message});
          // A failed background poll shouldn't erase content or briefly flash a
          // connection warning. Persistent failures and explicit retries do.
          if(force || !v1Mode || pollFailures.current >= 2) setError(message);
        }
      }
    },
    [apply],
  );
  // Changing tabs with the same projection scope doesn't require downloading
  // all games and response history again. New resource scopes always reload.
  const scope = v1Mode ? endpoint(path) : path;
  useEffect(() => {
    void refresh();
    const timer = setInterval(
      () => {
        const visible = document.visibilityState === "visible";
        if (v1Mode ? shouldPollProjection(visible, loadedScope.current === scope,
          !!dataRef.current.user, !!dataRef.current.needsName) : visible) void refresh(false);
      },
      v1Mode
        ? 15_000 + Math.floor(Math.random() * 5000)
        : data.hostedDemo
          ? 10000
          : 3500,
    );
    const focus = () => {
      // visibilitychange is also emitted when leaving a tab.
      if (document.visibilityState === "visible" && (!v1Mode || Date.now() >= retryAt.current))
        void refresh(false);
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [scope, refresh, data.hostedDemo]);
  const userId = data.user?.id,
    pushKey = data.pushKey,
    unread = data.unread;
  useEffect(() => {
    if (!userId || !pushKey) return;
    void registerWorker()?.catch(() => undefined);
    void syncPush(pushKey);
  }, [userId, pushKey]);
  useEffect(() => {
    if (userId) setBadge(unread);
  }, [userId, unread]);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "samemove-refresh") void refresh(false);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () =>
      navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [refresh]);
  const act = useCallback(
    async <T = unknown,>(
      action: string,
      input: Record<string, unknown> = {},
    ): Promise<T> => {
      ++seq.current;
      const requestPath = pathRef.current;
      const requestOwner = currentId.current;
      if (v1Mode) {
        if (action === "logout" || action === "logoutAll")
          await disablePush().catch(() => undefined);
        writes.current++;
        pollController.current?.abort();
        try {
          let key: string | undefined;
          if (action === "publish") {
            await draftQueue.current;
            // Feature negotiation supports independent frontend/backend
            // deployments. Only the normal external-share path opts in.
            const fingerprint = JSON.stringify({ ...positionBody(input.draft as Draft), prepareLink: input.prepareLink === true });
            if (publishReceipt.current?.fingerprint !== fingerprint)
              publishReceipt.current = {
                fingerprint,
                key: crypto.randomUUID(),
                prepareLink: input.prepareLink === true && dataRef.current.features?.atomicShare === true,
              };
            key = publishReceipt.current.key;
            input = { ...input, draftRevision: revision.current, prepareLink: publishReceipt.current.prepareLink };
          }
          const result = await actionV1(
            action,
            input,
            dataRef.current.challenges.find((c) => c.token === input.challenge)
              ?.replies || [],
            key,
          );
          if (action === "publish") {
            publishReceipt.current = null;
            const draft = input.draft as Draft;
            if (requestOwner === currentId.current) momentRecommendationCache.consume(requestOwner,draft.game.id,draft.plyIndex);
          }
          if (action === "profile" && requestOwner === currentId.current &&
              ("chesscom" in input || "lichess" in input)) momentRecommendationCache.refreshOwner(requestOwner);
          await refresh();
          return (result ?? true) as T;
        } catch (e) {
          if (
            e instanceof ApiError &&
            (e.status === 401 ||
              e.code === "DRAFT_CHANGED" ||
              e.code === "CSRF_INVALID")
          )
            await refresh();
          throw e;
        } finally {
          writes.current--;
        }
      }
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
  const needsName = data.needsName;
  const signIn = useCallback(
    (handle: string, existing: boolean, password?: string) =>
      act(needsName ? "name" : "demoLogin", { handle, existing, password }),
    [act, needsName],
  );
  const signOut = useCallback(() => act("logout"), [act]);
  const signOutAll = useCallback(() => act("logoutAll"), [act]);
  const editProfile = useCallback(
    (patch: Partial<Omit<Player, "id">>) =>
      act(
        "profile",
        Object.fromEntries(
          Object.entries(patch).map(([k, v]) => [k, v ?? null]),
        ),
      ),
    [act],
  );
  const deleteProfile = useCallback(
    (confirm: string) => act("delete", { confirm }),
    [act],
  );
  const clearWorkspace = useCallback(async () => {
    if (v1Mode) {
      await draftQueue.current;
      await v1Request("/me/workspace", "DELETE");
      await refresh();
      return;
    }
    clearLocal(currentId.current);
    setWorkspace({ games: [] });
  }, [refresh]);
  const save = useCallback(async (patch: Partial<Workspace>) => {
    if (v1Mode) {
      if (!("draft" in patch)) {
        setWorkspace(old => ({ ...old, ...patch }));
        return;
      }
      // A draft transition is a transaction from the UI's perspective. Do not
      // navigate until the server acknowledges it; ignore bootstrap workspace
      // snapshots from before or during the write.
      workspaceEpoch.current++;
      draftPending.current++;
      const draft = patch.draft;
      const owner = currentId.current;
      const command = draftQueue.current.catch(() => {}).then(async () => {
        if (owner !== currentId.current) throw Error("Your account changed. Select the position again.");
        if (draft) {
          const d = await v1Request<{ revision: number }>("/draft", "PUT", {
            ...positionBody(draft), expectedRevision: revision.current,
          });
          if (owner !== currentId.current) throw Error("Your account changed. Select the position again.");
          revision.current = d.revision;
        } else {
          await v1Request("/draft?expectedRevision=" + revision.current, "DELETE");
          if (owner !== currentId.current) throw Error("Your account changed.");
          revision.current = 0;
        }
        setWorkspace(old => ({ ...old, ...patch }));
        // A successful write invalidates the conditional bootstrap receipt too.
        lastPoll.current = null;
      }).finally(() => {
        if (owner === currentId.current) {
          workspaceEpoch.current++;
          draftPending.current = Math.max(0, draftPending.current - 1);
        }
      });
      draftQueue.current = command;
      try {
        await command;
      } catch (e) {
        // Rebase on the server's latest revision, but let the screen keep the
        // user's selection and explicitly retry rather than silently overwrite.
        if (owner === currentId.current && e instanceof ApiError && [401,409,403].includes(e.status)) await refresh();
        throw e;
      }
      return;
    }
    const next = { ...workspace, ...patch };
    try { sessionStorage.setItem(workspaceKey(currentId.current), JSON.stringify(next)); } catch {}
    setWorkspace(next);
  }, [workspace, refresh]);
  const publish = useCallback(
    (draft: Draft, prepareLink = false) => act<string>("publish", { draft, prepareLink }),
    [act],
  );
  const lockMove = useCallback(
    (share: string, uci: string) => act("lock", { share, uci }),
    [act],
  );
  const manage = useCallback(
    (challenge: string, action: "read" | "revoke") =>
      act(action === "read" ? "readChallenge" : "revoke", { challenge }),
    [act],
  );
  const isReady = ready && endpoint(loaded) === endpoint(path);
  return useMemo(
    () => ({
      ...data,
      ...workspace,
      sent: data.challenges.filter(
        (c) => c.owner === data.user?.id && !c.shareId,
      ),
      ready: isReady,
      initialized: ready,
      loadingError: loadFailure?.scope === endpoint(path) ? loadFailure.message : "",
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
    }),
    [
      data,
      workspace,
      isReady,
      ready, loadFailure, path,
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
    ],
  );
}
const Context = createContext<ReturnType<typeof useSocialApp> | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const app = useSocialApp(),
    path = usePathname();
  const privatePage =
    /^\/(home|games|create|inbox|responses|profile|people|requests|circles|talk|chat)(\/|$)/.test(
      path,
    );
  // Keep the signed-in header and its badges mounted across scoped
  // navigation. Never render a destination with the previous route's private
  // projection; only the neutral route shell remains while it loads.
  const publicShell = canRenderBeforeBootstrap(path);
  const tabPage = /^(?:\/home|\/inbox|\/games|\/responses|\/people|\/discover|\/profile|\/requests|\/requests\/sent)$/.test(path);
  return (
    <Context.Provider value={app}>
      {(app.initialized || publicShell) && <WebHeader path={path} signedIn={!!app.user && !app.guest} />}
      {app.ready && v1Mode && app.error && (
        <div
          role="status"
          className="fixed z-50 bottom-20 right-4 max-w-[18rem] rounded-xl border-2 border-ink bg-cream px-3 py-2 text-xs font-semibold shadow-hard-sm"
        >
          {app.error}{" "}
          <button className="underline" onClick={() => void app.refresh()}>
            Retry
          </button>
        </div>
      )}
      {!app.ready && !publicShell ? (
        <PhoneShell className="wide route-loading-shell" bg={/^\/(?:c|play|daily|inbox\/position)\//.test(path) ? "lime" : "cream"}>
          {app.user && tabPage && <TabHeader className="px-5" />}
          <div className="route-loading-content" aria-busy={!app.loadingError}>
            {app.loadingError ? <div className="route-loading-error">
              <p role="status">{app.loadingError}</p>
              <Button onClick={() => void app.refresh()}>Retry</Button>
            </div> : <><div className="route-loading-skeleton" aria-hidden="true"><span/><span/><span/></div><p className="sub" role="status">Loading…</p></>}
          </div>
          {app.user && tabPage && <BottomNav />}
        </PhoneShell>
      ) : (!app.user || (app.guest && !["/home","/profile/delete"].includes(path))) && privatePage ? (
        <PhoneShell>
          <div className="m-auto max-w-md space-y-6 p-6">
            <h1 className="title">
              Make it <em>yours.</em>
            </h1>
            <p>{app.guest ? "Save your guest account to create positions and keep your moves." : "Sign in to share chess positions and save your games."}</p>
            <Button
              href={signInHref(app.needsName ? "/username" : "/sign-in", path)}
            >
              {app.guest ? "Save my account" : app.needsName ? "Pick a name" : "Sign in"}
            </Button>
            <Button variant="ghost" href="/">
              Back home
            </Button>
          </div>
        </PhoneShell>
      ) : (
        <Fragment key={app.user?.id ?? "guest"}>{children}</Fragment>
      )}
    </Context.Provider>
  );
}
/** The app state when rendered inside AppProvider, otherwise null. */
export function useOptionalApp() {
  return useContext(Context);
}
export function useApp() {
  const value = useContext(Context);
  if (!value) throw Error("Missing AppProvider");
  return value;
}
/** Marks these activity items read once they're on screen (first 500). */
export function useMarkActivityRead(ids: string[]) {
  const { act } = useApp();
  const key = ids.slice(0, 500).join(",");
  useEffect(() => {
    if (key) void act("readActivity", { ids: key.split(",") }).catch(() => {});
  }, [act, key]);
}
