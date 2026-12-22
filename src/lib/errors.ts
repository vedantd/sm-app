/** Friendly text for every error code the backend or the /api/v1 proxy can return. Raw codes never reach the screen. */
export type ErrorAction = "signIn" | "retry" | "pgn";

const FALLBACK = "Something went wrong. Try again.";
const OFFLINE = "Can’t reach SameMove. Check your connection and try again.";
const SIGN_IN = "You’ve been signed out. Sign in to continue.";
const CLOSED = "This position is closed.";
const PROVIDER = "Chess.com or Lichess isn’t responding. Try again, or paste the PGN.";

const map: Record<string, [string, ErrorAction?]> = {
  GUEST_ACCOUNT_REQUIRED: ["Save your guest account with Google to use this feature."],
  GUEST_EXISTING_ACCOUNT: ["That Google account already exists. Your guest moves are still here; use a new Google account to save them, or sign out to open the existing account."],
  INVALID_NICKNAME: ["Use 2–12 letters, numbers or underscores for your nickname."],
  ALREADY_SIGNED_IN: ["You’re already signed in. Refresh to continue."],
  AUTH_REQUIRED: [SIGN_IN, "signIn"],
  USERNAME_REQUIRED: ["Pick a username to continue.", "signIn"],
  REAUTH_REQUIRED: ["For your safety, confirm your Google account first."],
  REAUTH_ACCOUNT_MISMATCH: ["That’s a different Google account. Use the one you signed up with."],
  ACCOUNT_UNAVAILABLE: ["This account isn’t available."],
  OAUTH_FLOW_INVALID: ["Sign-in didn’t finish. Try again."],
  OAUTH_CANCELLED: ["Google sign-in was interrupted. Try again."],
  CSRF_INVALID: ["Your session refreshed. Try again.", "retry"],
  ORIGIN_INVALID: ["Your session refreshed. Try again.", "retry"],

  RATE_LIMITED: ["Too many tries. Wait a moment and try again."],
  BUSY: ["SameMove is busy. Try again in a few seconds.", "retry"],
  TEMPORARILY_UNAVAILABLE: ["SameMove is briefly unavailable. Try again.", "retry"],
  BACKEND_UNAVAILABLE: [OFFLINE, "retry"],
  BACKEND_NOT_CONFIGURED: ["SameMove is briefly unavailable. Try again.", "retry"],
  INVALID_BACKEND_REDIRECT: [FALLBACK, "retry"],
  INTERNAL_ERROR: [FALLBACK, "retry"],
  IDEMPOTENCY_CONFLICT: ["That was already sent. Refresh to see it.", "retry"],
  REQUEST_TOO_LARGE: ["That’s too large to send."],
  BODY_TOO_LARGE: ["That’s too large to send."],
  JSON_REQUIRED: [FALLBACK],
  INVALID_INPUT: ["Check what you entered and try again."],
  UNKNOWN_ACTION: [FALLBACK],
  NOT_FOUND: ["We couldn’t find that. It may have been removed."],
  PUSH_UNAVAILABLE: ["Notifications aren’t available right now."],
  INVALID_PUSH_ENDPOINT: ["This browser couldn’t set up notifications."],

  INVALID_CHESS_USERNAME: ["Enter a valid Chess.com or Lichess username."],
  PROVIDER_PLAYER_NOT_FOUND: ["No player with that username."],
  PROVIDER_RATE_LIMITED: ["Chess.com or Lichess is limiting requests. Wait a minute and try again.", "pgn"],
  PROVIDER_UNAVAILABLE: [PROVIDER, "pgn"],
  PROVIDER_TIMEOUT: [PROVIDER, "pgn"],
  PROVIDER_INVALID_RESPONSE: [PROVIDER, "pgn"],
  PROVIDER_RESPONSE_TOO_LARGE: [PROVIDER, "pgn"],
  GAME_NOT_FOUND: ["We couldn’t find that game. Check the link, or paste the PGN.", "pgn"],
  GAME_NOT_YOURS: ["Change your saved username in Profile to import someone else’s games."],
  CHESS_USERNAME_CHANGED: ["Your saved username changed. Try again."],
  INVALID_GAME_LINK: ["Paste a Chess.com or Lichess game link."],
  INVALID_PGN: ["That PGN couldn’t be read. Paste one finished game."],
  UNSUPPORTED_VARIANT: ["Only standard chess games work for now."],
  INVALID_PAGE: [FALLBACK],
  INVALID_PLY: ["Pick a move from the game."],

  DRAFT_CHANGED: ["Your draft changed in another tab. Check it, then send."],
  CHOOSE_AUDIENCE: ["Choose a friend or group first."],
  TOO_MANY_AUDIENCES: ["Choose fewer friends and groups."],
  TOO_MANY_RECIPIENTS: ["Send to at most 100 people at once."],
  POSITION_AUDIENCE_LIMIT: ["This position has reached the most people it can go to."],
  LINK_ROTATION_LIMIT: ["You’ve reset this link too often. Try again later."],
  LINK_AUDIENCE_LIMIT: ["Disable an unused link before creating another."],
  INVALID_LINK_LABEL: ["Use a shorter link name without special control characters."],
  CHALLENGE_UNAVAILABLE: [CLOSED],
  CHALLENGE_CLOSED: [CLOSED],
  ACCEPT_REQUIRED: ["Open the position again to play.", "retry"],
  ALREADY_PLAYED: ["You already played this position."],
  OWNER_CANNOT_PLAY: ["You sent this position, so you can’t play it."],
  NOT_YOUR_TURN: ["It’s not your move in this position."],
  ENGINE_BUSY: ["The defender is busy. Try again shortly.", "retry"],
  ENGINE_UNAVAILABLE: ["The defender is temporarily unavailable. Retry this move.", "retry"],
  FEATURE_DISABLED: ["Prove your idea is turned off right now. Send it as a one-move challenge instead."],
  LINE_CHANGED: ["Your challenge advanced in another tab. Reloading it to continue."],
  LINE_REQUIRED: ["Play the defense challenge before submitting."],
  MOVE_CHALLENGE: ["This is a one-move challenge."],
  ILLEGAL_LINE: ["The intended line contains an illegal move."],
  ILLEGAL_MOVE: ["That move isn’t legal here."],

  INVALID_HANDLE: ["Usernames use 3–20 letters, numbers or underscores."],
  HANDLE_TAKEN: ["That username is taken."],
  PUBLIC_PROFILE_REQUIRED: ["A profile must be available to follow."],
  PUBLIC_PROFILE_ALWAYS_ON: ["SameMove profiles are public. You can remove individual positions from your profile."],
  FOLLOW_LIMIT: ["You can follow up to 1,000 people during the beta."],
  FRIENDS_ONLY: ["You can only do that with friends."],
  FRIEND_LIMIT: ["You’ve reached the friend limit."],
  PENDING_REQUEST_LIMIT: ["You have too many pending requests. Wait for some replies."],
  RECENTLY_DECLINED: ["They declined recently. Try again in a few days."],
  REQUEST_CHANGED: ["This request changed. Refresh to see it.", "retry"],
  INVITE_NOT_ALLOWED: ["You can’t invite this person."],
  INVITE_EXPIRED: ["This invite has expired. Ask for a new one."],
  MEMBERSHIP_FORBIDDEN: ["Only group members can do that."],
  GROUP_UNAVAILABLE: ["This group isn’t available."],
  GROUP_ARCHIVED: ["This group is archived."],
  GROUP_FULL: ["This group is full."],
  GROUP_LIMIT: ["You’ve reached the group limit."],
  GROUP_MEMBERSHIP_LIMIT: ["You’re in the most groups you can join."],
  THREAD_UNAVAILABLE: ["This conversation isn’t available."],
  INVALID_TEXT: ["Write a message first."],
  INVALID_REACTION: [FALLBACK],
  INVALID_REPORT: ["Choose a reason for the report."],
  CONFIRMATION_MISMATCH: ["Type your username exactly to confirm."],
  INVALID_CONVERSATION: [FALLBACK],
  INVALID_DECISION: [FALLBACK],
  INVALID_ID: ["We couldn’t find that. It may have been removed."],
  INVALID_IDS: [FALLBACK],
  INVALID_OWNER: [FALLBACK],
  INVALID_PREFERENCE: [FALLBACK],
  INVALID_PURPOSE: [FALLBACK],
  INVALID_TARGET: [FALLBACK],
  INVALID_TARGETS: [FALLBACK],
};

const actionByText = new Map<string, ErrorAction>();
for (const [text, action] of Object.values(map)) if (action) actionByText.set(text, action);

/** The sentence to show for a code. A specific server message is kept only for codes we don't know. */
export function errorText(code?: string, serverMessage?: string) {
  if (code && map[code]) return map[code][0];
  const generic = code && serverMessage?.toLowerCase() === code.replaceAll("_", " ").toLowerCase();
  if (serverMessage && !generic && !/^[A-Z_]+$/.test(serverMessage)) return serverMessage;
  return FALLBACK;
}

/** What the user can do about an error, found from its text so every Feedback can offer it. */
export function errorAction(text: string): ErrorAction | undefined {
  return actionByText.get(text);
}

/** Readable text for anything thrown: API errors, network failures, timeouts. */
export function errorMessage(error: unknown) {
  if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError"))
    return "That took too long. Try again.";
  if (error instanceof TypeError)
    return /fetch|network|load failed/i.test(error.message) ? OFFLINE : FALLBACK;
  if (error instanceof Error && error.message) return error.message;
  return FALLBACK;
}

/** One wording per situation, shared by every screen that hits it. */
export const ENGINE_FAILED = "Stockfish couldn’t run in this browser. Try again.";
export const NO_GAMES = "No finished games found. Play one, or paste a PGN.";
export const PROVIDER_DOWN = PROVIDER;
export const LOAD_FAILED = "Couldn’t load SameMove. Try again.";
actionByText.set(OFFLINE, "retry");
actionByText.set(NO_GAMES, "pgn");
actionByText.set(LOAD_FAILED, "retry");
