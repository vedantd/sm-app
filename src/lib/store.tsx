"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  defaultInbox,
  MAYA_CHALLENGE_ID,
  type Challenge,
  type InboxItem,
} from "./mock-data";

export type SessionUser = {
  handle: string;
  signedIn: boolean;
  chesscom?: string;
  lichess?: string;
};

export type AttemptRecord = {
  challengeId: string;
  san: string;
  uci: string;
  same: boolean;
};

export type DraftChallenge = {
  gameId: string;
  opponent: string;
  plyIndex: number;
  fen: string;
  answerSan: string;
  moveNumber: number;
  sideToMove: "w" | "b";
  question: string;
  token: string;
  pgn: string;
};

type AppState = {
  user: SessionUser | null;
  attempts: Record<string, AttemptRecord>;
  inbox: InboxItem[];
  draft: DraftChallenge | null;
  created: Challenge[];
  signIn: (handle: string) => void;
  signOut: () => void;
  connectChesscom: (username: string) => void;
  connectLichess: (username: string) => void;
  lockMove: (challengeId: string, san: string, uci: string, answerSan: string) => AttemptRecord;
  getAttempt: (challengeId: string) => AttemptRecord | undefined;
  setDraft: (draft: DraftChallenge | null) => void;
  publishDraft: () => Challenge | null;
  markInboxRead: () => void;
};

const STORAGE_KEY = "samemove-mock-v1";

const AppContext = createContext<AppState | null>(null);

type Persisted = {
  user: SessionUser | null;
  attempts: Record<string, AttemptRecord>;
  inbox: InboxItem[];
  created: Challenge[];
};

function loadPersisted(): Persisted {
  if (typeof window === "undefined") {
    return { user: null, attempts: {}, inbox: defaultInbox, created: [] };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { user: null, attempts: {}, inbox: defaultInbox, created: [] };
    const parsed = JSON.parse(raw) as Persisted;
    return {
      user: parsed.user ?? null,
      attempts: parsed.attempts ?? {},
      inbox: parsed.inbox?.length ? parsed.inbox : defaultInbox,
      created: parsed.created ?? [],
    };
  } catch {
    return { user: null, attempts: {}, inbox: defaultInbox, created: [] };
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [attempts, setAttempts] = useState<Record<string, AttemptRecord>>({});
  const [inbox, setInbox] = useState<InboxItem[]>(defaultInbox);
  const [draft, setDraft] = useState<DraftChallenge | null>(null);
  const [created, setCreated] = useState<Challenge[]>([]);

  useEffect(() => {
    const data = loadPersisted();
    setUser(data.user);
    setAttempts(data.attempts);
    setInbox(data.inbox);
    setCreated(data.created);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const payload: Persisted = { user, attempts, inbox, created };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }, [hydrated, user, attempts, inbox, created]);

  const signIn = useCallback((handle: string) => {
    const clean = handle.replace(/^@/, "").trim().toLowerCase() || "vedant";
    setUser((prev) => ({
      handle: clean,
      signedIn: true,
      chesscom: prev?.chesscom ?? "vedant64",
      lichess: prev?.lichess,
    }));
  }, []);

  const signOut = useCallback(() => {
    setUser(null);
  }, []);

  const connectChesscom = useCallback((username: string) => {
    setUser((prev) =>
      prev
        ? { ...prev, chesscom: username }
        : { handle: "vedant", signedIn: true, chesscom: username },
    );
  }, []);

  const connectLichess = useCallback((username: string) => {
    setUser((prev) =>
      prev
        ? { ...prev, lichess: username }
        : { handle: "vedant", signedIn: true, lichess: username },
    );
  }, []);

  const lockMove = useCallback(
    (challengeId: string, san: string, uci: string, answerSan: string) => {
      const record: AttemptRecord = {
        challengeId,
        san,
        uci,
        same: san.replace(/[+#]/g, "") === answerSan.replace(/[+#]/g, ""),
      };
      setAttempts((prev) => ({ ...prev, [challengeId]: record }));
      return record;
    },
    [],
  );

  const getAttempt = useCallback(
    (challengeId: string) => attempts[challengeId],
    [attempts],
  );

  const publishDraft = useCallback(() => {
    if (!draft || !user) return null;
    const id = `created-${draft.gameId}-${draft.plyIndex}`;
    const challenge: Challenge = {
      id,
      token: draft.token,
      creator: user.handle,
      label: `${user.handle.toUpperCase()} / VS ${draft.opponent.toUpperCase()}`,
      question: draft.question || "What would you play?",
      teaser: draft.question || "Your move?",
      fen: draft.fen,
      sideToMove: draft.sideToMove,
      moveNumber: draft.moveNumber,
      answerSan: draft.answerSan,
      answerUci: "",
      endingFen: draft.fen,
      endingLabel: "YOUR MOVE",
      endingMoves: draft.answerSan,
      gamePgn: draft.pgn,
      friends: [
        {
          handle: "Maya",
          move: draft.answerSan,
          same: true,
          note: "Maya matched your line.",
        },
        {
          handle: "Leo",
          move: "O-O",
          same: false,
          note: "Leo castled. Maya took the pawn, too.",
        },
      ],
      revealCopySame: "Same move.",
      revealCopyDiff: "Different lines.",
    };
    setCreated((prev) => [challenge, ...prev.filter((c) => c.id !== id)]);
    setInbox((prev) => [
      {
        id: `inbox-${id}`,
        kind: "new",
        question: challenge.question,
        meta: `MOVE ${draft.moveNumber} / VS ${draft.opponent.toUpperCase()}`,
        people: "Maya & Leo",
        subtitle: "2 replies · just now",
        challengeId: id,
      },
      ...prev.filter((i) => i.challengeId !== id),
    ]);
    return challenge;
  }, [draft, user]);

  const markInboxRead = useCallback(() => {
    /* mock: no-op visual for now */
  }, []);

  const value = useMemo(
    () => ({
      user,
      attempts,
      inbox,
      draft,
      created,
      signIn,
      signOut,
      connectChesscom,
      connectLichess,
      lockMove,
      getAttempt,
      setDraft,
      publishDraft,
      markInboxRead,
    }),
    [
      user,
      attempts,
      inbox,
      draft,
      created,
      signIn,
      signOut,
      connectChesscom,
      connectLichess,
      lockMove,
      getAttempt,
      publishDraft,
      markInboxRead,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}

export function challengeFromStore(
  created: Challenge[],
  idOrToken: string,
): Challenge | undefined {
  return (
    created.find((c) => c.id === idOrToken || c.token === idOrToken) ??
    (idOrToken === MAYA_CHALLENGE_ID ? undefined : undefined)
  );
}
