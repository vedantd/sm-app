import { strict as assert } from "node:assert";
import { test } from "node:test";
import { groupResponses, lineLabel, lineSummary, lineVerdict } from "../src/lib/line-results";
import type { Reply } from "../src/lib/mock-data";
const r: Reply = {playerId:"a",handle:"a",san:"e4",uci:"e2e4",read:false,lineComplete:true,line:[
  {uci:"e2e4",san:"e4",by:"player",grade:"strong"},
  {uci:"e7e5",san:"e5",by:"engine"},
  {uci:"g1f3",san:"Nf3",by:"player",grade:"strong"}
]};
test("line quality is independent of first-move popularity",()=>{
  const weak: Reply = {...r,playerId:"b",line:r.line!.map((m,i)=>i===2?{...m,uci:"f1c4",san:"Bc4",grade:"mistake"}:m)};
  assert.equal(lineSummary(r).sound,true);
  assert.equal(lineSummary(weak).first,"strong");
  assert.equal(lineSummary(weak).followup,"mistake");
  assert.equal(lineSummary(weak).sound,false);
  assert.equal(groupResponses([r,weak],"moves").length,1);
  assert.equal(groupResponses([r,weak],"lines").length,2);
  const partial = {...r,playerId:"c",lineComplete:false,line:r.line!.slice(0,2)};
  assert.equal(lineLabel(partial),"Move only");
  assert.equal(lineSummary(partial).sound,false);
  assert.equal(lineSummary(partial).followup,undefined);
  assert.equal(groupResponses([r,weak,partial],"lines").length,3);
});

test("one persisted verdict distinguishes alternatives, follow-ups and incomplete evidence", () => {
  const alt = {...r, line: r.line!.map((m,i)=>i===0?{...m,preferred:false}:m)};
  assert.equal(lineVerdict(alt).label,"Strong alternative");
  assert.equal(lineVerdict(r).label,"Strong calculation");
  const weak = {...r, line:r.line!.map((m,i)=>i===2?{...m,grade:"mistake" as const}:m)};
  assert.equal(lineVerdict(weak).label,"Good idea, missed follow-up");
  const partial = {...r, lineComplete:false, line:r.line!.slice(0,2)};
  assert.equal(lineVerdict(partial).label,"First move only");
  const missing = {...r,line:r.line!.map((m,i)=>i===2?{...m,grade:undefined}:m)};
  assert.equal(lineSummary(missing).followup,undefined);
  assert.equal(lineVerdict(missing).tone,"neutral");
});

import { assessMove, comparedMoves, comparisonCandidates, compareIdeas, differentContinuation, turningPoint } from "../src/lib/position-review";
import type { LiveEval, LiveLine } from "../src/lib/engine";
const pv = (uci:string,score:number):LiveLine => ({uci,san:uci,score,pv:[uci]});
const snapshot = (lines:LiveLine[],done=true):LiveEval => ({lines,score:lines[0].score,depth:14,done});
test("review accepts multiple sound alternatives and avoids a winner for tiny score differences",()=>{
  const best=pv("e2e4",320), alt=pv("d2d4",310), weaker=pv("a2a3",30);
  const a=assessMove(best,best,"w"), b=assessMove(alt,best,"w"), c=assessMove(weaker,best,"w");
  assert.equal(a.label,"Preferred"); assert.equal(b.label,"Sound alternative"); assert.equal(c.tone,"bad");
  assert.equal(compareIdeas(b,a,false),"Both first moves hold up in this search.");
  assert.equal(compareIdeas(a,c,false),"Your first move scores higher in this search.");
  assert.equal(compareIdeas(a,a,true),"You chose the same first move.");
  assert.equal(compareIdeas(undefined,a,false),undefined);
});
test("review score orientation and mate are handled conservatively",()=>{
  const best=pv("e7e5",-300), alt=pv("d7d5",-290);
  assert.equal(assessMove(alt,best,"b").score,290);
  assert.equal(assessMove(alt,best,"b").sound,true);
  const forced=pv("e7e5",-9970), large=pv("d7d5",-1800), losing=pv("a7a6",9980);
  assert.equal(assessMove(large,forced,"b").label,"Mate not found");
  assert.equal(assessMove(losing,forced,"b").label,"Allows mate");
});
test("an omitted first move triggers a focused comparison; never mix or grade partial snapshots",()=>{
  const root=snapshot([pv("e2e4",70),pv("d2d4",60),pv("g1f3",45)]);
  const moves=["f2f3","e2e4"];
  const candidates=comparisonCandidates(root,moves);
  assert.deepEqual(candidates,["e2e4","f2f3"]);
  assert.deepEqual(comparedMoves(root,undefined,candidates,"w"),{});
  assert.deepEqual(comparedMoves(root,snapshot([pv("e2e4",20)],true),candidates,"w"),{});
  assert.deepEqual(comparedMoves(root,snapshot([pv("e2e4",20),pv("f2f3",-80)],false),candidates,"w"),{});
  const scores=comparedMoves(root,snapshot([pv("e2e4",20),pv("f2f3",-80)]),candidates,"w");
  assert.equal(scores.e2e4.score,20); assert.equal(scores.f2f3.score,-80); assert.equal(scores.e2e4.label,"Top compared");
  assert.deepEqual(comparisonCandidates(root,["d2d4","e2e4"]),[]);
  assert.deepEqual(comparisonCandidates({...root,done:false},moves),[]);
});
test("turning point is the actual weaker player ply; missing grades and short lines are not mistakes",()=>{
  assert.equal(turningPoint(r),undefined);
  const weak:Reply={...r,line:r.line!.map((m,i)=>i===2?{...m,grade:"inaccuracy"}:m)};
  assert.deepEqual(turningPoint(weak),{index:2,playerMove:2,move:weak.line![2]});
  assert.equal(turningPoint({...r,line:r.line!.slice(0,2),lineComplete:false}),undefined);
  const different:Reply={...r,line:r.line!.map((m,i)=>i===2?{...m,uci:"f1c4",san:"Bc4"}:m)};
  assert.equal(differentContinuation(r,different),true);
  assert.equal(differentContinuation(r,{...r,line:r.line!.slice(0,2)}),false);
});

import { linkReplies, outcomeSummary, matchingReplies } from "../src/lib/outcomes";
import type { ChallengeView, PositionDestination } from "../src/lib/social-types";

test("shared outcome counts are scoped to the selected link without private or move details",()=>{
  const secret={...r,playerId:"secret",publicAttempt:false};
  const community={...r,playerId:"public",uci:"d2d4",san:"d4",publicAttempt:true};
  const partial={...r,playerId:"partial",publicAttempt:false,lineComplete:false};
  const c={replies:[secret,community,partial]} as ChallengeView;
  const d:PositionDestination={id:"x",kind:"link",name:"Friends",linkScope:"named",at:0,open:true,recipients:[
    {person:{id:"secret",handle:"secret"},status:"responded",at:0},
    {person:{id:"partial",handle:"partial"},status:"responded",at:0},
    {person:{id:"public",handle:"public"},status:"opened",at:0}
  ]};
  assert.deepEqual(linkReplies(c,d).map(x=>x.playerId),["secret","partial"]);
  assert.deepEqual(linkReplies(c,{...d,linkScope:"public"}).map(x=>x.playerId),["public"]);
  assert.deepEqual(outcomeSummary(linkReplies(c,d),true).map(m=>m.value),[2,1,1,1]);
  assert.deepEqual(outcomeSummary(linkReplies(c,d),false).map(m=>m.value),[2,1]);
  assert.equal(matchingReplies(linkReplies(c,d),linkReplies(c,d)[0].uci),2);
  assert.equal(matchingReplies(linkReplies(c,d),"a2a3"),0);
});
