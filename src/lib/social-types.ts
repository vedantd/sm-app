import type { Player } from "./challenges";
import type { Challenge, Reply } from "./mock-data";
import type { Evaluation } from "./grading";
export type Person = Pick<Player, "id" | "handle">;
export type Friendship = {
  id: string;
  from: string;
  to: string;
  status: "pending" | "accepted" | "declined" | "cancelled";
  at: number;
};
export type SocialRequest = {
  id: string;
  kind: "friend" | "groupInvite" | "groupJoin";
  direction: "incoming" | "outgoing";
  status: "pending" | "accepted" | "declined" | "cancelled";
  person: Person;
  group?: { id: string; name: string; accessible: boolean };
  at: number;
};
export const pendingRequests = (
  requests: SocialRequest[],
  direction: SocialRequest["direction"],
) =>
  requests.filter((r) => r.status === "pending" && r.direction === direction);
export type Block = { id: string; from: string; to: string };
export type Member = {
  id: string;
  player: string;
  status: "invited" | "requested" | "active" | "left";
  joinedAt?: number;
  invitedBy: string;
  requestedAt?: number;
  requestKind?: "groupInvite" | "groupJoin";
  resolvedAt?: number;
  resolution?: "accepted" | "declined" | "cancelled";
  muted?: boolean;
};
export type Circle = {
  id: string;
  name: string;
  owner: string;
  invite: string;
  archived?: boolean;
  members: Member[];
};
export type CircleView = Omit<Circle, "invite" | "members"> & {
  invite?: string;
  members: Member[];
  myStatus?: Member["status"];
  muted?: boolean;
};
export type Share = {
  id: string;
  challenge: string;
  kind: "link" | "direct" | "circle";
  target?: string;
  eligible: Array<{ player: string; membership?: string }>;
  revoked?: boolean;
  at: number;
};
export type Delivery = {
  id: string;
  share: string;
  player: string;
  thread: string;
  read: boolean;
  dismissed?: boolean;
  posted?: boolean;
  at: number;
};
export type Message = {
  id: string;
  author: string;
  text: string;
  kind: "comment" | "reaction";
  at: number;
};
/** A plain conversation message. Stored with a canonical key: "person-<a>-<b>"
 * (sorted ids) or "group-<circle>". Views project it as the viewer's chat id. */
export type ChatMessage = {
  id: string;
  conversation: string;
  author: string;
  text: string;
  at: number;
};
export type Thread = {
  id: string;
  share: string;
  recipient?: string;
  messages: Message[];
  mutedBy: string[];
};
export type ThreadView = Thread & {
  title: string;
  audience: string;
  challenge: string;
  members: Person[];
  moves: Reply[];
  mine: boolean;
};
/** Only the position's author receives this view. One destination may contain
 * multiple recipients; one recipient may appear in multiple destinations. */
export type RecipientStatus =
  | "responded"
  | "opened"
  | "waiting"
  | "unavailable";
export type PositionRecipient = {
  person: Person;
  status: RecipientStatus;
  at: number;
};
export type PositionDestination = {
  id: string;
  kind: Share["kind"];
  name: string;
  linkScope?: "default" | "named" | "public" | "legacy";
  target?: string;
  at: number;
  open: boolean;
  threadId?: string;
  recipients: PositionRecipient[];
};
export type PositionTracking = {
  everShared: boolean;
  destinations: PositionDestination[];
};
export type LinkStats = {
  opens: number;
  picks?: number;
  signins: number;
  accepted: number;
  played: number;
  bySource: Record<string, number>;
};
export type ChallengeView = Challenge & {
  audience?: string;
  canonicalId?: string;
  shareId?: string;
  linkScope?: "default" | "named" | "public" | "legacy";
  accepted?: boolean;
  alreadyPlayed?: boolean;
  threadId?: string;
  linkId?: string;
  publicLinkId?: string;
  publicCollection?: string;
  publicListed?: boolean;
  progress?: string;
  unavailableReason?: string;
  sourceUnverified?: boolean;
  tracking?: PositionTracking;
  /** Public-link funnel totals, owner only. `bySource` counts opens per share channel. */
  linkStats?: LinkStats;
  /** Engine grades of the moves actually played; only after the viewer plays. */
  evaluation?: Evaluation;
  graded?: boolean;
};
export type DeliveryView = Delivery & {
  challenge: string;
  question: string;
  creator: Person;
  audience: string;
  circleId?: string;
  played: boolean;
  available: boolean;
  shared: boolean;
  progress?: string;
  owner?: boolean;
};
/** Sender-only projection of the individual destinations of a challenge. */
export type SentDelivery = DeliveryView & { peer: Person };
export type Activity = {
  id: string;
  player: string;
  actor: string;
  kind: "invite" | "move" | "comment" | "reaction" | "friend" | "circle";
  text: string;
  href: string;
  share?: string;
  thread?: string;
  circle?: string;
  chat?: string;
  read: boolean;
  at: number;
};
export type Preferences = {
  activity: boolean;
  invites: boolean;
  discussions: boolean;
  moments?: boolean;
};
export const defaultPreferences: Preferences = {
  activity: true,
  invites: true,
  discussions: true,
  moments: false,
};
export type SocialView = {
  user?: Player;
  needsName: boolean;
  guest?: boolean;
  demo: boolean;
  hostedDemo: boolean;
  google: boolean;
  players: Person[];
  challenges: ChallengeView[];
  current?: ChallengeView;
  /** The requested share exists but is closed; only the sender's handle is disclosed. */
  closedShare?: { token: string; creator: string };
  friends: Friendship[];
  requests: SocialRequest[];
  blocks: Block[];
  circles: CircleView[];
  circleInvite?: {
    id: string;
    name: string;
    owner: Person;
    status?: Member["status"];
  };
  deliveries: DeliveryView[];
  sentDeliveries: SentDelivery[];
  threads: ThreadView[];
  messages: ChatMessage[];
  activity: Activity[];
  preferences: Preferences;
  unread: number;
  profile?: Person;
  /** VAPID application server key; absent when web push is not configured. */
  pushKey?: string;
  /** Devices with push on for this account; never includes endpoints or keys. */
  pushDevices?: PushDevice[];
  /** Server-reported availability; engine challenges are off when the engine is down. */
  features?: { engineChallenges?: boolean; atomicShare?: boolean };
};
export type PushDevice = {
  id: string;
  label: string;
  platform: "ios" | "android" | "desktop";
  /** First 16 hex chars of sha256(endpoint); see thisDeviceTag(). */
  tag?: string;
  lastSuccessAt?: number | null;
  createdAt?: number | null;
};
export const emptyView: SocialView = {
  needsName: false,
  demo: false,
  hostedDemo: false,
  google: false,
  players: [],
  challenges: [],
  friends: [],
  requests: [],
  blocks: [],
  circles: [],
  deliveries: [],
  sentDeliveries: [],
  threads: [],
  messages: [],
  activity: [],
  preferences: defaultPreferences,
  unread: 0,
};
export function relationship(friends: Friendship[], a: string, b: string) {
  return friends.find(
    (f) => (f.from === a && f.to === b) || (f.from === b && f.to === a),
  );
}
