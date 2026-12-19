/** Staging adapter for the existing screens. Production V1 is selected explicitly at build time. */
import type { Game, Draft, Reply } from "../mock-data";
import type { SocialView } from "../social-types";
import type { Game as ApiGame } from "./v1";

export const v1Mode = process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1";
type Workspace = {games: ApiGame[]; draft: {gameId: string; plyIndex: number; question: string; note: string; includeLink: boolean} | null; revision: number};
export type Bootstrap = SocialView & {csrfToken?: string; workspace?: Workspace};
let csrf: string | undefined;
let identity: string | undefined;
export async function v1Request<T>(path: string, method="GET", body?: unknown, key?: string): Promise<T> {
  const headers: Record<string,string> = {};
  if (body!==undefined) headers["Content-Type"]="application/json";
  if (csrf && method!=="GET") headers["X-CSRF-Token"]=csrf;
  if (key) headers["Idempotency-Key"]=key;
  const response=await fetch("/api/v1"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(75_000)});
  if (response.status===204) return undefined as T;
  const result=await response.json();
  if (!response.ok) {
    if(response.status===401){csrf=undefined;identity=undefined;}
    throw Error(result.detail?.message || result.detail?.code?.replaceAll("_"," ") || "Request failed. Try again.");
  }
  return result as T;
}
export async function bootstrap(query:string) {
  const v=await v1Request<Bootstrap>("/bootstrap?"+query);
  return v;
}
export function applySession(v:Bootstrap){
  const id=v.user?.id; if(identity!==id)csrf=undefined;identity=id;csrf=v.csrfToken;
}
export function gameDto(g:ApiGame):Game {
  const side=g.side==="w"?"white":"black";
  const tc=g.timeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  return {id:g.id,opponent:side==="white"?g.black:g.white,side,source:g.provider,pgn:g.pgn||"",
    url:g.url||undefined,importedFor:g.username,result:g.result==="1/2-1/2"?"DRAW":g.result===(side==="white"?"1-0":"0-1")?"WON":"LOST",
    timeControl:tc?(Number(tc[1])/60)+" min"+(Number(tc[2])?" + "+tc[2]+" sec":""):"Standard",
    playedAgo:g.finishedAt?new Date(g.finishedAt).toLocaleDateString():"Imported"};
}
export function convertWorkspace(w:Workspace) {
  const games=w.games.map(gameDto);
  const game=games.find(g=>g.id===w.draft?.gameId);
  return {games,draft:w.draft&&game?{game,plyIndex:w.draft.plyIndex,question:w.draft.question,note:w.draft.note,includeLink:w.draft.includeLink}:undefined};
}
export function positionBody(d:Draft){return {gameId:d.game.id,plyIndex:d.plyIndex,question:d.question,note:d.note,includeLink:d.includeLink};}
export async function importV1(source:Game["source"],username:string,options:{url?:string;month?:string;pgn?:string}={}){
  const data=await v1Request<{games:ApiGame[]}>("/games/import","POST",{mode:options.pgn?"pgn":options.url?"link":"player",provider:source,username,
    ...options,saveShortcut:source!=="pgn"});
  if(!data.games.length)throw Error("No finished standard games found.");
  return data.games.map(gameDto);
}
export async function actionV1(action:string,input:Record<string,unknown>,replies:Reply[]=[],publishKey?:string):Promise<unknown>{
  const id=(key:string)=>encodeURIComponent(String(input[key]));
  switch(action){
    case "name":return v1Request("/me/username","PUT",{handle:input.handle});
    case "logout":case "logoutAll":return v1Request("/auth/"+(action==="logout"?"logout":"logout-all"),"POST");
    case "profile":return v1Request("/me","PATCH",input);
    case "delete":return v1Request("/me","DELETE",{confirm:input.confirm});
    case "publish":return (await v1Request<{id:string}>("/challenges","POST",{...positionBody(input.draft as Draft),draftRevision:input.draftRevision},publishKey)).id;
    case "makeLink":return (await v1Request<{shareId:string}>(`/challenges/${id("challenge")}/shares/link`,"POST")).shareId;
    case "send":return v1Request(`/challenges/${id("challenge")}/shares`,"POST",{targetUserIds:input.targets||[],groupIds:input.circles||[]});
    case "accept":case "attach":return v1Request(`/shares/${id("share")}/accept`,"POST");
    case "lock":return v1Request(`/shares/${id("share")}/attempts`,"POST",{uci:input.uci});
    case "revoke":return v1Request(`/challenges/${id("challenge")}/shares/link`,"DELETE");
    case "close":return v1Request(`/challenges/${id("challenge")}/close`,"POST");
    case "readChallenge":return v1Request(`/responses/${id("challenge")}/read`,"POST",{attemptIds:replies.filter(r=>!r.read&&r.id).map(r=>r.id)});
    case "attachEval":case "attachGameEval":return undefined; // optional server engine feature disabled; never store browser grades
    case "demoLogin":throw Error("Sign in with Google.");
    default:return (await v1Request<{value:unknown}>("/compat/actions/"+encodeURIComponent(action),"POST",{input})).value ?? true;
  }
}
