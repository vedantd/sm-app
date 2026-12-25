import { expect, test } from "@playwright/test";
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import { discoverEnabled } from "../src/lib/launch-features";
import { emptyView, type ChallengeView, type DeliveryView } from "../src/lib/social-types";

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
    await page.emulateMedia({reducedMotion:viewport.width===390 ? "reduce" : "no-preference"});
    await page.addInitScript(()=>{
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(frames,options){
        if(this.hasAttribute("data-board-piece") && this.closest(".highlight-review-board")){
          const moves=JSON.parse(document.documentElement.dataset.reviewMotion || "[]");
          moves.push(this.parentElement?.getAttribute("data-square"));
          document.documentElement.dataset.reviewMotion=JSON.stringify(moves);
        }
        if(this.hasAttribute("data-board-piece") && this.closest(".highlight-preview")){
          const moves=JSON.parse(document.documentElement.dataset.highlightMotion || "[]");
          moves.push(this.parentElement?.getAttribute("data-square"));
          document.documentElement.dataset.highlightMotion=JSON.stringify(moves);
        }
        return animate.call(this,frames,options);
      };
    });
    let phase:"scanning"|"complete"|"unavailable"="scanning";
    let dismissed=false, publicFeedRequests=0;
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/api/v1/**",async route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith("/public/positions")||url.pathname.endsWith("/public/puzzles"))publicFeedRequests++;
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
    if(!discoverEnabled){
      await expect(page.locator('a[href="/discover"]')).toHaveCount(0);
      await expect(page.locator(".bottom-nav a")).toHaveCount(4);
      await expect(page.getByRole("region",{name:"From players you follow"})).toHaveCount(0);
    }
    await expect(shelf.getByText("Checking recent games · 3 of 20")).toBeVisible();
    await expect(shelf.getByRole("progressbar")).toBeVisible();
    await expect(shelf.getByText(/No highlights waiting/)).toHaveCount(0);
    phase="complete";
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await expect(shelf.getByText("Exchange sacrifice",{exact:true})).toBeVisible();
    await expect(shelf.locator(".moment-discovery-share svg")).toBeVisible();
    await expect(shelf.getByText("Review & share →",{exact:true})).toHaveCount(0);
    await expect(shelf.getByRole("link",{name:/Exchange sacrifice/})).toHaveAttribute("href",`/create/moment/${game.id}?ply=${highlight.index}&highlight=1`);
    const preview=shelf.locator(".highlight-preview");
    await preview.scrollIntoViewIfNeeded();
    await expect(preview).toHaveAttribute("data-preview-state","played");
    await expect(preview.locator('[data-square="e8"] [data-board-piece]')).toHaveCount(0);
    await expect(preview.locator('[data-square="e5"] [data-board-piece]')).toHaveCount(1);
    await expect(preview.locator(".highlight-preview-last")).toHaveCount(2);
    expect(await page.evaluate(()=>JSON.parse(document.documentElement.dataset.highlightMotion || "[]")))
      .toEqual(viewport.width===390 ? [] : ["e8"]);
    await expect(preview.locator("button")).toHaveCount(0);
    await shelf.getByRole("link",{name:/Exchange sacrifice/}).click();
    const quick=page.getByRole("region",{name:"Share-ready highlight"});
    await expect(quick.getByRole("heading",{name:"Send position"})).toBeVisible();
    await expect(quick.getByText("Exchange sacrifice",{exact:true})).toBeVisible();
    await expect(quick.getByRole("button",{name:"Send position"})).toBeEnabled();
    await expect(quick.getByRole("textbox",{name:"Question"})).toHaveValue("What would you play?");
    await expect(quick.getByRole("img",{name:/Engine evaluation:/})).toBeVisible();
    await expect(quick.getByRole("region",{name:"Engine analysis"})).toHaveCount(0);
    await expect(quick.locator(".board-arrows")).toHaveCount(0);
    // A real browser-engine score, not merely an empty evaluation bar.
    await expect(quick.locator(".eval-bar-label")).toBeVisible({timeout:30_000});
    await expect(quick.locator(".board-arrows")).toHaveCount(0);
    await expect(quick.getByRole("button",{name:/Engine (on|off)/})).toHaveCount(0);
    await expect(quick.getByText("Selected challenge",{exact:true})).toHaveCount(0);
    await expect(quick.getByText(/you get their responses here/)).toBeInViewport();
    await expect(quick.getByRole("button",{name:"Send position"})).toBeInViewport({ratio:1});
    await expect(quick.locator(".highlight-review-board")).toBeInViewport({ratio:1});
    await page.screenshot({path:test.info().outputPath("compact-send-"+viewport.width+".png")});
    const review=quick.locator(".highlight-review-board");
    // Opening a highlight auto-plays the actual move, without shifting the
    // selected challenge or fading the read-only board's squares.
    await expect(review).toHaveAttribute("data-ply",String(highlight.index+1));
    await expect(review.locator('[data-square="e8"] [data-board-piece]')).toHaveCount(0);
    await expect(review.locator('[data-square="e5"]')).toHaveCSS("opacity","1");
    await expect(review.locator('[data-square="a1"]')).toHaveCSS("opacity","1");
    await expect(review.locator('[data-square="e5"]')).toBeDisabled();
    await expect.poll(()=>page.evaluate(()=>JSON.parse(document.documentElement.dataset.reviewMotion || "[]")))
      .toEqual(viewport.width===390 ? [] : ["e5"]);
    await expect(quick.locator(".highlight-selection strong")).toContainText(/before .*Rxe5/i);
    await expect(quick.getByText("Your opponent’s turn. Choose one of your own moves.")).toHaveCount(0);
    await quick.getByRole("button",{name:"Before",exact:true}).click();
    await expect(review).toHaveAttribute("data-ply",String(highlight.index));
    await expect(review.locator('[data-square="e8"] [data-board-piece]')).toHaveCount(1);
    await quick.getByRole("button",{name:/Replay Rxe5/}).click();
    await expect(review).toHaveAttribute("data-ply",String(highlight.index+1));
    await expect(review.locator('[data-square="e5"] [data-board-piece]')).toHaveCount(1);
    await quick.getByRole("button",{name:"Before",exact:true}).click();
    await expect(review.locator('[data-square="e8"] [data-board-piece]')).toHaveCount(1);
    await quick.getByRole("button",{name:"Previous move"}).click();
    await expect(quick.getByRole("button",{name:"Use this position"})).toHaveCount(0);
    await quick.getByRole("button",{name:"Previous move"}).click();
    await quick.getByRole("button",{name:"Use this position"}).click();
    await expect(quick.locator(".highlight-selection strong")).toContainText("Send before ");
    await expect(quick.locator(".highlight-selection strong")).not.toContainText("Rxe5");
    await expect(quick.getByRole("img",{name:/Engine evaluation:/})).toBeVisible();
    await expect(quick.getByRole("region",{name:"Engine analysis"})).toHaveCount(0);
    await expect(quick.locator(".board-arrows")).toHaveCount(0);
    await quick.getByRole("button",{name:"Restore original highlight"}).click();
    await expect(review).toHaveAttribute("data-ply",String(highlight.index));
    await expect(quick.getByRole("img",{name:/Engine evaluation:/})).toBeVisible();
    await expect(quick.getByRole("region",{name:"Engine analysis"})).toHaveCount(0);
    await expect(quick.locator(".board-arrows")).toHaveCount(0);
    await expect(quick.getByRole("button",{name:"Send position"})).toBeEnabled();
    await expect(quick.getByRole("heading",{name:"Send position"})).toBeVisible();
    await expect(quick.getByText("Exchange sacrifice",{exact:true})).toBeVisible();
    await quick.getByRole("button",{name:"Last position"}).click();
    await expect(quick.getByRole("img",{name:/Engine evaluation: Black is better, -M1/})).toBeVisible();
    await expect(quick.locator(".highlight-selection strong")).toContainText(/before .*Rxe5/i);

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
    if(!discoverEnabled)expect(publicFeedRequests).toBe(0);
  });
}

test("highlight review shares an explicitly changed position even while replaying with the engine on",async({page})=>{
  const chosen=highlight.index-2;
  await page.setViewportSize({width:390,height:844});
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner"},csrfToken:"fixture",
      workspace:{games:[game],draft:null,revision:0},features:{engineChallenges:true}}});
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:true,moments:[highlight]}});
    if(url.pathname.endsWith("/draft")&&route.request().method()==="PUT")return route.fulfill({json:{revision:1}});
    if(url.pathname.endsWith("/challenges")&&route.request().method()==="POST")return route.fulfill({json:{id:"fixture-challenge"}});
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto(`/create/moment/${game.id}?ply=${highlight.index}&highlight=1`);
  const quick=page.getByRole("region",{name:"Share-ready highlight"});
  const review=quick.locator(".highlight-review-board");
  await expect(review).toHaveAttribute("data-ply",String(highlight.index+1));
  await quick.getByRole("button",{name:"Before",exact:true}).click();
  await quick.getByRole("button",{name:"Previous move"}).click();
  await quick.getByRole("button",{name:"Previous move"}).click();
  await expect(review).toHaveAttribute("data-ply",String(chosen));
  await quick.getByRole("button",{name:"Use this position"}).click();
  await expect(quick.getByRole("img",{name:/Engine evaluation:/})).toBeVisible();
  await expect(quick.getByRole("region",{name:"Engine analysis"})).toHaveCount(0);
  await expect(quick.locator(".board-arrows")).toHaveCount(0);
  await quick.getByRole("button",{name:/^Replay /}).click();
  await expect(review).toHaveAttribute("data-ply",String(chosen+1));
  const save=page.waitForRequest(r=>r.url().endsWith("/api/v1/draft")&&r.method()==="PUT");
  const publish=page.waitForRequest(r=>r.url().endsWith("/api/v1/challenges")&&r.method()==="POST");
  await quick.getByRole("button",{name:"Send position"}).click();
  expect((await save).postDataJSON()).toMatchObject({gameId:game.id,plyIndex:chosen,question:"What would you play?"});
  expect((await publish).postDataJSON()).toMatchObject({gameId:game.id,plyIndex:chosen,question:"What would you play?",draftRevision:1});
  await expect(page).toHaveURL(/\/create\/share\?token=fixture-challenge$/);
});

test("publishing a highlight keeps the review visible while navigation is pending",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let published=false;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let refreshStarted!:()=>void;
  const refreshing=new Promise<void>(resolve=>{refreshStarted=resolve;});
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap")){
      if(published){refreshStarted();await gate;}
      return route.fulfill({json:{...emptyView,
        user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner"},csrfToken:"fixture",
        workspace:{games:[game],draft:null,revision:0},features:{engineChallenges:true}}});
    }
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:true,moments:published?[]:[highlight]}});
    if(url.pathname.endsWith("/draft")&&route.request().method()==="PUT")return route.fulfill({json:{revision:1}});
    if(url.pathname.endsWith("/challenges")&&route.request().method()==="POST"){
      published=true;
      return route.fulfill({json:{id:"fixture-challenge"}});
    }
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto(`/create/moment/${game.id}?ply=${highlight.index}&highlight=1`);
  const quick=page.getByRole("region",{name:"Share-ready highlight"});
  await expect(quick.getByRole("button",{name:"Send position"})).toBeEnabled();
  await quick.getByRole("button",{name:"Send position"}).click();
  try {
    await refreshing;
    // The store has consumed the original recommendation but the post-publish
    // refresh is still in flight. The old implementation flashed a fallback here.
    await expect(quick.getByRole("button",{name:"Preparing…"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Choose a position."})).toHaveCount(0);
    await expect(quick.locator(".highlight-review-board")).toBeVisible();
  } finally {release();}
  await expect(page).toHaveURL(/\/create\/share\?token=fixture-challenge$/);
});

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
  await expect(shelf.getByRole("link",{name:/Exchange sacrifice/})).toHaveAttribute("href",`/create/moment/${old.id}?ply=${highlight.index}&highlight=1`);
  await shelf.getByRole("link",{name:"See all highlights"}).click();
  await expect(page).toHaveURL(/\/games\?filter=highlights$/);
  const gallery=page.getByRole("region",{name:"Highlights by date"});
  await expect(gallery.getByText("vs older_opponent",{exact:true})).toBeVisible();
  await expect(gallery.locator("img.provider-icon")).toHaveAttribute("src","/providers/chesscom.svg");
  await expect(gallery.locator(".highlight-card-board")).toHaveCount(1);
  await expect(gallery.locator(".moment-discovery-share svg")).toBeVisible();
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

test("Home features the strongest board and collection is chronological across both providers",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const ranked=Array.from({length:13},(_,i)=>({
    ...highlight,gameId:"00000000-0000-4000-8000-"+String(100+i).padStart(12,"0"),
    opponent:"ranked_"+i,impact:150-i,finishedAt:1700000000000+i*86400000,historical:i===0,outcome:"win",
    provider:i%2===0?"chesscom":"lichess",
  }));
  const legacyMiss={...ranked[0],gameId:"00000000-0000-4000-8000-000000000091",tag:"missedMate",motif:undefined,
    opponent:"legacy_missed_mate",impact:195};
  const losses={...game,id:"00000000-0000-4000-8000-000000000090",white:"lost_opponent",result:"1-0",
    pgn:'[White "lost_opponent"]\n[Black "fixture_owner"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'};
  let dismissed=false;
  const requests:string[]=[];
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner",lichess:"fixture_owner"},csrfToken:"fixture",
      workspace:{games:[game,losses],draft:null,revision:0},features:{engineChallenges:true}}});
    if(url.pathname.endsWith("/moments/dismiss")){
      expect(route.request().postDataJSON()).toMatchObject({gameId:ranked[0].gameId,index:ranked[0].index});
      dismissed=true;
      return route.fulfill({json:{ok:true}});
    }
    if(url.pathname.endsWith("/moments")){
      requests.push(url.search);
      const moments=[legacyMiss,...ranked.filter((_,i)=>!dismissed||i>0)];
      return route.fulfill({json:{ready:true,moments:url.searchParams.get("scope")==="history"?moments:moments.slice(0,5),
        scanProgress:{scanned:20,total:20},discovery:{phase:"complete",scanned:100,imported:100,target:100,
          qualified:moments.length,empty:86,stale:0,suppressedDismissed:dismissed?1:0,suppressedPublished:0,failures:0}}});
    }
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto("/home");
  const shelf=page.getByRole("region",{name:"Your highlights"});
  await expect(shelf.locator(".highlight-card")).toHaveCount(1);
  await expect(shelf.getByText(/Missed mating combination/)).toHaveCount(0);
  const featured=shelf.getByRole("link",{name:/vs ranked_0,/});
  const href=await featured.getAttribute("href");
  expect(href).toContain(ranked[0].gameId);
  await expect(shelf.getByText("See more",{exact:true})).toBeVisible();
  expect(await shelf.locator(".highlight-card-board").evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThan(140);
  await page.screenshot({path:test.info().outputPath("mobile-featured-highlight.png"),fullPage:true});
  await shelf.getByRole("link",{name:"See all highlights"}).click();
  const gallery=page.getByRole("region",{name:"Highlights by date"});
  await expect(gallery.locator(".highlight-card")).toHaveCount(12);
  await expect(gallery.getByText(/legacy_missed_mate/)).toHaveCount(0);
  await expect(gallery.getByRole("link").first()).toHaveAttribute("href",new RegExp(ranked[12].gameId));
  await expect(gallery.getByRole("link").nth(1)).toHaveAttribute("href",new RegExp(ranked[11].gameId));
  await expect(gallery.getByRole("heading",{name:"November 2023"})).toBeVisible();
  const platforms=page.getByLabel("Highlight platform");
  await platforms.getByRole("button",{name:"Lichess",exact:true}).click();
  await expect(gallery.locator(".highlight-card")).toHaveCount(6);
  await expect(gallery.getByRole("link").first()).toHaveAttribute("href",new RegExp(ranked[11].gameId));
  await expect(gallery.locator('img[data-provider="chesscom"]')).toHaveCount(0);
  await expect(page).toHaveURL(/platform=lichess/);
  await platforms.getByRole("button",{name:"Chess.com",exact:true}).click();
  await expect(gallery.locator(".highlight-card")).toHaveCount(7);
  await expect(gallery.locator('img[data-provider="lichess"]')).toHaveCount(0);
  await platforms.getByRole("button",{name:"All platforms",exact:true}).click();
  await expect(gallery.locator(".highlight-card")).toHaveCount(12);
  await expect(page.getByRole("heading",{name:"Your highlights."})).toBeVisible();
  await expect(page.getByRole("textbox",{name:"Chess.com username"})).toHaveCount(0);
  await page.getByRole("button",{name:"See more highlights"}).click();
  await expect(gallery.locator(".highlight-card")).toHaveCount(13);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({path:test.info().outputPath("mobile-highlight-gallery.png"),fullPage:true});
  await gallery.getByRole("button",{name:"Dismiss suggestion vs ranked_0",exact:true}).click();
  await expect(gallery.getByRole("link").first()).toHaveAttribute("href",new RegExp(ranked[12].gameId));
  await page.goto("/home");
  await expect(shelf.locator(".highlight-card")).toHaveCount(1);
  await expect(shelf.getByRole("link",{name:/vs ranked_1,/})).toBeVisible();
  await page.goto("/games");
  await expect(page.getByRole("link",{name:/game against lost_opponent/i})).toBeVisible();
  await page.getByRole("link",{name:/game against lost_opponent/i}).click();
  await expect(page.getByText(/Automatic highlights come from wins and draws/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Use this position"})).toBeEnabled();
  expect(requests.some(q=>q.includes("gameId="+losses.id))).toBeFalsy();
});

for (const {provider,viewport} of [
  {provider:"chesscom",viewport:{width:390,height:844}},
  {provider:"lichess",viewport:{width:390,height:844}},
  {provider:"chesscom",viewport:{width:1280,height:900}},
] as const) {
  test(`onboarding imports ${provider} at ${viewport.width}px and shows the first highlight without navigation`,async({page})=>{
    await page.setViewportSize(viewport);
    let linked=false, found=false, imports=0;
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const importedGame={...game,provider};
    await page.route("**/api/v1/**",async route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
        user:{id:"fixture_owner",handle:"fixture_owner",...(linked?{[provider]:"fixture_owner"}:{})},csrfToken:"fixture",
        workspace:{games:linked?[importedGame]:[],draft:null,revision:0},features:{engineChallenges:true}}});
      if(url.pathname.endsWith("/games/import") && route.request().method()==="POST"){
        expect(route.request().postDataJSON()).toEqual({mode:"player",provider,username:"fixture_owner",saveShortcut:true});
        imports++;
        await gate;
        linked=true;
        return route.fulfill({json:{games:[importedGame],linked:true,nextBefore:null}});
      }
      if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:found,moments:found?[{...highlight,provider}]:[],
        scanProgress:{scanned:found?20:3,total:20}}});
      return route.fulfill({json:{items:[],total:0}});
    });
    await page.goto("/home");
    const connect=page.getByRole("region",{name:"Find your highlights"});
    await expect(connect).toBeVisible();
    await expect(page.getByRole("heading",{name:/Your best move|Their turn/})).toHaveCount(0);
    await expect(connect.getByRole("heading",{name:"Find your highlights",level:1})).toBeVisible();
    if(!discoverEnabled)await expect(page.locator('a[href="/discover"]')).toHaveCount(0);
    await expect(connect.getByText("We scan your games to uncover the standout moves you actually played.")).toBeVisible();
    const motifs=connect.getByRole("list",{name:"Highlights we look for"});
    for(const label of ["Sacrifices","Forks","Mating moves"])await expect(motifs.getByText(label,{exact:true})).toBeVisible();
    await expect(connect.getByText("Get replies",{exact:true})).toHaveCount(0);
    await expect(connect.getByRole("heading",{name:"Connect your chess account"})).toBeVisible();
    await expect(connect.getByPlaceholder("Your chess username")).toBeInViewport({ratio:1});
    await expect(connect.getByRole("button",{name:"Find my highlights"})).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    await page.screenshot({path:test.info().outputPath("first-use-"+provider+"-"+viewport.width+".png")});
    await connect.getByRole("button",{name:provider==="chesscom"?"Chess.com":"Lichess",exact:true}).click();
    await connect.getByPlaceholder("Your chess username").fill("Fixture_Owner");
    await connect.getByRole("button",{name:"Find my highlights"}).click();
    await expect(connect.getByRole("button",{name:"Importing games…"})).toBeDisabled();
    await expect(connect.getByRole("progressbar")).toBeVisible();
    await expect(connect.locator(".discovery-loader")).toBeVisible();
    release();
    const shelf=page.getByRole("region",{name:"Your highlights"});
    await expect(shelf.getByText("Checking recent games · 3 of 20")).toBeVisible();
    await expect(shelf.locator(".discovery-loader")).toBeVisible();
    await expect(page.locator(".first-use-highlight-hero")).toHaveCount(0);
    await expect(shelf.getByRole("link",{name:/Choose a move from your games/})).toHaveAttribute("href","/games");
    await expect(connect).toHaveCount(0);
    found=true;
    // No focus event, refresh or trip to My Games.
    await expect(shelf.getByText("Exchange sacrifice",{exact:true})).toBeVisible({timeout:15_000});
    expect(imports).toBe(1);
    await expect(shelf.getByText("We found a gem in your games.")).toBeVisible();
    await expect(shelf.getByText("Send position",{exact:true})).toBeVisible();
    await expect(shelf.locator(".discovery-loader")).toHaveCount(0);
    await shelf.getByRole("link",{name:/Exchange sacrifice/}).click();
    await expect(page.getByRole("region",{name:"Share-ready highlight"}).getByRole("button",{name:"Send position"})).toBeEnabled();
  });
}

test("onboarding recovers from an invalid username and explains a valid empty archive",async({page})=>{
  let linked=false;
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",...(linked?{chesscom:"fixture_owner"}:{})},csrfToken:"fixture",
      workspace:{games:[],draft:null,revision:0}}});
    if(url.pathname.endsWith("/games/import")){
      if(route.request().postDataJSON().username==="wrong_name")
        return route.fulfill({status:404,json:{detail:{code:"PROVIDER_PLAYER_NOT_FOUND"}}});
      linked=true;
      return route.fulfill({json:{games:[],linked:true,nextBefore:null}});
    }
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:false,moments:[],scanProgress:{scanned:0,total:0},
      discovery:{phase:"complete",scanned:0,imported:0,target:0,qualified:0,empty:0}}});
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto("/home");
  const connect=page.getByRole("region",{name:"Find your highlights"});
  await connect.getByPlaceholder("Your chess username").fill("wrong_name");
  await connect.getByRole("button",{name:"Find my highlights"}).click();
  await expect(connect.getByText("No player with that username.")).toBeVisible();
  await expect(connect.getByPlaceholder("Your chess username")).toBeEnabled();
  await connect.getByPlaceholder("Your chess username").fill("fixture_owner");
  await connect.getByRole("button",{name:"Find my highlights"}).click();
  const shelf=page.getByRole("region",{name:"Your highlights"});
  await expect(shelf.getByText("No completed standard games found yet. Play a game or check your username.")).toBeVisible();
  await expect(shelf.getByRole("link",{name:/Check username/})).toHaveAttribute("href","/profile/edit");
});

test("both connected providers have independent selection and source filters",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const lichessGame={...game,id:"00000000-0000-4000-8000-000000000099",provider:"lichess",white:"lichess_opponent"};
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner",lichess:"other_handle"},csrfToken:"fixture",
      workspace:{games:[game,lichessGame],draft:null,revision:0},features:{engineChallenges:true}}});
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:true,moments:[highlight],
      scanProgress:{scanned:2,total:2},providers:[{provider:"chesscom",imported:1,checked:1,recentTotal:1,recentChecked:1,status:"ready"},{provider:"lichess",imported:1,checked:1,recentTotal:1,recentChecked:1,status:"ready"}]}});
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto("/games");
  const provider=page.getByLabel("Import provider");
  for(const [name,asset] of [["Chess.com","chesscom"],["Lichess","lichess"]]){
    const icon=provider.getByRole("button",{name:new RegExp(name)}).locator("img.provider-icon");
    await expect(icon).toHaveAttribute("src",`/providers/${asset}.svg`);
    await expect(icon).toHaveAttribute("alt","");
    await expect(provider.getByRole("button",{name:new RegExp(name)})).not.toContainText(name);
    await expect.poll(()=>icon.evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await provider.getByRole("button",{name:/Lichess/}).click();
  await expect(page.getByText("from @other_handle")).toBeVisible();
  await provider.getByRole("button",{name:/Chess.com/}).click();
  await expect(page.getByText("from @fixture_owner")).toBeVisible();
  const source=page.getByLabel("Game source");
  await source.getByRole("button",{name:"Lichess"}).click();
  await expect(page.getByRole("link",{name:/game against lichess_opponent/i})).toBeVisible();
  await expect(page.getByRole("link",{name:/game against lichess_opponent/i})).not.toContainText("Lichess");
  await expect(page.getByRole("link",{name:/game against lichess_opponent/i}).locator("img.provider-icon")).toHaveAttribute("src","/providers/lichess.svg");
  await expect(page.getByRole("link",{name:/game against r_slickerzzz/i})).toHaveCount(0);
  await source.getByRole("button",{name:"Chess.com"}).click();
  await expect(page.getByRole("link",{name:/game against r_slickerzzz/i})).toBeVisible();
  await expect(page.getByRole("link",{name:/game against r_slickerzzz/i})).not.toContainText("Chess.com");
  await expect(page.getByRole("link",{name:/game against lichess_opponent/i})).toHaveCount(0);
});

test("homepage exposes a branded large social image",async({request})=>{
  const page=await request.get("/",{headers:{"User-Agent":"Twitterbot/1.0"}});
  expect(page.ok()).toBeTruthy();
  const html=await page.text();
  const og=html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  expect(og).toBeTruthy();
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  const image=await request.get(new URL(og!,page.url()).pathname);
  expect(image.ok()).toBeTruthy();
  expect(image.headers()["content-type"]).toContain("image/png");
  const png=await image.body();
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
});

for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
  test(`Home is highlights-first with only a compact recent-response cue at ${viewport.width}px`,async({page})=>{
    await page.setViewportSize(viewport);
    const owner="fixture_owner",now=Date.now();
    const base:ChallengeView={
      token:"recent",owner,creator:owner,question:"Recent reply position",gamePgn:game.pgn,plyIndex:highlight.index,
      fen,sideToMove:"b",moveNumber:highlight.moveNumber,answerSan:"Rxe5",answerUci:episode.moves[highlight.index],
      createdAt:now-7*86_400_000,replies:[],tracking:{everShared:true,destinations:[]}
    };
    const reply=(id:string,at:number,read=false)=>({id,playerId:id,handle:id,san:"Rxe5",uci:base.answerUci,read,at});
    const recent={...base,replies:[reply("friend-recent",now-5*60_000)]};
    const old={...base,token:"old",question:"Old unread reply position",replies:[reply("friend-old",now-5*86_400_000)]};
    const viewed={...base,token:"viewed",question:"Already read reply position",replies:[reply("friend-viewed",now-60_000,true)]};
    const played={...base,token:"played-share",owner:"friend-recent",creator:"friend-recent",question:"My previous attempt",shareId:"played-share",replies:[reply(owner,now-60_000)]};
    const incoming:DeliveryView={id:"pending",share:"waiting-share",player:owner,thread:"",read:false,at:now,
      challenge:"waiting",question:"A challenge from a friend",creator:{id:"friend-old",handle:"friend-old"},
      audience:"Personal chat",played:false,available:true,shared:false};
    let newUnread=true;
    await page.route("**/api/v1/**",async route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
        user:{id:owner,handle:owner,chesscom:owner},csrfToken:"fixture",
        challenges:[{...recent,replies:recent.replies.map(r=>({...r,read:!newUnread}))},old,viewed,played],
        deliveries:[incoming],
        workspace:{games:[game],draft:null,revision:0},features:{engineChallenges:true}}});
      if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:true,moments:[highlight]}});
      return route.fulfill({json:{items:[],total:0}});
    });
    await page.goto("/home");
    const shelf=page.getByRole("region",{name:"Your highlights",exact:true});
    await expect(shelf.getByRole("link",{name:/Review and share/})).toBeVisible();
    await expect(page.locator(".home-primary > section").first()).toHaveAttribute("aria-label","Your highlights");
    await expect(page.getByRole("region",{name:"Your turn"})).toContainText("A challenge from a friend");
    const cue=page.getByRole("region",{name:"Recent responses"});
    await expect(cue.getByRole("link",{name:"1 new response · View responses"})).toBeVisible();
    await expect(cue.getByRole("link")).toHaveCount(1);
    await expect(page.getByText("Old unread reply position",{exact:true})).toHaveCount(0);
    await expect(page.getByText("Already read reply position",{exact:true})).toHaveCount(0);
    await expect(page.getByText("My previous attempt",{exact:true})).toHaveCount(0);
    await page.screenshot({path:test.info().outputPath(`highlights-first-${viewport.width}.png`)});
    await cue.getByRole("link").click();
    await expect(page).toHaveURL(/\/responses$/);
    const unread=page.getByRole("region",{name:"Unread responses"});
    await expect(unread.getByText("Recent reply position",{exact:true})).toBeVisible();
    await expect(unread.getByText("Old unread reply position",{exact:true})).toBeVisible();
    await expect(page.getByRole("region",{name:"Past challenges"}).getByText("Already read reply position",{exact:true})).toBeVisible();
    // Old unread remains unread in Responses but doesn't keep the Home cue alive.
    newUnread=false;
    await page.goto("/home");
    await expect(page.getByRole("region",{name:"Your highlights",exact:true})).toBeVisible();
    await expect(page.getByRole("region",{name:"Recent responses"})).toHaveCount(0);
  });
}

test("sync games checks both linked providers and fresh highlights appear in the timeline",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const fresh={...highlight,gameId:"00000000-0000-4000-8000-000000000200",
    provider:"lichess",opponent:"fresh_opponent",finishedAt:Date.now()-60_000,impact:40};
  const calls:string[]=[];
  let found=false;
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap"))return route.fulfill({json:{...emptyView,
      user:{id:"fixture_owner",handle:"fixture_owner",chesscom:"fixture_owner",lichess:"fixture_owner"},csrfToken:"fixture",
      workspace:{games:[game],draft:null,revision:0}}});
    if(url.pathname.endsWith("/games/import")&&route.request().method()==="POST"){
      const body=route.request().postDataJSON();
      expect(body).toMatchObject({mode:"player",saveShortcut:true,username:"fixture_owner"});
      calls.push(body.provider);
      return route.fulfill({json:{games:[],linked:true,nextBefore:null}});
    }
    if(url.pathname.endsWith("/moments"))return route.fulfill({json:{ready:true,moments:found?[highlight,fresh]:[highlight],
      scanProgress:{scanned:found?2:1,total:2},discovery:{phase:found?"complete":"recent",scanned:found?2:1,imported:2,target:2,
        qualified:found?2:1,empty:0,stale:0,suppressedDismissed:0,suppressedPublished:0,failures:0}}});
    return route.fulfill({json:{items:[],total:0}});
  });
  await page.goto("/games?filter=highlights");
  const gallery=page.getByRole("region",{name:"Highlights by date"});
  await expect(gallery.locator(".highlight-card")).toHaveCount(1);
  const platforms=page.getByLabel("Highlight platform");
  await platforms.getByRole("button",{name:"Lichess",exact:true}).click();
  await expect(page.getByText("No highlights from Lichess.")).toBeVisible();
  await platforms.getByRole("button",{name:"All platforms",exact:true}).click();
  await page.getByRole("button",{name:"Sync games"}).click();
  await expect(page.getByText("Games synced. New highlights will appear here as they’re found.")).toBeVisible();
  expect(calls.sort()).toEqual(["chesscom","lichess"]);
  await expect(gallery.locator(".highlight-card")).toHaveCount(1);
  found=true;
  // No navigation or focus event needed when an older highlight is present.
  await expect(gallery.locator(".highlight-card")).toHaveCount(2,{timeout:20_000});
  await expect(gallery.getByRole("link").first()).toHaveAttribute("href",new RegExp(fresh.gameId));
  await platforms.getByRole("button",{name:"Lichess",exact:true}).click();
  await expect(gallery.locator(".highlight-card")).toHaveCount(1);
  await expect(gallery.getByRole("link").first()).toHaveAttribute("href",new RegExp(fresh.gameId));
});
