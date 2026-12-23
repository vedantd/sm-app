import { expect, test } from "@playwright/test";
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import { emptyView } from "../src/lib/social-types";

const episode=JSON.parse(readFileSync("backend/tests/fixtures/moment_episodes.json","utf8"));
const chess=new Chess(episode.start);
let fen="";
for (const [i,uci] of (episode.moves as string[]).entries()) {
  if (i===episode.expectedIndex) fen=chess.fen();
  chess.move(uci);
}
chess.setHeader("Result","0-1");
const game={id:"00000000-0000-4000-8000-000000000001",provider:"chesscom",white:"r_slickerzzz",black:"fixture_owner",side:"b",
  result:"0-1",timeControl:"600",finishedAt:1766500000000,sourceVerified:true,username:"fixture_owner",url:null,pgn:chess.pgn()};
const highlight={gameId:game.id,index:episode.expectedIndex,fen,side:"b",moveNumber:Math.floor(episode.expectedIndex/2)+1,playedSan:"Rxe5",
  opponent:game.white,provider:game.provider,finishedAt:game.finishedAt,tag:"sacrifice",motif:"exchangeSacrifice",
  impact:90,best:300,played:300,question:"I sacked here. Would you?",note:"",reason:"Exchange sacrifice."};

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
  test(`confirmed moments: discovery and dismissal at ${viewport.width}px`,async({page})=>{
    await page.setViewportSize(viewport);
    let phase:"scanning"|"complete"|"unavailable"="scanning";
    let dismissed=false;
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/api/v1/**",async route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith("/bootstrap")) return route.fulfill({json:{...emptyView,
        user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner"},csrfToken:"fixture",
        workspace:{games:[game],draft:null,revision:0},features:{engineChallenges:true}}});
      if(url.pathname.endsWith("/moments/dismiss")) {
        expect(route.request().postDataJSON()).toMatchObject({gameId:game.id,index:highlight.index});
        dismissed=true;
        return route.fulfill({json:{ok:true}});
      }
      if(url.pathname.endsWith("/moments")){
        if(phase==="unavailable")return route.fulfill({status:503,json:{detail:{message:"Unavailable"}}});
        // Deliberately return stale data following dismissal: the owner cache
        // must still mask it across navigation and subsequent polls.
        const moments=phase==="complete"?[highlight]:[];
        return route.fulfill({json:{ready:phase==="complete",moments,...(!url.searchParams.has("gameId")?{scanProgress:{scanned:phase==="complete"?20:3,total:20}}:{})}});
      }
      return route.fulfill({json:{items:[],total:0}});
    });
    await page.goto("/home");
    const shelf=page.getByRole("region",{name:"Your highlights",exact:true});
    await expect(shelf.getByText("Checking recent games · 3 of 20")).toBeVisible();
    await expect(shelf.getByRole("progressbar")).toBeVisible();
    await expect(shelf.getByText(/No highlights waiting/)).toHaveCount(0);
    phase="complete";
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await expect(shelf.getByText("Exchange sacrifice",{exact:true})).toBeVisible();
    await expect(shelf.locator(".moment-discovery-share svg")).toBeVisible();
    await expect(shelf.getByText("Review & share →",{exact:true})).toHaveCount(0);
    await expect(shelf.getByRole("link",{name:/Exchange sacrifice/})).toHaveAttribute("href",`/create/moment/${game.id}?ply=${highlight.index}`);
    await shelf.getByRole("link",{name:/Exchange sacrifice/}).click();
    await expect(page.getByRole("region",{name:"Suggested moments"}).getByText("Exchange sacrifice",{exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:"Use this position"})).toBeEnabled();
    await expect(page).toHaveURL(new RegExp("ply="+highlight.index));
    await page.goBack();
    await expect(shelf.getByRole("button",{name:/Dismiss suggestion/})).toBeVisible();
    await shelf.getByRole("button",{name:/Dismiss suggestion/}).click();
    await expect(shelf.getByText(/No highlights waiting/)).toBeVisible();
    expect(dismissed).toBe(true);
    await shelf.getByRole("link",{name:"Your games"}).click();
    await expect(page.getByRole("link",{name:/Game against|game against/}).first()).toBeVisible();
    await expect(page.locator(".game-highlight-badge")).toHaveCount(0);
    phase="unavailable";
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await expect(page.getByText(/Highlights temporarily unavailable/)).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("adaptive discovery surfaces older confirmed games beyond the first library page",async({page})=>{
  const old={...game,id:"00000000-0000-4000-8000-000000000099",white:"older_opponent",finishedAt:1700000000000};
  const oldMoment={...highlight,gameId:old.id,opponent:old.white,finishedAt:old.finishedAt,historical:true};
  let found=false;
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner"},csrfToken:"fixture",
      workspace:{games:[game],draft:null,revision:0},features:{engineChallenges:true}}});
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{
      ready:true,moments:found?[oldMoment]:[],scanProgress:{scanned:20,total:20},
      discovery:{phase:found?"history":"adaptive",scanned:found?120:20,imported:found?150:20,target:found?500:40,
        qualified:found?1:0,empty:found?119:20,stale:0,suppressedDismissed:0,suppressedPublished:0,failures:0},
      ...(url.searchParams.get("scope")==="history"?{games:found?[old]:[]}:{}),
    }});
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto("/home");
  const shelf=page.getByRole("region",{name:"Your highlights",exact:true});
  await expect(shelf.getByText("Looking further back · 20 of 40 games checked")).toBeVisible();
  await expect(shelf.getByText(/No highlights waiting/)).toHaveCount(0);
  found=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(shelf.getByText(/Earlier game/)).toBeVisible();
  await expect(shelf.getByRole("link",{name:/Exchange sacrifice/})).toHaveAttribute("href",`/create/moment/${old.id}?ply=${highlight.index}`);
  await shelf.getByRole("link",{name:"See all highlights"}).click();
  await expect(page).toHaveURL(/\/games\?filter=highlights$/);
  await expect(page.getByRole("button",{name:"Highlights · 1"})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText("vs @older_opponent",{exact:true})).toBeVisible();
  await expect(page.locator(".game-highlight-badge")).toHaveCount(1);
  await expect(page.locator(".game-highlight-badge svg")).toBeVisible();
});

test("picker animates legal pieces forward and backward, but not flips or reduced motion",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  // Record native animations even if the short glide has finished by the time
  // the browser automation can inspect the board.
  await page.addInitScript(()=>{
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(frames,options){
      if(this.hasAttribute("data-board-piece")){
        const log=JSON.parse(document.documentElement.dataset.pieceMotion || "[]");
        log.push(this.parentElement?.getAttribute("data-square"));
        document.documentElement.dataset.pieceMotion=JSON.stringify(log);
      }
      return animate.call(this,frames,options);
    };
  });
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner"},csrfToken:"fixture",
      workspace:{games:[game],draft:null,revision:0},features:{engineChallenges:true}}});
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:true,moments:[highlight]}});
    return route.fulfill({json:{items:[],total:0}});
  });
  const move=episode.moves[episode.expectedIndex] as string;
  const from=move.slice(0,2),to=move.slice(2,4);
  const moves=()=>page.evaluate(()=>JSON.parse(document.documentElement.dataset.pieceMotion || "[]"));
  await page.goto(`/create/moment/${game.id}?ply=${episode.expectedIndex}`);
  await expect(page.locator(`[data-square="${from}"] [data-board-piece]`)).toHaveCount(1);
  expect(await moves()).toEqual([]);
  await page.getByRole("button",{name:/^After /}).click();
  await expect.poll(moves).toEqual([to]);
  await page.getByRole("button",{name:"Before",exact:true}).click();
  await expect.poll(moves).toEqual([to,from]);
  await page.getByRole("button",{name:"Flip board"}).click();
  expect(await moves()).toEqual([to,from]);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.getByRole("button",{name:/^After /}).click();
  await expect(page.locator(`[data-square="${from}"] [data-board-piece]`)).toHaveCount(0);
  expect(await moves()).toEqual([to,from]);
});
