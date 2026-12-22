import { v1Request } from "./api/compat";
import type { Achievement } from "./milestones";

/** Public cards intentionally contain no answers, game IDs, notes or private audience data. */
export type PublicPosition = {
  id: string;
  token: string;
  creator: string;
  question: string;
  fen: string;
  sideToMove: "w" | "b";
  moveNumber: number;
  challengeMode?: "move" | "engine";
  publishedAt: number;
  collection?: string;
  plays: number;
  played: boolean;
  own: boolean;
};
export type PublicPerson = { id: string; handle: string };
export type Page<T> = { items: T[]; nextOffset: number | null };
export type PublicProfile = PublicPerson & Page<PublicPosition> & {
  enabled: boolean;
  own: boolean;
  isFollowing: boolean;
  canFollow: boolean;
  achievements?: Achievement[];
  collections?: {name:string;positions:number}[];
  stats: { positions: number; movesReceived: number; playersReached: number; followers: number; following: number };
};
export type DiscoverOrder = "for-you" | "following" | "popular" | "recent";
export type NetworkOrder = "followers" | "following";
export const publicProfileHref = (handle: string) => "/u/" + encodeURIComponent(handle);
export const positionHref = (p: PublicPosition) => p.own ? "/responses/" + p.id : "/c/" + p.token + "?s=disc";
export const profilePath = (handle: string) => "/public/profiles/" + encodeURIComponent(handle.toLowerCase());
export const publicProfile = (handle: string, order: "recent" | "popular", offset: number, signal?: AbortSignal, collection?:string) =>
  v1Request<PublicProfile>(`${profilePath(handle)}?order=${order}&offset=${offset}${collection?"&collection="+encodeURIComponent(collection):""}`, "GET", undefined, undefined, signal);
export const discoverPositions = (order: DiscoverOrder, offset: number, signal?: AbortSignal) =>
  v1Request<Page<PublicPosition>>(`/public/positions?order=${order}&offset=${offset}`, "GET", undefined, undefined, signal);
export const networkPeople = (handle: string, direction: NetworkOrder, offset: number, signal?: AbortSignal) =>
  v1Request<Page<PublicPerson>>(`${profilePath(handle)}/${direction}?offset=${offset}`, "GET", undefined, undefined, signal);
export const searchPublicPeople = (q: string, signal?: AbortSignal) =>
  v1Request<{ items: PublicPerson[] }>("/public/people?q=" + encodeURIComponent(q), "GET", undefined, undefined, signal);
export const changeFollow = (handle: string, following: boolean) =>
  v1Request(`${profilePath(handle)}/follow`, following ? "PUT" : "DELETE");
export const changeListing = (id: string, listed: boolean, collection?:string) =>
  v1Request(`/challenges/${encodeURIComponent(id)}/listing`, listed ? "PUT" : "DELETE", listed && collection!==undefined ? {collection}:undefined);

export const suggestedPeople = (signal?: AbortSignal) => v1Request<{items: (PublicPerson & {positions:number})[]}>("/public/suggested-people", "GET", undefined, undefined, signal);
