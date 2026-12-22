import { test } from "node:test";
import * as assert from "node:assert/strict";
import { dailyShareText } from "../src/lib/daily-share";
import type { PuzzleDetail } from "../src/lib/community-puzzles";

test("daily share contains only result, aggregate, and habit; no move or board",()=>{
  const puzzle: PuzzleDetail={id:"0008Q",fen:"sensitive-fen-marker",sideToMove:"w",moveNumber:64,difficulty:"Hard",played:true,dailyNumber:42,matches:false,attempt:{uci:"a1h8",san:"Qa8+"},solution:[{uci:"g1f3",san:"Nf3"}],community:{total:4,moves:[{uci:"a1h8",san:"Qa8+",count:1}]},habit:{streak:2,playedToday:true,week:[{date:"2026-12-21",played:true},{date:"2026-12-22",played:true}]}};
  const text=dailyShareText(puzzle);
  assert.match(text,/SameMove #42/);
  assert.match(text,/Joined 25% of 4 players/);
  assert.match(text,/2-day streak/);
  for(const secret of ["a1h8","Qa8+","g1f3","Nf3","sensitive-fen-marker"])assert.ok(!text.includes(secret));
  assert.ok(!dailyShareText({...puzzle,community:{total:1,moves:[{uci:"a1h8",san:"Qa8+",count:1}]}}).includes("Joined"));
});
