import { test } from "node:test";
import * as assert from "node:assert/strict";
import { classify, parseTimeControl } from "../src/lib/time-control";
import { gameDetails } from "../src/lib/game-meta";
import { dateGroup, formatWhen, newestGameFirst, groupByGameDate } from "../src/lib/when";

test("classifies speed by base + 40 × increment", () => {
  assert.equal(classify(60), "bullet");
  assert.equal(classify(120, 1), "bullet");
  assert.equal(classify(120, 2), "blitz");
  assert.equal(classify(179), "bullet");
  assert.equal(classify(180), "blitz");
  assert.equal(classify(180, 2), "blitz");
  assert.equal(classify(479), "blitz");
  assert.equal(classify(480), "rapid");
  assert.equal(classify(600, 5), "rapid");
  assert.equal(classify(1499), "rapid");
  assert.equal(classify(1500), "classical");
  assert.equal(classify(1800, 20), "classical");
});

test("parses PGN time controls into short labels", () => {
  assert.deepEqual(parseTimeControl("180+2"), { category: "blitz", label: "3+2" });
  assert.deepEqual(parseTimeControl("600"), { category: "rapid", label: "10 min" });
  assert.deepEqual(parseTimeControl("60"), { category: "bullet", label: "1 min" });
  assert.deepEqual(parseTimeControl("30"), { category: "bullet", label: "30 sec" });
  assert.deepEqual(parseTimeControl("30+1"), { category: "bullet", label: "30s+1" });
  assert.deepEqual(parseTimeControl("90+30"), { category: "rapid", label: "1.5+30" });
  assert.deepEqual(parseTimeControl("1/86400"), { category: "daily", label: "1 day" });
  assert.deepEqual(parseTimeControl("1/259200"), { category: "daily", label: "3 days" });
  assert.deepEqual(parseTimeControl("-"), { category: "daily", label: "Daily" });
  assert.deepEqual(parseTimeControl(null), { label: "Standard" });
  assert.deepEqual(parseTimeControl("?"), { label: "Standard" });
});

test("reads opponent rating and how the game ended", () => {
  const pgn = '[White "me"]\n[Black "them"]\n[WhiteElo "1500"]\n[BlackElo "1840"]\n[Termination "me won by checkmate"]\n\n1. e4 *';
  assert.deepEqual(gameDetails({ pgn, side: "white" }), { opponentElo: 1840, ending: "checkmate" });
  assert.deepEqual(gameDetails({ pgn: pgn.replace("checkmate", "resignation"), side: "black" }), { opponentElo: 1500, ending: "resignation" });
  assert.equal(gameDetails({ pgn: '[Termination "them won on time"]', side: "white" }).ending, "time");
  assert.equal(gameDetails({ pgn: '[Termination "Game drawn by repetition"]', side: "white" }).ending, "repetition");
  assert.deepEqual(gameDetails({ pgn: "", side: "white" }), { opponentElo: undefined, ending: undefined });
});

test("relative times and date groups", () => {
  const now = new Date(2026, 11, 19, 15, 0).getTime();
  assert.equal(formatWhen(now - 20_000, now), "Just now");
  assert.equal(formatWhen(now - 5 * 60_000, now), "5m ago");
  assert.equal(formatWhen(now - 2 * 3_600_000, now), "2h ago");
  assert.equal(formatWhen(new Date(2026, 11, 18, 23, 0).getTime(), now), "Yesterday");
  assert.equal(dateGroup(now - 3_600_000, now), "Today");
  assert.equal(dateGroup(new Date(2026, 11, 18, 9).getTime(), now), "Yesterday");
  assert.equal(dateGroup(new Date(2026, 11, 15).getTime(), now), "This week");
  assert.match(dateGroup(new Date(2026, 10, 2).getTime(), now), /November/);
  assert.equal(dateGroup(undefined, now), "Date unavailable");
});

test("cross-platform game timeline uses timestamps not import/rank, missing dates last",()=>{
  const now=new Date(2026,11,25,12).getTime();
  const games=[
    {id:"old-high-score",finishedAt:new Date(2026,9,14).getTime()},
    {id:"unknown",finishedAt:null},
    {id:"latest",finishedAt:now-60_000},
    {id:"yesterday",finishedAt:new Date(2026,11,24,9).getTime()},
    {id:"same-day",finishedAt:now-120_000},
  ];
  const sorted=games.sort(newestGameFirst);
  assert.deepEqual(sorted.map(g=>g.id),["latest","same-day","yesterday","old-high-score","unknown"]);
  assert.deepEqual(groupByGameDate(sorted,now).map(([day,list])=>[day,list.map(g=>g.id)]),[
    ["Today",["latest","same-day"]],["Yesterday",["yesterday"]],["October 2026",["old-high-score"]],["Date unavailable",["unknown"]],
  ]);
});
