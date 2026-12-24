import { highlightDraft } from "../src/lib/highlight-draft";
import type { Game } from "../src/lib/mock-data";
import { highlightReplay } from "../src/lib/board-motion";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { classifyMove } from "../src/lib/moment-quality";
import * as assert from "node:assert/strict";
import { lineMoments, readGame } from "../src/lib/chess-utils";
import { confirmMoment, confirmSuggestion, isSacrifice, rankEpisodes, suggestMoments, tagStyle, shareable, type MomentTag } from "../src/lib/moments";
import type { MoveEval } from "../src/lib/mock-data";

const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const scholar = lineMoments(start, [
  "e2e4",
  "e7e5",
  "d1h5",
  "b8c6",
  "f1c4",
  "g8f6",
  "h5h7",
]);
const flat = (n: number): { cp?: number; mate?: number }[] =>
  Array.from({ length: n + 1 }, () => ({ cp: 0 }));
function only(
  moves = scholar,
  evals: { cp?: number; mate?: number }[],
  tops: [number, MoveEval[]][],
) {
  return suggestMoments(moves, "w", evals, new Map(tops), 10);
}

test("ordinary blunders, missed wins, and mate in one are not shareable on score alone", () => {
  const evals = flat(scholar.length);
  evals[2] = { cp: 30 };
  evals[3] = { cp: -300 };
  assert.deepEqual(only(scholar, evals, [
    [2, [{ uci: "g1f3", san: "Nf3", cp: 30 }, { uci: "b1c3", san: "Nc3", cp: 25 }]],
  ]), []);
  evals[6] = { mate: 1 };
  evals[7] = { cp: 100 };
  assert.deepEqual(only(scholar, evals, [[6, [{ uci: "h5f7", san: "Qxf7#", mate: 1 }]]]), []);
  const mating = lineMoments(start, ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"]);
  const played = flat(mating.length);
  played[6] = { mate: 1 };
  played[7] = { cp: 10000 };
  assert.deepEqual(only(mating, played, [[6, [{ uci: "h5f7", san: "Qxf7#", mate: 1 }]]]), []);
  const win = flat(scholar.length);
  win[4] = { cp: 500 };
  win[5] = { cp: 50 };
  assert.deepEqual(only(scholar, win, [[4, [{ uci: "d2d4", san: "d4", cp: 500 }]]]), []);
});

test("a best move that leaves a piece en prise is a sacrifice", () => {
  const line = lineMoments(start, ["e2e4", "e7e5", "g1f3", "b8c6", "f3e5"]);
  assert.equal(isSacrifice(line[4]), true);
  assert.equal(isSacrifice(line[2]), false);
  assert.equal(isSacrifice(line[0]), false);
  const [s] = only(line, flat(line.length), [
    [4, [{ uci: "f3e5", san: "Nxe5", cp: 40 }, {uci:"f1b5", san:"Bb5",cp:-200}]],
  ]);
  assert.equal(s.tag, "sacrifice");
  assert.equal(s.question, "I sacked here. Would you?");
});

test("finding a genuinely standout move is worthwhile; generic advantage is not", () => {
  assert.deepEqual(only(scholar,flat(scholar.length),[
    [0,[{uci:"e2e4",san:"e4",cp:0},{uci:"a2a3",san:"a3",cp:-300}]],
  ]),[]); // fake gap on routine opening development
  const quiet = lineMoments("4k3/8/8/8/8/8/6P1/4K3 w - - 0 20", ["g2g4"]);
  assert.deepEqual(only(quiet,flat(quiet.length),[
    [0,[{uci:"g2g4",san:"g4",cp:0},{uci:"g2g3",san:"g3",cp:-300}]],
  ]), []); // large gap alone is insufficient
  const evals = flat(scholar.length);
  evals[2] = { cp: 250 };
  evals[3] = { cp: 240 };
  const punish = only(scholar, evals, [
    [2, [{ uci: "d1h5", san: "Qh5", cp: 250 }, { uci: "g1f3", san: "Nf3", cp: 240 }]],
  ]);
  assert.deepEqual(punish,[]);
});

test("quiet games suggest nothing; two strong candidates still yield only one", () => {
  assert.deepEqual(only(scholar, flat(scholar.length), []), []);
  const moves = lineMoments("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1", ["f7e7", "h8g8", "e7f7"]);
  const ranked = suggestMoments(moves, "w", flat(moves.length), new Map([
    [0, [{uci:"f7e7",san:"Qe7",mate:2},{uci:"f7d7",san:"Qd7",cp:50}]],
    [2, [{uci:"e7f7",san:"Qf7",mate:3},{uci:"e7d7",san:"Qd7",cp:50}]],
  ]), 10);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].index, 2);
  assert.ok(Object.values(tagStyle).every((t) => t.label && t.color));
});

test("a quick-scan tag is re-checked against a full analysis", () => {
  const m = lineMoments("4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 20",["e1e2"])[0];
  const full = (cp: number[]) => ({
    engine: "test", depth: 12, best: "e1e2",
    moves: [{uci:"e1e2",san:"Ke2",cp:cp[0]}, {uci:"c4d5",san:"cxd5",cp:cp[1]}],
  });
  assert.equal(confirmMoment("onlyMove", m, full([100, -200])), true);
  assert.equal(confirmMoment("onlyMove", m, full([30, 20])), false);
  assert.equal(confirmMoment("blunder", m, full([30, 20])), false);
  assert.equal(tagStyle.sacrifice.label, "Possible sacrifice");
});

type Fixture={name:string;fen:string;history:string[];best:string;kind:string;routine:boolean};
const fixtures=JSON.parse(readFileSync("backend/tests/fixtures/moment_quality.json","utf8")) as Fixture[];
for(const f of fixtures) {
  test("shared quality policy: "+f.name,()=>{
    const moves=lineMoments(f.fen,[...f.history,f.best]);
    const m=moves.at(-1)!;
    const previous=moves.at(-2);
    const quality=classifyMove(m.before,m.uci,previous);
    assert.equal(quality.kind,f.kind);
    assert.equal(quality.routine,f.routine);
    const alt = new Chess(m.before).moves({verbose:true}).find(x=>x.lan!==m.uci);
    if (f.routine && alt) {
      const top=[{uci:m.uci,san:m.san,cp:200},{uci:alt.lan,san:alt.san,cp:-300}];
      const evals=flat(moves.length);
      assert.deepEqual(suggestMoments(moves,m.color,evals,new Map([[m.index,top]])),[]);
      assert.equal(confirmMoment("onlyMove",m,{engine:"test",depth:12,best:m.uci,moves:top},previous),false);
      const miss=lineMoments(f.fen,[...f.history,alt.lan]);
      assert.deepEqual(suggestMoments(miss,m.color,evals,new Map([[m.index,top]])),[]);
    }
  });
}

test("quiet solution with a tempting losing material grab is a plausible decision",()=>{
  const moves=lineMoments("4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 20",["e1e2"]);
  const top=[{uci:"e1e2",san:"Ke2",cp:100},{uci:"c4d5",san:"cxd5",cp:-200}];
  const [s]=suggestMoments(moves,"w",flat(moves.length),new Map([[0,top]]));
  assert.equal(s.tag,"onlyMove");
  assert.equal(confirmMoment("onlyMove",moves[0],{engine:"test",depth:12,best:"e1e2",moves:top}),true);
});


test("found mate requires the played move to mate within three, even when not in MultiPV", () => {
  // Mock shallow engine scores for the same non-mating move in both colors.
  const fen = "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1";
  for (const side of ["w", "b"] as const) {
    const moves = lineMoments(side === "w" ? fen : "8/8/8/8/8/6k1/5q2/7K b - - 0 1",
      [side === "w" ? "f7e7" : "f2e2"]);
    const m = moves[0];
    const alternative = {uci: side === "w" ? "f7d7" : "f2d2", san: "Qd7", cp: 50};
    const otherMate = {uci: side === "w" ? "f7f8" : "f2f1", san: "Qf8#", mate: 2};
    const sign = side === "w" ? 1 : -1;
    const testScore = (distance: number, inTop: boolean) => suggestMoments(
      moves, side, [{mate: sign * 2}, {mate: sign * (distance - 1)}],
      new Map([[0, inTop ? [{uci: m.uci, san: m.san, mate: distance}, alternative] : [otherMate, alternative]]]),
    );
    for (const inTop of [true, false]) {
      assert.equal(testScore(3, inTop)[0]?.tag, "foundMate");
      assert.deepEqual(testScore(4, inTop), []);
      assert.deepEqual(testScore(5, inTop), []);
    }
    const confirmed = (distance: number) => confirmMoment("foundMate", m, {
      engine: "test", depth: 12, best: m.uci,
      moves: [{uci: m.uci, san: m.san, mate: distance}, alternative],
    });
    assert.equal(confirmed(3), true);
    assert.equal(confirmed(4), false);
  }
});


const shareBar = JSON.parse(readFileSync("backend/tests/fixtures/moment_share_bar.json","utf8")) as {
  name: string; tag: MomentTag; kind: string; mate: number | null; secondMate: number | null;
  gap: number; drop: number; distractor: boolean; share: boolean;
}[];
for (const f of shareBar) {
  test("shared share bar: " + f.name, () => {
    assert.equal(shareable(f.tag,f.kind,f.mate ?? undefined,f.secondMate ?? undefined,
      f.gap,f.drop,f.distractor),f.share && ["foundMate","sacrifice","onlyMove"].includes(f.tag));
  });
}

const episode = JSON.parse(readFileSync("backend/tests/fixtures/moment_episodes.json","utf8")) as {
  start:string; moves:string[]; side:"b"; expectedIndex:number; quick:{index:number;top:MoveEval[]}[];
};
test("real-game exchange sacrifice outranks the mating execution",()=>{
  const moves = lineMoments(episode.start,episode.moves);
  const tops = new Map(episode.quick.map(q=>[q.index,q.top]));
  const [result] = suggestMoments(moves,episode.side,flat(moves.length),tops);
  assert.equal(result.index,episode.expectedIndex);
  assert.equal(result.tag,"sacrifice");
  const m=moves[result.index];
  assert.equal(confirmMoment("sacrifice",m,{engine:"test",depth:16,best:m.uci,moves:tops.get(m.index)!},moves[m.index-1]),true);
});

test("episode ranking links an accepted offer to its payoff, not unrelated nearby moments",()=>{
  const moves=lineMoments(episode.start,episode.moves);
  const setup={index:47,tag:"sacrifice" as const,kind:"exchangeSacrifice",impact:85,pv:["e8e5","g2g4"],
    playedBest:true,question:"",note:"",best:324,played:324};
  const mate={index:49,tag:"foundMate" as const,kind:"mate",impact:94,pv:["g7e5"],
    playedBest:true,question:"",note:"",best:9997,played:9997};
  assert.deepEqual(rankEpisodes([mate,setup],moves).map(s=>s.index),[47]);
  assert.deepEqual(rankEpisodes([{...mate,tag:"missedMate"},setup],moves).map(s=>s.index),[47]);
  const other=moves.map(m=>m.index===48?{...m,to:"g4" as const}:m);
  assert.deepEqual(rankEpisodes([mate,setup],other).map(s=>s.index),[49,47]);
  const fork={...setup,tag:"onlyMove" as const,kind:"quietFork",pv:moves.slice(47,50).map(m=>m.uci)};
  assert.deepEqual(rankEpisodes([mate,fork],moves).map(s=>s.index),[47]);
  assert.deepEqual(rankEpisodes([mate,{...fork,kind:"quiet"}],moves).map(s=>s.index),[49,47]);
  assert.deepEqual(rankEpisodes([mate],moves).map(s=>s.index),[49]);
});

const clockFixtures=JSON.parse(readFileSync("backend/tests/fixtures/moment_clocks.json","utf8")) as {
  name:string;pgn:string;expected:number[];
}[];
for(const f of clockFixtures) {
  test("shared clock evidence: "+f.name,()=>{
    const moves=readGame(f.pgn).moves;
    assert.deepEqual(moves.map(m=>m.clockBoost),f.expected);
  });
}
test("owner clock evidence is optional, bounded and aligned",()=>{
  const raw=clockFixtures[0];
  const replay=raw.pgn.replace(/\{[^}]*\}/g,"").replace(/\[TimeControl "[^"]*"\]\n/,"");
  assert.deepEqual(readGame(replay).moves.map(m=>m.clockBoost),raw.expected.map(()=>0));
  assert.deepEqual(readGame(replay,raw.expected).moves.map(m=>m.clockBoost),raw.expected);
  assert.deepEqual(readGame(replay,raw.expected.map(()=>100)).moves.map(m=>m.clockBoost),raw.expected.map(()=>0));
  assert.deepEqual(readGame(replay,[8]).moves.map(m=>m.clockBoost),raw.expected.map(()=>0));
});
test("clock bonus only affects ordering of already eligible decisions",()=>{
  const moves=lineMoments("4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 20",["c4d5"]);
  moves[0].clockBoost=8;
  assert.deepEqual(suggestMoments(moves,"w",flat(moves.length),new Map([[0,[
    {uci:"c4d5",san:"cxd5",cp:300},{uci:"e1e2",san:"Ke2",cp:-300}
  ]]])),[]);
  const actual=lineMoments(episode.start,episode.moves);
  const tops=new Map(episode.quick.map(q=>[q.index,q.top]));
  const baseline=suggestMoments(actual,episode.side,flat(actual.length),tops)[0].impact;
  actual[episode.expectedIndex].clockBoost=6.1;
  const boosted=suggestMoments(actual,episode.side,flat(actual.length),tops)[0];
  assert.equal(boosted.index,episode.expectedIndex);
  assert.equal(boosted.impact,baseline+6.1);
});

const v6Fixtures = JSON.parse(readFileSync("backend/tests/fixtures/moment_v6.json","utf8")) as {
  name:string; fen:string; played:string; top:MoveEval[]; expected:MomentTag|null; kind:string;
  deep?:MoveEval[]; deepExpected?:MomentTag;
}[];
for (const f of v6Fixtures) {
  test("V6 shared policy: "+f.name,()=>{
    const moves=lineMoments(f.fen,[f.played]);
    const [m]=moves;
    assert.equal(classifyMove(f.fen,f.top[0].uci,undefined,f.top[0].mate,f.top[0].pv).kind,f.kind);
    const [result]=suggestMoments(moves,m.color,flat(moves.length),new Map([[0,f.top]]));
    assert.equal(result?.tag??null,f.expected && ["foundMate","sacrifice","onlyMove"].includes(f.expected) ? f.expected : null);
    if (f.deep && result) {
      const full={engine:"test",depth:16,best:f.deep[0].uci,moves:f.deep};
      const deep=confirmSuggestion(result,m,full);
      assert.equal(deep?.tag,f.deepExpected);
      assert.equal(confirmSuggestion(result,m,{...full,moves:[f.deep[1],f.deep[0],...f.deep.slice(2)]}),undefined);
    }
  });
}

test("truncated intermezzo earns a confirmation slot but cannot publish",()=>{
  const f=v6Fixtures.find(x=>x.kind==="intermezzo")!;
  const moves=lineMoments(f.fen,[f.played]), m=moves[0];
  const short=[{...f.top[0],pv:f.top[0].pv!.slice(0,2)},f.top[1]];
  const [quick]=suggestMoments(moves,m.color,flat(moves.length),new Map([[0,short]]));
  assert.equal(quick.tag,"onlyMove");
  assert.equal(confirmSuggestion(quick,m,{engine:"test",depth:16,best:short[0].uci,moves:short}),undefined);
  assert.equal(confirmSuggestion(quick,m,{engine:"test",depth:16,best:f.top[0].uci,moves:f.top})?.tag,"onlyMove");
});

import { discoveryStatus, motifFor, momentPresentation } from "../src/lib/moment-presentation";
import { MomentRecommendationCache, type RecommendedMoment } from "../src/lib/moment-recommendation-cache";
import { verifyQuickMoment } from "../src/lib/moment-confirmation";

test("discovery never mistakes pending or unavailable scans for completed empty scans",()=>{
  assert.equal(discoveryStatus(undefined,true,false),"loading");
  assert.equal(discoveryStatus({scanned:0,total:0},false,false),"waiting");
  assert.equal(discoveryStatus({scanned:0,total:20},false,false),"scanning");
  assert.equal(discoveryStatus({scanned:19,total:20},false,false),"scanning");
  assert.equal(discoveryStatus({scanned:20,total:20},false,false),"complete");
  assert.equal(discoveryStatus({scanned:20,total:20},false,true),"unavailable");
});

test("owner-facing motifs use actual best-piece identity and safe legacy fallbacks",()=>{
  assert.equal(motifFor("quietFork","n"),"knightFork");
  assert.equal(motifFor("checkFork","b"),"bishopFork");
  assert.equal(motifFor("provisionalIntermezzo"),undefined);
  assert.equal(momentPresentation({tag:"sacrifice",motif:"exchangeSacrifice"}).label,"Exchange sacrifice");
  assert.equal(momentPresentation({tag:"missedWin",motif:"knightFork"}).label,"Missed knight fork");
  assert.equal(momentPresentation({tag:"onlyMove"}).label,"Standout move");
  const moves=lineMoments(episode.start,episode.moves);
  const tops=new Map(episode.quick.map(q=>[q.index,q.top]));
  const [quick]=suggestMoments(moves,episode.side,flat(moves.length),tops);
  assert.equal(quick.motif,"exchangeSacrifice");
  const m=moves[quick.index];
  assert.equal(confirmSuggestion(quick,m,{engine:"test",depth:16,best:m.uci,moves:tops.get(m.index)!},moves[m.index-1])?.motif,"exchangeSacrifice");
});

test("fallback exposes only deep-verified candidates and distinguishes failure",async()=>{
  const f=v6Fixtures.find(x=>x.kind==="intermezzo")!;
  const moves=lineMoments(f.fen,[f.played]), m=moves[0];
  const short=[{...f.top[0],pv:f.top[0].pv!.slice(0,2)},f.top[1]];
  const [quick]=suggestMoments(moves,m.color,flat(moves.length),new Map([[0,short]]));
  const evidence=(top:MoveEval[])=>({engine:"test",depth:16,best:top[0].uci,moves:top});
  assert.deepEqual(await verifyQuickMoment(undefined,moves,async()=>{throw Error("unexpected search")}),{suggestions:[]});
  assert.deepEqual(await verifyQuickMoment(quick,moves,async()=>evidence(short)),{suggestions:[]});
  assert.deepEqual(await verifyQuickMoment(quick,moves,async()=>evidence([f.top[1],f.top[0]])),{suggestions:[]});
  assert.deepEqual(await verifyQuickMoment(quick,moves,async()=>{throw Error("engine unavailable")}),{suggestions:[],verificationFailed:true});
  const verified=await verifyQuickMoment(quick,moves,async()=>evidence(f.top));
  assert.equal(verified.suggestions[0]?.motif,"intermezzo");
});

test("recommendation cache consumes all scopes immediately and masks late polls",()=>{
  const cache=new MomentRecommendationCache();
  const highlight:RecommendedMoment={index:4,tag:"onlyMove",impact:75,question:"What would you play?",note:"",best:200,played:200,
    gameId:"g",fen:start,side:"w",opponent:"opponent",moveNumber:3,playedSan:"Nf3",provider:"chesscom",finishedAt:null,reason:""};
  const other={...highlight,gameId:"other"};
  const data={ready:true,moments:[highlight,other],scanProgress:{scanned:20,total:20}};
  const commit=(owner:string,gameId?:string)=>cache.commit(owner,gameId,cache.begin(owner,gameId),gameId?{ready:true,moments:[highlight]}:data);
  commit("a");commit("a","g");commit("b");
  let notified=0,invalidated=0;
  cache.subscribe("a",()=>notified++);cache.onInvalidate("a",()=>invalidated++);
  const pending=cache.begin("a");
  cache.consume("a","g",4);
  assert.equal(notified,1);assert.equal(invalidated,1);
  assert.deepEqual(cache.get("a")?.result?.moments,[other]);
  assert.deepEqual(cache.get("a","g")?.result?.moments,[]);
  assert.equal(cache.get("b")?.result?.moments.length,2);
  cache.commit("a",undefined,pending,data);
  assert.deepEqual(cache.get("a")?.result?.moments,[other]);
  const old=cache.begin("a"),next=cache.begin("a");
  cache.commit("a",undefined,next,{...data,moments:[]});
  cache.commit("a",undefined,old,data);
  assert.deepEqual(cache.get("a")?.result?.moments,[]);
  cache.fail("a",undefined,cache.begin("a"));
  assert.equal(cache.get("a")?.unavailable,true);
  assert.deepEqual(cache.get("a")?.result?.scanProgress,data.scanProgress);
  const stale=cache.begin("a");
  cache.refreshOwner("a");cache.commit("a",undefined,stale,data);
  assert.equal(cache.get("a"),undefined);
  commit("a");assert.deepEqual(cache.get("a")?.result?.moments,[other]);
  const afterLogout=cache.begin("a");
  cache.clear("a");cache.commit("a",undefined,afterLogout,data);
  assert.equal(cache.get("a"),undefined);
});

test("legacy missed tactics cannot enter recommendation cache or deep confirmation",()=>{
  const cache=new MomentRecommendationCache();
  const missed:RecommendedMoment={index:4,tag:"missedMate",impact:195,question:"Find mate",note:"",best:9998,played:0,
    gameId:"g",fen:start,side:"w",opponent:"opponent",moveNumber:3,playedSan:"Nf3",provider:"chesscom",finishedAt:null,reason:""};
  const positive={...missed,tag:"sacrifice" as const,impact:80,gameId:"other"};
  for (const scope of [undefined,"history","g"]) {
    cache.commit("owner",scope,cache.begin("owner",scope),{ready:true,moments:[missed,positive]});
    assert.deepEqual(cache.get("owner",scope)?.result?.moments,[positive]);
  }
});

test("highlight replays only the move actually played, including black exchange sacrifices", () => {
  const position = JSON.parse(readFileSync("backend/tests/fixtures/moment_episodes.json", "utf8"));
  const chess = new Chess(position.start);
  for (const uci of position.moves.slice(0, position.expectedIndex)) chess.move(uci);
  const fen = chess.fen();
  const move = chess.move("Rxe5");
  const replay = highlightReplay(fen, "b", "Rxe5");
  assert.deepEqual(replay, {fen: move.after, from: "e8", to: "e5", slides: [{from:"e8", to:"e5"}]});
  assert.equal(highlightReplay(fen, "w", "Rxe5"), null);
  assert.equal(highlightReplay(fen, "b", "Qh9"), null);
  const after = new Chess(replay!.fen);
  assert.equal(after.get("e8"), undefined);
  assert.deepEqual(after.get("e5"), {type:"r", color:"b"});
});

test("highlight replays quiet moves, castling and promotion without guessing", () => {
  const castle = highlightReplay("4k3/8/8/8/8/8/8/4K2R w K - 0 1", "w", "O-O");
  assert.deepEqual(castle?.slides, [{from:"e1",to:"g1"},{from:"h1",to:"f1"}]);
  const promotion = highlightReplay("4k3/P7/8/8/8/8/8/4K3 w - - 0 1", "w", "a8=Q+");
  assert.equal(new Chess(promotion!.fen).get("a8")?.type, "q");
  assert.deepEqual(highlightReplay(start, "w", "Nf3")?.slides, [{from:"g1",to:"f3"}]);
});

test("share-ready highlight defaults to a spoiler-free one-move challenge", () => {
  const fixture = JSON.parse(readFileSync("backend/tests/fixtures/moment_episodes.json","utf8"));
  const chess = new Chess(fixture.start);
  for(const uci of fixture.moves.slice(0,fixture.expectedIndex)) chess.move(uci);
  const fen=chess.fen(), move=chess.move("Rxe5");
  const game: Game = {id:"owner-game",pgn:fixture.pgn,side:"black",result:"WON",source:"chesscom",opponent:"opponent",timeControl:"10 min",playedAgo:"Today"};
  const moment: RecommendedMoment = {gameId:game.id,fen,side:"b",playedSan:move.san,index:fixture.expectedIndex,
    opponent:"opponent",provider:"chesscom",finishedAt:null,moveNumber:24,tag:"sacrifice",motif:"exchangeSacrifice",
    impact:95,best:300,played:300,question:"Would you sacrifice?",note:"I played Rxe5",reason:"Exchange sacrifice",outcome:"win"};
  const draft=highlightDraft(game,moment);
  assert.ok(draft);
  assert.equal(draft.plyIndex,fixture.expectedIndex);
  assert.equal(draft.question,"What would you play?");
  assert.equal(draft.note,"");
  assert.equal(draft.challengeMode,"move");
  assert.equal(draft.includeLink,false);
  assert.equal(highlightDraft(game,{...moment,playedSan:"Nf6"}),null);
  assert.equal(highlightDraft(game,{...moment,side:"w"}),null);
  assert.equal(highlightDraft(game,{...moment,fen:start}),null);
  assert.equal(highlightDraft({...game,result:"LOST"},moment),null);
  assert.equal(highlightDraft(game,{...moment,tag:"missedWin"}),null);
});
