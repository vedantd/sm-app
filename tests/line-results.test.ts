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
