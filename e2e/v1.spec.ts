import { test, expect, type BrowserContext } from "@playwright/test";
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import { discoverEnabled } from "../src/lib/launch-features";

const origin = "http://localhost:3000";
const pgn = '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0';

test("desktop sender + mobile recipient: sign-up continuation, publish, link, submit, compare, replay", async ({ browser }) => {
  const file = process.env.SM_TEST_SESSIONS;
  if (!file) throw Error("Seed disposable browser sessions using backend/tests/seed_browser.py.");
  const data = JSON.parse(readFileSync(file, "utf8")) as {
    accounts: {id:string;handle:string|null;token:string}[]; recipientHandle:string
  };
  const [sender, recipient] = data.accounts;
  const desktop = await browser.newContext({viewport:{width:1280,height:900}});
  const mobile = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const anon = await browser.newContext();
  const contexts:BrowserContext[]=[desktop,mobile,anon];
  const failures:string[]=[];
  try {
    await desktop.addCookies([{name:"samemove_session",value:sender.token,url:origin,httpOnly:true}]);
    await mobile.addCookies([{name:"samemove_session",value:recipient.token,url:origin,httpOnly:true}]);
    const a=await desktop.newPage(), b=await mobile.newPage(), visitor=await anon.newPage();
    for (const page of [a,b,visitor]) {
      page.on("pageerror",e=>failures.push(e.message));
      page.on("response",r=>{if(r.url().includes("/api/v1/") && r.status()>=500)failures.push(`API ${r.status()}`);});
    }
    await a.goto(origin+"/");
    await expect(a).toHaveURL(/\/home$/);
    await expect(a.getByRole("region",{name:"Find your highlights"}).getByRole("button",{name:"Find my highlights"})).toBeVisible();
    await a.goto(origin+"/create/pgn");
    await a.getByPlaceholder("1. e4 e5 2. Nf3 …").fill(pgn);
    await a.getByPlaceholder("Your chess username").fill("not-a-participant");
    await a.getByRole("button",{name:"Import PGN"}).click();
    await expect(a.getByRole("alert")).toBeVisible();
    await expect(a).toHaveURL(/\/create\/import\?source=pgn$/);
    await a.getByPlaceholder("Your chess username").fill("alice");
    const imported = a.waitForResponse(r=>r.url().endsWith("/api/v1/games/import") && r.request().method()==="POST");
    await a.getByRole("button",{name:"Import PGN"}).click();
    const importedGame = await (await imported).json();
    await expect(a).toHaveURL(/\/create\/moment\//);
    await expect(a.getByRole("button",{name:"Pick a position",exact:true})).toHaveCount(0);
    // Exercise link mode deterministically without a live provider dependency.
    const pickerUrl = a.url();
    await a.goto(origin+"/create/link");
    await a.getByPlaceholder("https://www.chess.com/game/…").fill("https://www.chess.com/game/live/123456789");
    await a.getByPlaceholder("Your username",{exact:true}).fill("alice");
    await a.route("**/api/v1/games/import", async route=>{
      expect(route.request().postDataJSON()).toMatchObject({mode:"link",username:"alice"});
      await route.fulfill({status:200,json:importedGame});
    },{times:1});
    await a.getByRole("button",{name:"Load game",exact:true}).click();
    await expect(a).toHaveURL(pickerUrl);
    await a.getByRole("button",{name:"Use this position"}).click();
    await a.getByPlaceholder("What would you play?").fill("Browser smoke: What would you play?");
    await expect(a.getByRole("button",{name:"Preview",exact:true})).toHaveCount(0);
    await expect(a.getByRole("button",{name:"Edit position",exact:true})).toBeVisible();
    await expect(a.getByRole("button",{name:"Continue to sharing",exact:false})).toBeEnabled();
    const context = a.getByRole("region",{name:"Advanced options"});
    const contextToggle = context.getByRole("button",{name:/^Advanced options/});
    const thought = context.getByPlaceholder("I wanted to trade queens, but missed the knight jump…");
    if (await contextToggle.getAttribute("aria-expanded") === "false") {
      await expect(thought).toBeHidden();
      await contextToggle.click();
    }
    await thought.fill("I wanted to control the center.");
    await contextToggle.click();
    await expect(thought).toBeHidden();
    await expect(contextToggle).toContainText("Note");
    await contextToggle.click();
    await expect(thought).toHaveValue("I wanted to control the center.");
    await contextToggle.click();
    await a.screenshot({path:test.info().outputPath("desktop-question-composer.png")});
    const eagerStories: string[] = [], separateLinks: string[] = [];
    a.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (/\/c\/[^/]+\/story$/.test(path)) eagerStories.push(path);
      if (request.method() === "POST" && path.endsWith("/shares/link")) separateLinks.push(path);
    });
    await a.getByRole("button",{name:"Continue"}).click();
    // The challenge-first share page gets its unlisted link in the publish transaction.
    await expect(a.getByRole("textbox",{name:"Share link"})).toHaveValue(/\/c\/[a-f0-9-]+/);
    await expect(a.getByRole("link",{name:"Track results",exact:true})).toBeVisible();
    await expect(a.getByRole("button",{name:"Publish publicly",exact:true})).toBeHidden();
    await expect(a.locator("main > section").first()).toHaveAttribute("aria-label","External sharing");
    await expect(a.getByRole("region",{name:"Private sharing"})).toHaveCount(0);
    await expect(a.getByText(discoverEnabled?/stays off Discover and your profile/:/stays off your public profile/)).toBeVisible();
    await a.screenshot({path:test.info().outputPath("desktop-first-share.png")});
    await expect(a.getByRole("textbox",{name:"Share link"})).toHaveValue(/\/c\/[a-f0-9-]+/);
    const link=await a.getByRole("textbox",{name:"Share link"}).inputValue();
    const share=link.split("/").at(-1)!;
    await expect(a.getByRole("link",{name:"WhatsApp"})).toHaveAttribute("href",/https:\/\/wa.me/);
    await expect(a.getByRole("link",{name:"Track results",exact:true})).toBeVisible();
    await expect(a.getByRole("link",{name:"Telegram"})).toBeHidden();
    expect(separateLinks).toHaveLength(0);
    expect(eagerStories).toHaveLength(0);
    await a.getByText("More sharing options",{exact:true}).click();
    await expect(a.getByRole("link",{name:"Telegram"})).toBeVisible();
    await expect(a.getByRole("button",{name:"Share as image",exact:true})).toBeEnabled();
    await expect.poll(() => eagerStories.length).toBe(1);
    await a.getByText("More sharing options",{exact:true}).click();

    // Link unfurlers get per-link Open Graph and X card tags in the first HTML.
    const unfurl=await (await visitor.request.get(link,{headers:{"user-agent":"facebookexternalhit/1.1"}})).text();
    expect(unfurl).toMatch(/<meta property="og:title" content="@[^"]+ sent you a position"/);
    expect(unfurl).toMatch(/<meta property="og:image" content="https?:\/\/[^"]+\/c\/[a-f0-9-]+\/opengraph-image/);
    expect(unfurl).toContain('<meta name="twitter:card" content="summary_large_image"');
    expect(unfurl).toContain('<meta name="robots" content="noindex, nofollow"');
    const story=await visitor.request.get(origin+"/c/"+share+"/story");
    expect(story.headers()["content-type"]).toBe("image/png");

    // A signed-out visitor picks a move first; only locking it in asks for Google.
    await visitor.goto(link+"?s=wa");
    await expect(visitor.locator(".position-invitation.bg-lime")).toBeVisible();
    await expect(visitor.getByRole("button",{name:"Lock in move"})).toBeDisabled();
    await expect(visitor.getByText("You play White",{exact:true})).toBeVisible();
    await expect(visitor.getByText("1 move",{exact:true})).toBeVisible();
    expect(await visitor.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await expect(visitor).toHaveURL(link);
    await expect(visitor.getByText("I wanted to control the center.",{exact:false})).toHaveCount(0);
    const preview=await visitor.request.get(origin+"/api/v1/bootstrap?token="+share);
    expect((await preview.json()).current.answerUci).toBe("");
    await visitor.getByRole("button",{name:"e2",exact:true}).click();
    await visitor.getByRole("button",{name:"e4",exact:true}).click();
    await visitor.getByRole("button",{name:"Change",exact:true}).click();
    await visitor.getByRole("button",{name:"e2",exact:true}).click();
    await visitor.getByRole("button",{name:"e4",exact:true}).click();
    await expect(visitor).toHaveURL(link);
    await visitor.getByRole("button",{name:"Sign in to lock in e4"}).click();
    await expect(visitor).toHaveURL(/\/sign-in\?next=.*move%3De2e4/);
    await expect(visitor.getByRole("button",{name:"Continue with Google"})).toBeVisible();
    await expect(visitor.getByText(/Sign in to lock in e4 and see/)).toBeVisible();

    // This seeded session represents a Google callback before username creation; the guest's move survives it.
    await b.goto(link);
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await b.getByRole("button",{name:"Sign in to lock in d4"}).click();
    await expect(b).toHaveURL(/\/username\?next=/);
    await b.getByPlaceholder("@username").fill(data.recipientHandle);
    await b.getByRole("button",{name:"Play the position"}).click();
    // Back on the board the move is already picked; one tap locks it in (the share is accepted on open).
    await expect(b).toHaveURL(link+"?move=d2d4");
    await expect(b.locator(".position-invitation.bg-lime")).toBeVisible();
    await expect(b.getByText("You picked this before signing in.",{exact:false})).toBeVisible();
    await b.getByRole("button",{name:"Lock in d4"}).click();
    await expect(b).toHaveURL(/\/reveal\//);
    await expect(b.getByText("I wanted to control the center.",{exact:false})).toBeVisible();
    await expect(b.getByRole("button",{name:"Replay your move"})).toContainText("d4");
    const analysis = b.getByRole("region",{name:"Challenge analysis"});
    await expect(analysis).toBeVisible();
    await expect(analysis.locator("[data-square]")).toHaveCount(64);
    await expect(analysis.getByRole("button",{name:"Their game",exact:true})).toHaveAttribute("aria-pressed","true");
    await expect(analysis.getByRole("button",{name:"Pause",exact:true})).toHaveCount(0);
    await expect(analysis.getByRole("list",{name:"Moves"}).getByRole("button").first()).toHaveAttribute("aria-pressed","true");
    await expect(b.getByRole("heading",{name:"Different moves!"})).toBeVisible();
    await expect(b.getByRole("region",{name:"Recommended continuations"})).toBeHidden();
    const bestQuick=b.getByRole("button",{name:/^Best move /});
    await expect(bestQuick).toBeVisible({timeout:25000});
    await expect(bestQuick).toHaveCount(1);
    await b.screenshot({path:test.info().outputPath("mobile-reveal-first-view.png"),fullPage:true});
    await bestQuick.click();
    await expect(analysis.getByRole("button",{name:/^Best move /})).toHaveAttribute("aria-pressed","true");
    await b.getByText("Engine analysis · Stockfish",{exact:true}).click();
    const recommendations=b.getByRole("region",{name:"Recommended continuations"});
    await expect(recommendations.getByText(/^Depth /)).toBeVisible({timeout:25000});
    const recommended=await recommendations.locator(".review-continuation").allTextContents();
    expect(recommended.length).toBeGreaterThan(0);
    // UCI recommendations must be visibly drawn, not just render a marker head.
    expect(await b.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await expect(b.getByRole("region",{name:"First move comparison"}).locator(".review-score")).toHaveCount(2,{timeout:25000});
    await b.screenshot({path:test.info().outputPath("mobile-review-default.png")});
    await analysis.getByRole("button",{name:"Your move",exact:true}).click();
    await expect(analysis.getByRole("list",{name:"Moves"})).toContainText("d4");
    await analysis.getByRole("button",{name:"Their game",exact:true}).click();
    await expect(analysis.getByRole("list",{name:"Moves"})).toContainText("e4");
    expect(await recommendations.locator(".review-continuation").allTextContents()).toEqual(recommended);
    await recommendations.getByRole("button",{name:/Review .* continuation/}).first().click();
    await expect(analysis.getByRole("button",{name:/^Best move /})).toHaveAttribute("aria-pressed","true");
    await expect(analysis.getByRole("list",{name:"Moves"})).toBeVisible();
    await expect(analysis.locator(".board-arrow").first()).toHaveAttribute("stroke", "#3f9a2c");
    await expect(b.locator(".move-comparison")).toHaveCount(0);
    await b.screenshot({path:test.info().outputPath("mobile-reveal-comparison.png")});
    await b.getByRole("link",{name:"See how the game ended"}).click();
    await expect(b).toHaveURL(/\/ending\//);
    await expect(b.getByRole("button",{name:"e4",exact:true}).first()).toBeVisible();
    // The recipient becomes a creator without adding a friendship or
    // authenticating to a chess provider.
    await b.getByRole("link",{name:"Send one back"}).click();
    await expect(b).toHaveURL(/\/home\?from=reply$/);
    await expect(b.getByRole("region",{name:"Find your highlights"})).toBeVisible();
    await b.getByRole("link",{name:"Import a game instead"}).click();
    await expect(b).toHaveURL(/\/games$/);
    await b.screenshot({path:test.info().outputPath("mobile-send-back-import.png")});
    await b.getByRole("link",{name:"Use Lichess, a game link or PGN"}).click();
    await expect(b).toHaveURL(/source=lichess/);
    await b.getByRole("tab",{name:"PGN"}).click();
    await b.getByPlaceholder("1. e4 e5 2. Nf3 …").fill(pgn);
    await b.getByPlaceholder("Your chess username").fill("alice");
    await b.getByRole("button",{name:"Import PGN"}).click();
    await expect(b).toHaveURL(/\/create\/moment\//);
    await b.getByRole("button",{name:"Use this position"}).click();
    await b.getByPlaceholder("What would you play?").fill("Your turn to try mine");
    await expect(b.getByRole("button",{name:"Continue to sharing",exact:false})).toBeInViewport();
    await b.screenshot({path:test.info().outputPath("mobile-question-composer.png")});
    await b.getByRole("button",{name:"Continue"}).click();
    await expect(b.locator("main > section").first()).toHaveAttribute("aria-label","External sharing");
    await expect(b.getByRole("textbox",{name:"Share link"})).toHaveValue(/\/c\/[a-f0-9-]+/);
    await b.screenshot({path:test.info().outputPath("mobile-return-position-share.png")});

    await a.goto(origin+"/");
    await expect(a).toHaveURL(/\/home$/);
    const responses=a.getByRole("region",{name:"Recent responses"});
    await expect(responses.getByRole("link",{name:/1 new response · View responses/})).toBeVisible();
    await expect(responses.getByText("Browser smoke: What would you play?")).toHaveCount(0);
    await expect(a.locator(".home-primary > section").first()).toHaveAttribute("aria-label","Find your highlights");
    await expect(a.getByRole("region",{name:"Community puzzles"})).toHaveCount(0);
    await expect(a.getByRole("region",{name:"Your highlights",exact:true})).toHaveCount(0);
    await expect(a.getByRole("region",{name:"Find your highlights",exact:true})).toBeVisible();
    await a.goto(origin+"/profile");
    const recap=a.getByRole("region",{name:"Your weekly recap"});
    await expect(recap.getByText("Moves received")).toBeHidden();
    await recap.getByRole("button",{name:/View recap/}).click();
    await expect(recap.getByText("Moves received")).toBeVisible();
    await expect(recap.locator(".home-recap-stat").first()).toContainText("1");
    await a.screenshot({path:test.info().outputPath("desktop-personal-home.png")});
    await recap.getByRole("button",{name:"Share my recap"}).click();
    await expect(recap.getByRole("button",{name:"Save image"})).toBeEnabled();
    const download=a.waitForEvent("download");
    await recap.getByRole("button",{name:"Save image"}).click();
    expect((await download).suggestedFilename()).toBe("samemove-weekly-recap.png");
    await recap.getByRole("button",{name:"Close"}).click();
    await recap.getByRole("link",{name:"Milestones"}).click();
    const milestones=a.getByRole("region",{name:"Your milestones"});
    await expect(milestones.locator(".milestone-chip").filter({hasText:"First spark"})).toBeVisible();
    await milestones.getByText("See all milestones").click();
    await expect(milestones.locator(".milestone-next")).toBeHidden();
    await expect(milestones.locator(".milestone-details").getByRole("progressbar",{name:"Position maker progress"})).toHaveAttribute("value","1");
    await a.screenshot({path:test.info().outputPath("desktop-private-milestones.png")});
    await a.goto(origin+"/responses");
    const resultCard = a.getByRole("article").filter({hasText:"Browser smoke: What would you play?"});
    await expect(resultCard.locator(".result-status")).toHaveCount(1);
    await expect(resultCard.getByText("1 response",{exact:true})).toBeVisible();
    await expect(resultCard.locator(".position-progress-track")).toHaveCount(0);
    await a.screenshot({path:test.info().outputPath("desktop-compact-results.png")});
    await resultCard.getByText("Browser smoke: What would you play?",{exact:true}).click();
    await expect(a).toHaveURL(/\/responses\//);
    await expect(a.getByText(new RegExp(data.recipientHandle)).first()).toBeVisible();
    await expect(a.getByText("d4",{exact:true}).first()).toBeVisible();
    await expect(a.getByRole("region",{name:"Scoreboard"})).toContainText("They found a different idea");
    await a.locator(".response-choice-person").first().click();
    await expect(a.getByRole("region",{name:"Challenge analysis"}).locator('[data-square="d4"] [data-board-piece]')).toHaveCount(1);
    await a.getByText("Share the outcome",{exact:true}).click();
    const outcome=a.getByLabel("Spoiler-free outcome");
    await expect(outcome).toContainText("Attempts");
    await expect(outcome).toContainText("0 of 1 matched the creator");
    await expect(outcome.locator(".position-thumbnail")).toBeVisible();
    const outcomeDownload=a.waitForEvent("download");
    await a.getByRole("button",{name:"Save image"}).click();
    expect((await outcomeDownload).suggestedFilename()).toBe("samemove-results.png");
    await expect(outcome.getByText("d4",{exact:true})).toHaveCount(0);
    await a.screenshot({path:test.info().outputPath("desktop-outcome.png")});
    await a.getByText("Share the outcome",{exact:true}).click();
    // Management is collapsed until the sender explicitly opens it.
    await expect(a.getByLabel("Public link funnel")).toBeHidden();
    await a.getByText("Manage position",{exact:true}).click();
    // The sender sees the funnel: two opens (one tagged WhatsApp), two sign-in starts, one play.
    await expect(a.getByLabel("Public link funnel")).toContainText("2 opened");
    await expect(a.getByLabel("Public link funnel")).toContainText("2 picked a move");
    await expect(a.getByLabel("Public link funnel")).toContainText("2 started sign-in");
    await expect(a.getByLabel("Public link funnel")).toContainText("1 played");
    await expect(a.getByText("Most opens from WhatsApp.")).toBeVisible();

    // A second visit to the same link can only show the locked move.
    await b.goto(link);
    await expect(b).toHaveURL(/\/reveal\//);
    await expect(b.getByRole("button",{name:"Replay your move"})).toContainText("d4");

    // Disabling the link turns it into a closed page that still points newcomers at making their own.
    await a.getByRole("button",{name:"Disable all links"}).click();
    await a.getByRole("button",{name:"Confirm"}).click();
    await expect(a.getByRole("button",{name:"Disable all links"})).toHaveCount(0);
    await visitor.goto(link);
    await expect(visitor.getByRole("heading",{name:"This position is closed"})).toBeVisible();
    await expect(visitor.getByText(/Ask @\S+ for a new one/)).toBeVisible();
    await expect(visitor.getByRole("link",{name:"Make your own"})).toBeVisible();
    expect(failures).toEqual([]);
  } finally {
    for(const context of contexts)await context.close().catch(()=>{});
  }
});

test("group approval, direct + group inbox, spoiler gate and shared position discussion", async ({browser})=>{
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {
    accounts:{id:string;handle:string;token:string}[];
  };
  const [owner,member,newcomer]=data.accounts.slice(3);
  const contexts=await Promise.all([0,1,2].map(i=>browser.newContext({viewport:i===2?{width:390,height:844}:{width:1280,height:900}})));
  try{
    for(const [i,account] of [owner,member,newcomer].entries()){
      await contexts[i].addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    }
    async function api(i:number,path:string,body?:unknown,method=body===undefined?"GET":"POST",key?:string){
      const request=contexts[i].request;
      const session=await (await request.get(origin+"/api/v1/session")).json();
      const headers:Record<string,string>={origin,"x-csrf-token":session.csrfToken};
      if(key)headers["Idempotency-Key"]=key;
      const r=await request.fetch(origin+"/api/v1"+path,{method,headers,...(body===undefined?{}:{data:body})});
      expect(r.ok(),path+" "+await r.text()).toBeTruthy();
      return r.json();
    }
    const cmd=(i:number,action:string,input:unknown)=>api(i,"/compat/actions/"+action,{input});
    await cmd(0,"friend",{target:member.id});
    await cmd(1,"friendAccept",{target:owner.id});
    await cmd(1,"friend",{target:newcomer.id});
    await cmd(2,"friendAccept",{target:member.id});
    const {value:gid}=await cmd(0,"circleCreate",{name:"Browser chess group",targets:[member.id]});
    const [a,b,c]=await Promise.all(contexts.map(ctx=>ctx.newPage()));
    await b.goto(origin+"/chat/group-"+gid);
    await b.getByRole("button",{name:"Join group"}).click();
    await expect(b.getByRole("textbox",{name:"Message",exact:true})).toBeVisible();
    await cmd(1,"circleInvite",{circle:gid,targets:[newcomer.id]});
    await c.goto(origin+"/chat/group-"+gid);
    await c.getByRole("button",{name:"Join group"}).click();
    await expect(c.getByText("Waiting for the group owner to approve your request.")).toBeVisible();
    await a.goto(origin+"/circles/"+gid);
    await a.getByRole("button",{name:"Approve",exact:true}).click();
    await expect(a.getByText(/3 members/)).toBeVisible();
    await expect(c.getByRole("textbox",{name:"Message",exact:true})).toBeVisible({timeout:30000});
    // A personal chat and this group coexist in the same inbox.
    await cmd(0,"chatSend",{conversation:"person-"+member.id,text:"Private hello"});
    const {games}=await api(0,"/games/import",{mode:"pgn",provider:"chesscom",username:"alice",pgn});
    const position={gameId:games[0].id,plyIndex:0,question:"Group puzzle",note:""};
    const draft=await api(0,"/draft",{...position,expectedRevision:0},"PUT");
    const {id:challenge}=await api(0,"/challenges",{...position,draftRevision:draft.revision},"POST","browser-group-"+gid);
    // Recent destinations are suggestions, not a hidden preselection.
    await a.evaluate(({ownerId, memberId, gid}) => localStorage.setItem(
      "samemove-last-destination:"+ownerId, JSON.stringify({people:[memberId],groups:[gid]})
    ), {ownerId:owner.id, memberId:member.id, gid});
    await a.goto(origin+"/create/share?token="+challenge+"&legacy=1");
    const picker=a.getByRole("region",{name:"Private sharing"});
    const person=picker.getByRole("checkbox",{name:"@"+member.handle,exact:true});
    const group=picker.getByRole("checkbox",{name:"Browser chess group (group)",exact:true});
    await expect(person).not.toBeChecked();
    await expect(group).not.toBeChecked();
    await expect(picker.locator(".share-recipient")).toHaveCount(2);
    await expect(picker.getByRole("button",{name:"Send position",exact:true})).toBeDisabled();
    await expect(picker.getByText("Friend · Recent")).toBeVisible();
    await person.check();
    await picker.getByRole("searchbox").fill("chess group");
    await expect(person).toHaveCount(0);
    await group.check();
    await picker.getByRole("searchbox").fill("no matching destinations");
    await expect(picker.getByText("No matching friends or groups.")).toBeVisible();
    await expect(picker.getByLabel("Selected recipients")).toContainText("2 selected");
    await picker.getByRole("searchbox").fill("");
    await a.screenshot({path:test.info().outputPath("desktop-unified-send-picker.png")});
    // A rejected write preserves the selected recipients for an explicit retry.
    const sendPath="**/api/v1/challenges/"+challenge+"/shares";
    await a.route(sendPath, route=>route.fulfill({status:422,json:{detail:{code:"TOO_MANY_RECIPIENTS"}}}),{times:1});
    await picker.getByRole("button",{name:"Send to 2 chats",exact:true}).click();
    await expect(picker.getByText("Send to at most 100 people at once.")).toBeVisible();
    await expect(person).toBeChecked();
    await expect(group).toBeChecked();
    await picker.getByRole("button",{name:"Send to 2 chats",exact:true}).click();
    const receipt=a.getByRole("region",{name:"Send confirmation"});
    await expect(receipt.getByRole("heading",{name:"Sent to 2 chats"})).toBeVisible();
    await expect(receipt.getByText("@"+member.handle,{exact:true})).toBeVisible();
    await expect(receipt.getByText("Browser chess group",{exact:true})).toBeVisible();
    await expect(picker).toHaveCount(0);
    await a.screenshot({path:test.info().outputPath("desktop-send-confirmation.png")});
    await receipt.getByRole("button",{name:"Share again",exact:true}).click();
    await expect(person).not.toBeChecked();
    await expect(group).not.toBeChecked();
    await expect(picker.getByText("Friend · Already shared")).toBeVisible();
    await expect(picker.getByText("Group · Already shared")).toBeVisible();
    await expect(a.getByRole("textbox",{name:"Share link"})).toHaveCount(0);
    await a.getByRole("link",{name:"Track results",exact:true}).click();
    await expect(a).toHaveURL(origin+"/responses/"+challenge);
    await b.goto(origin+"/inbox?legacy=1");
    const list=b.getByRole("region",{name:"Inbox conversations"});
    await expect(list.getByRole("link",{name:/Browser chess group/})).toBeVisible();
    await expect(list.locator('a[href="/chat/person-'+owner.id+'"]')).toBeVisible();
    await b.getByRole("button",{name:"Groups",exact:true}).click();
    await expect(list.locator('a[href="/chat/person-'+owner.id+'"]')).toHaveCount(0);
    await list.getByRole("link",{name:/Browser chess group/}).click();
    const card=b.getByRole("article").filter({hasText:"Group puzzle"});
    await expect(card.getByText("Play to reply")).toBeVisible();
    await card.getByRole("link",{name:"Play position"}).click();
    await expect(b).toHaveURL(/\/inbox\/position\//);
    await expect(b.locator(".position-invitation.bg-lime")).toBeVisible();
    await expect(b.getByRole("heading",{name:"Group puzzle"})).toBeVisible();
    await expect(b.getByText(/sent a position · Browser chess group/)).toBeVisible();
    const privateId=b.url().split("/").at(-1)!;
    const privateView=await (await b.request.get(origin+"/api/v1/bootstrap?token="+privateId)).json();
    expect(privateView.current.answerUci).toBe("");
    expect(privateView.current.gamePgn).toBe("");
    await b.screenshot({path:test.info().outputPath("desktop-group-invitation.png")});
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await expect(b).toHaveURL(origin+"/inbox/position/"+privateId);
    await b.getByRole("button",{name:"Lock in d4"}).click();
    await expect(b.getByRole("button",{name:"Replay your move"})).toContainText("d4");
    await b.getByText("Engine analysis · Stockfish",{exact:true}).click();
    await expect(b.getByRole("region",{name:"Recommended continuations"}).getByText(/^Depth /)).toBeVisible({timeout:25000});
    await b.screenshot({path:test.info().outputPath("desktop-review.png"),fullPage:true});
    await b.getByText("Discuss this position",{exact:false}).click();
    await b.getByRole("textbox",{name:"Comment on this position"}).fill("Group move discussion");
    await b.getByRole("button",{name:"Post comment"}).click();
    await expect(b.getByText("Group move discussion",{exact:true})).toBeVisible();
    await b.goto(origin+"/chat/group-"+gid);
    await expect(b.getByText("Group move discussion",{exact:true})).toBeVisible();
    await b.getByRole("textbox",{name:"Message",exact:true}).fill("Hello group");
    await b.getByRole("textbox",{name:"Message",exact:true}).press("Enter");
    await expect(b.getByText("Hello group",{exact:true})).toBeVisible();
    await b.getByRole("button",{name:"Shared positions"}).click();
    await expect(b.getByRole("region",{name:"Shared positions"}).getByRole("button",{name:/Group puzzle/})).toBeVisible();
    await b.getByRole("region",{name:"Shared positions"}).getByRole("button",{name:/Group puzzle/}).click();
    await expect(card).toBeVisible();
    await c.reload();
    const cCard=c.getByRole("article").filter({hasText:"Group puzzle"});
    await expect(cCard.getByText("Play to reply")).toBeVisible();
    await expect(cCard.getByText("d4",{exact:true})).toHaveCount(0);
    await expect(c.getByText("Group move discussion",{exact:true})).toHaveCount(0);
    await expect(c.getByText("Hello group",{exact:true})).toBeVisible();
    const view=await api(2,"/bootstrap");
    const delivery=view.deliveries.find((d:{circleId:string})=>d.circleId===gid);
    const locked=await api(2,"/bootstrap?token="+delivery.share);
    expect(locked.current.answerUci).toBe("");
    expect(locked.current.replies).toEqual([]);
    await c.goto(origin+"/chat/group-"+gid+"?position="+delivery.share+"&reply=1");
    await expect(c.getByRole("textbox",{name:"Message",exact:true})).toBeVisible();
    await expect(c.getByRole("textbox",{name:"Reply to position"})).toHaveCount(0);
    await api(2,"/shares/"+delivery.share+"/attempts",{uci:"f2f3"});
    await c.goto(origin+"/reveal/"+delivery.share);
    await c.getByText("Engine analysis · Stockfish",{exact:true}).click();
    const comparison=c.getByRole("region",{name:"First move comparison"});
    await expect(comparison.getByText("f3",{exact:true})).toBeVisible();
    await expect(comparison.getByText(/Focused Stockfish comparison/)).toBeVisible({timeout:30000});
    await expect(comparison.locator(".review-score")).toHaveCount(2);
    await expect(c.getByRole("region",{name:"Other players’ responses"})).toContainText("d4");
    await c.screenshot({path:test.info().outputPath("mobile-review-focused.png"),fullPage:true});
    await c.goto(origin+"/chat/group-"+gid);
    await expect(c.getByText("Group move discussion",{exact:true})).toBeVisible();
    await cCard.getByRole("button",{name:"Reply",exact:true}).click();
    await c.getByRole("textbox",{name:"Reply to position"}).fill("Nice alternative!");
    await c.getByRole("button",{name:"Send",exact:true}).click();
    await expect(c.getByText("Nice alternative!",{exact:true})).toBeVisible();
    await b.goto(origin+"/chat/group-"+gid);
    await expect(b.getByText("Nice alternative!",{exact:true})).toBeVisible();
    const ownerView=await api(0,"/bootstrap");
    expect(ownerView.challenges.find((d:{token:string})=>d.token===challenge).replies).toHaveLength(2);
  } finally{
    for(const context of contexts)await context.close().catch(()=>{});
  }
});

test("in-app direct send is findable: chat preview, turn banner and intro card", async ({browser})=>{
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {
    accounts:{id:string;handle:string;token:string}[];
  };
  const [sender,friend]=data.accounts.slice(6);
  const contexts=await Promise.all([0,1].map(i=>browser.newContext({viewport:i?{width:390,height:844}:{width:1280,height:900}})));
  try{
    for(const [i,account] of [sender,friend].entries()){
      await contexts[i].addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    }
    async function api(i:number,path:string,body?:unknown,method=body===undefined?"GET":"POST",key?:string){
      const request=contexts[i].request;
      const session=await (await request.get(origin+"/api/v1/session")).json();
      const headers:Record<string,string>={origin,"x-csrf-token":session.csrfToken};
      if(key)headers["Idempotency-Key"]=key;
      const r=await request.fetch(origin+"/api/v1"+path,{method,headers,...(body===undefined?{}:{data:body})});
      expect(r.ok(),path+" "+await r.text()).toBeTruthy();
      return r.json();
    }
    await api(0,"/compat/actions/friend",{input:{target:friend.id}});
    await api(1,"/compat/actions/friendAccept",{input:{target:sender.id}});
    const {games}=await api(0,"/games/import",{mode:"pgn",provider:"chesscom",username:"alice",pgn});
    const gamePage=await contexts[0].newPage();
    await gamePage.goto(origin+"/games");
    await expect(gamePage.getByText("Imported games",{exact:true})).toBeVisible();
    await expect(gamePage.locator(".games-stats, .games-filter-count")).toHaveCount(0);
    await gamePage.close();
    const position={gameId:games[0].id,plyIndex:0,question:"Direct puzzle",note:""};
    const draft=await api(0,"/draft",{...position,expectedRevision:0},"PUT");
    const {id:challenge}=await api(0,"/challenges",{...position,draftRevision:draft.revision},"POST","browser-direct-"+friend.id);
    // A deliberate chat destination remains selected, but confirmation is
    // still required. Use the mobile viewport for the sender too.
    const sendPage=await contexts[0].newPage();
    await sendPage.setViewportSize({width:390,height:844});
    await sendPage.goto(origin+"/games?friend="+friend.id);
    await expect(sendPage.getByText("Pick a moment to send to @"+friend.handle+".",{exact:false})).toBeVisible();
    await expect.poll(()=>sendPage.evaluate(()=>sessionStorage.getItem("samemove-share-target"))).toContain(friend.id);
    await sendPage.goto(origin+"/create/share?token="+challenge+"&legacy=1");
    const target=sendPage.getByRole("checkbox",{name:"@"+friend.handle,exact:true});
    await expect(target).toBeChecked();
    await sendPage.screenshot({path:test.info().outputPath("mobile-unified-send-picker.png")});
    expect(await sendPage.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await sendPage.getByRole("button",{name:"Send to @"+friend.handle,exact:true}).click();
    const receipt=sendPage.getByRole("region",{name:"Send confirmation"});
    await expect(receipt.getByRole("heading",{name:"Sent to",exact:true})).toBeVisible();
    await expect(receipt.getByRole("list",{name:"Sent to"}).getByText("@"+friend.handle,{exact:true})).toBeVisible();
    expect(await sendPage.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await expect(sendPage.getByRole("checkbox",{name:"@"+friend.handle,exact:true})).toHaveCount(0);
    await sendPage.screenshot({path:test.info().outputPath("mobile-send-confirmation.png")});
    await receipt.getByRole("link",{name:"Track results",exact:true}).click();
    await expect(sendPage).toHaveURL(origin+"/responses/"+challenge);
    await sendPage.close();
    const b=await contexts[1].newPage();
    await b.goto(origin+"/people");
    await b.getByRole("link",{name:"@"+sender.handle,exact:true}).click();
    await expect(b.getByRole("button",{name:"Follow",exact:true})).toBeVisible();
    await expect(b.getByRole("link",{name:"Open chat"})).toHaveCount(0);
    await b.getByRole("button",{name:"Follow",exact:true}).click();
    await expect(b.getByRole("button",{name:"Following · Unfollow"})).toBeVisible();
    await b.screenshot({path:test.info().outputPath("mobile-friend-profile.png")});
    await b.goto(origin+"/home");
    await expect(b.getByRole("region",{name:"Your turn"}).getByRole("link").filter({hasText:"Play"})).toBeVisible();
    await b.screenshot({path:test.info().outputPath("mobile-personal-home.png")});
    await b.getByRole("link",{name:/^Activity · /}).filter({visible:true}).click();
    await expect(b.getByRole("heading",{name:"Activity."})).toBeVisible();
    await expect(b.locator(".bottom-nav a").nth(discoverEnabled?2:1)).toHaveText("Share");
    await expect(b.locator(".bottom-nav").getByRole("link",{name:"Discover"})).toHaveCount(discoverEnabled?1:0);
    await expect(b.locator(".bottom-nav a")).toHaveCount(discoverEnabled?5:4);
    await expect(b.locator(".bottom-nav").getByRole("link",{name:"Profile"})).toBeVisible();
    await expect(b.locator(".bottom-nav").getByRole("link",{name:"Friends"})).toHaveCount(0);
    await b.screenshot({path:test.info().outputPath("mobile-activity.png")});
    await b.getByRole("region",{name:"To play"}).getByRole("link").filter({hasText:"Direct puzzle"}).click();
    // The banner opens the same spoiler-safe green invitation as a shared link.
    await expect(b).toHaveURL(/\/inbox\/position\/[a-f0-9-]+$/);
    await expect(b.locator(".position-invitation.bg-lime")).toBeVisible();
    await expect(b.getByRole("button",{name:"Lock in move"})).toBeDisabled();
    await b.screenshot({path:test.info().outputPath("mobile-direct-invitation.png")});
    await b.getByRole("link",{name:"Back to activity"}).click();
    await expect(b).toHaveURL(/\/inbox$/);
    // The chat card opens the actual playable board, not a practice preview.
    await b.goto(origin+"/chat/person-"+sender.id);
    const card=b.getByRole("article").filter({hasText:"Direct puzzle"});
    await card.getByRole("link",{name:"Play position"}).click();
    await expect(b).toHaveURL(/\/inbox\/position\/[a-f0-9-]+$/);
    const invitationUrl=b.url();
    const directToken=invitationUrl.split("/").at(-1)!;
    await expect(b.getByRole("button",{name:"Lock in move"})).toBeDisabled();
    await b.getByRole("button",{name:"e2",exact:true}).click();
    await b.getByRole("button",{name:"e4",exact:true}).click();
    await expect(b).toHaveURL(invitationUrl);
    await expect(b.getByRole("button",{name:"e7",exact:true})).toBeDisabled();
    await expect(b.getByRole("button",{name:"Lock in e4"})).toBeEnabled();
    await b.getByRole("button",{name:"Change",exact:true}).click();
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await expect(b).toHaveURL(invitationUrl);
    await b.screenshot({path:test.info().outputPath("mobile-direct-picked.png")});
    await b.getByRole("button",{name:"Lock in d4"}).click();
    await expect(b).toHaveURL(origin+"/reveal/"+directToken);
    await expect(b.getByRole("button",{name:"Replay your move"})).toContainText("d4");
    const senderPage=await contexts[0].newPage();
    await senderPage.goto(origin+"/responses/"+challenge);
    await expect(senderPage.getByText("d4",{exact:true}).first()).toBeVisible();
    await expect(senderPage.getByLabel("Unread response").first()).toBeVisible();
    await senderPage.goto(origin+"/responses");
    await expect(senderPage.getByRole("article").filter({hasText:"Direct puzzle"}).locator(".result-status-played")).toBeVisible();
    // An old notification URL goes straight to the saved reveal, never a second attempt.
    await b.goto(origin+"/play/"+directToken);
    await expect(b).toHaveURL(origin+"/reveal/"+directToken);
    await expect(b.getByRole("heading",{name:"Different moves!"})).toBeVisible();
    await expect(b.getByRole("button",{name:/Lock in/})).toHaveCount(0);
  } finally{
    for(const context of contexts)await context.close().catch(()=>{});
  }
});

test("public publishing, profile counts, directional follow and following feed", async ({ browser }) => {
  const data = JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as { accounts: { id: string; handle: string; token: string }[] };
  const [author, follower] = data.accounts.slice(8);
  const contexts = await Promise.all([browser.newContext({viewport:{width:1280,height:900}}), browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}), browser.newContext()]);
  try {
    for (const [i, account] of [author, follower].entries()) await contexts[i].addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    async function api(i:number,path:string,method="GET",body?:unknown,key?:string) {
      const request=contexts[i].request;
      const session=await (await request.get(origin+"/api/v1/session")).json();
      const headers:Record<string,string>={ origin, "x-csrf-token": session.csrfToken ?? "" };
      if(key)headers["Idempotency-Key"]=key;
      const response=await request.fetch(origin+"/api/v1"+path,{method,headers,...(body===undefined?{}:{data:body})});
      expect(response.ok(),path+" "+await response.text()).toBeTruthy();
      return response.status() === 204 ? undefined : response.json();
    }
    const {games}=await api(0,"/games/import","POST",{mode:"pgn",provider:"chesscom",username:"alice",pgn});
    const {id:challenge}=await api(0,"/challenges","POST",{gameId:games[0].id,plyIndex:0,question:"Public browser puzzle",note:"private until played"},"browser-public-"+author.id);
    const [a,b,guest]=await Promise.all(contexts.map(c=>c.newPage()));
    // Fresh users have a profile, without publishing a game or opting in.
    await guest.goto(origin+"/u/"+follower.handle);
    await expect(guest.getByText("No public positions yet.",{exact:true})).toBeVisible();
    await expect(guest.getByRole("link",{name:"Sign in to follow"})).toBeVisible();
    await expect(guest.getByRole("region",{name:"Private account details"})).toHaveCount(0);
    await b.goto(origin+"/people");
    await b.getByPlaceholder("@username").fill(author.handle);
    await b.getByRole("button",{name:"Find player"}).click();
    await expect(b).toHaveURL(origin+"/people/"+author.handle);
    await expect(b.getByRole("button",{name:"Follow",exact:true})).toBeVisible();
    await expect(b.getByRole("link",{name:"View public profile"})).toHaveCount(0);
    await b.getByRole("button",{name:"Follow",exact:true}).click();
    await expect(b.getByRole("button",{name:"Following · Unfollow"})).toBeVisible();
    await a.goto(origin+"/create/share?token="+challenge);
    await a.locator("summary").filter({hasText:/^Advanced options/}).click();
    await a.getByRole("button",{name:"Publish publicly"}).click();
    await a.getByRole("textbox",{name:"Public collection"}).fill("Blitz moments");
    await a.getByRole("button",{name:"Confirm public publish"}).click();
    await expect(a.getByRole("heading",{name:"Published publicly",exact:true})).toBeVisible();
    await guest.goto(origin+"/u/"+author.handle);
    await expect(guest.getByRole("heading",{name:"@"+author.handle})).toBeVisible();
    await expect(guest.getByText("Public browser puzzle",{exact:true})).toBeVisible();
    await guest.getByLabel("Filter public positions by collection").selectOption("Blitz moments");
    await expect(guest.getByText("Public browser puzzle",{exact:true})).toBeVisible();
    await expect(guest.getByText("private until played")).toHaveCount(0);
    await expect(guest.getByRole("link",{name:"Sign in to follow"})).toBeVisible();
    await expect(guest.getByRole("region",{name:"Private account details"})).toHaveCount(0);
    const bot={headers:{"user-agent":"facebookexternalhit/1.1"}};
    const profileCard=await (await guest.request.get(origin+"/u/"+author.handle,bot)).text();
    expect(profileCard).toContain(`<meta property="og:title" content="@${author.handle} on SameMove"`);
    expect(profileCard).toMatch(/<meta property="og:image" content="https?:\/\/[^"]+\/u\/[a-z0-9_]+\/opengraph-image/);
    expect(profileCard).not.toContain("noindex");

    const profileImage=await guest.request.get(origin+"/u/"+author.handle+"/opengraph-image");
    expect(profileImage.headers()["content-type"]).toBe("image/png");
    expect(await (await guest.request.get(origin+"/u/nobody_here_404",bot)).text()).toContain('<meta name="robots" content="noindex, nofollow"');
    await a.goto(origin+"/u/"+author.handle);
    await expect(a.getByRole("button",{name:"Share profile"})).toBeVisible();
    await b.goto(origin+"/profile");
    await expect(b.getByRole("button",{name:"Share profile"})).toBeVisible();
    await expect(b.getByRole("button",{name:/Following$/})).toBeVisible();
    await expect(b.getByRole("region",{name:"Public positions"})).toBeVisible();
    await expect(b.getByRole("region",{name:"Private account details"})).toBeVisible();
    await expect(b.getByRole("link",{name:"Open profile"})).toHaveCount(0);
    await b.getByRole("button",{name:/Following$/}).click();
    await expect(b.getByRole("link",{name:new RegExp("@"+author.handle)})).toBeVisible();
    await expect(b.getByRole("button",{name:"Enable public profile"})).toHaveCount(0);
    await b.goto(origin+"/u/"+author.handle);
    await expect(b.getByRole("button",{name:"Following · Unfollow"})).toBeVisible();
    if(discoverEnabled){
      await b.goto(origin+"/discover");
      await expect(b.getByRole("button",{name:"For you",exact:true})).toHaveAttribute("aria-pressed","true");
      await expect(b.getByRole("region",{name:"Community puzzles"}).getByRole("link",{name:/Daily position/})).toBeVisible();
      await b.getByRole("button",{name:"Following",exact:true}).click();
      await expect(b.getByRole("button",{name:"Following",exact:true})).toHaveAttribute("aria-pressed","true");
      await expect(b.getByRole("link",{name:/Public browser puzzle/})).toBeVisible();
      await b.getByRole("button",{name:"Popular",exact:true}).click();
      await expect(b.getByRole("button",{name:"Popular",exact:true})).toHaveAttribute("aria-pressed","true");
      await expect(b.getByRole("link",{name:/Public browser puzzle/})).toBeVisible();
      await b.getByRole("button",{name:"Recent",exact:true}).click();
      await expect(b.getByRole("link",{name:/Public browser puzzle/})).toBeVisible();
      await b.getByRole("searchbox",{name:"Search public profiles"}).fill(author.handle);
      await expect(b.getByRole("link",{name:new RegExp("@"+author.handle)})).toBeVisible();
      await b.getByRole("searchbox",{name:"Search public profiles"}).fill("");
      await b.getByRole("button",{name:"Following",exact:true}).click();
      await b.getByRole("link",{name:/Public browser puzzle/}).click();
    }else{
      await b.goto(origin+"/discover");
      await expect(b).toHaveURL(origin+"/home");
      await expect(b.locator('a[href="/discover"]')).toHaveCount(0);
      await b.goto(origin+"/u/"+author.handle);
      await b.getByRole("link",{name:/Public browser puzzle/}).click();
    }
    await expect(b.locator(".position-invitation.bg-lime")).toBeVisible();
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await b.getByRole("button",{name:"Lock in d4"}).click();
    await expect(b).toHaveURL(/\/reveal\//);
    await expect(b.getByRole("region",{name:"Community moves"})).toBeVisible();
    await b.getByText("Discuss this position",{exact:false}).click();
    await b.getByRole("textbox",{name:"Comment on this position"}).fill("Public position reply");
    await b.getByRole("button",{name:"Post comment"}).click();
    await expect(b.getByText("Public position reply",{exact:true})).toBeVisible();
    await b.screenshot({path:test.info().outputPath("mobile-public-position-reply.png")});
    await a.goto(origin+"/inbox");
    await expect(a.getByRole("region",{name:"Discussion updates"}).getByText("Public browser puzzle")).toBeVisible();
    await a.getByRole("region",{name:"Discussion updates"}).getByRole("link").filter({hasText:"Public browser puzzle"}).click();
    await a.getByText(/Discuss this position/).click();
    await expect(a.getByText("Public position reply",{exact:true})).toBeVisible();
    await a.goto(origin+"/u/"+author.handle);
    await expect(a.locator(".public-primary-stat")).toContainText("1");
    await expect(a.getByRole("region",{name:"Public milestones"}).getByText("First spark")).toBeVisible();
    await guest.goto(origin+"/u/"+author.handle);
    await expect(guest.getByRole("region",{name:"Public milestones"}).getByText("First spark")).toBeVisible();
    await expect(guest.getByText("Ten moves in",{exact:true})).toHaveCount(0);
    await guest.screenshot({path:test.info().outputPath("guest-public-milestones.png")});
    await b.goto(origin+"/profile");
    await expect(b.getByRole("region",{name:"Your milestones"}).locator(".milestone-chip").filter({hasText:"First move"})).toBeVisible();
    await b.screenshot({path:test.info().outputPath("mobile-private-milestones.png")});
    await a.screenshot({path:test.info().outputPath("desktop-public-profile.png")});
    await expect(a.getByRole("button",{name:/^1\s*Followers$/})).toBeVisible();
    await a.getByRole("button",{name:/^1\s*Followers$/}).click();
    await expect(a.getByRole("link",{name:new RegExp("@"+follower.handle)})).toBeVisible();
    await a.getByRole("button",{name:"Close",exact:true}).click();
    await expect(a.getByText("1 played",{exact:true})).toBeVisible();
    await a.goto(origin+"/responses/"+challenge);
    await a.getByText("Manage position",{exact:true}).click();
    await expect(a.getByText("Most opens from Public pages.")).toBeVisible();
    await b.goto(origin+"/u/"+author.handle);
    await b.getByRole("button",{name:"Following · Unfollow"}).click();
    await expect(b.getByRole("button",{name:"Follow",exact:true})).toBeVisible();
    if(discoverEnabled){
      await b.goto(origin+"/discover");
      await b.getByRole("button",{name:"Following",exact:true}).click();
      await expect(b.getByText("Find people to follow",{exact:true})).toBeVisible();
    }
    await a.goto(origin+"/create/share?token="+challenge);
    await a.locator("summary").filter({hasText:/^Advanced options · Published publicly$/}).click();
    await a.getByRole("button",{name:"Unpublish"}).click();
    await expect(a.getByRole("button",{name:"Publish publicly"})).toBeVisible();
    await guest.goto(origin+"/u/"+author.handle);
    await expect(guest.getByText("No public positions yet.",{exact:true})).toBeVisible();
    await expect(guest.getByRole("region",{name:"Public milestones"})).toHaveCount(0);
  } finally {
    for(const context of contexts) await context.close().catch(()=>{});
  }
});

test("private cached moments are actionable from Home and Send", async ({ browser }) => {
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {accounts:{id:string;handle:string;token:string}[]};
  const account=data.accounts[10];
  const context=await browser.newContext({viewport:{width:390,height:844}});
  try {
    await context.addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    const a=await context.newPage();
    await a.goto(origin+"/home");
    const shelf=a.getByRole("region",{name:"Your highlights"});
    await expect(shelf.getByText("Mating combination",{exact:true})).toBeVisible();
    await expect(shelf.getByRole("link",{name:/Review and share/})).toBeVisible();
    await a.screenshot({path:test.info().outputPath("mobile-worth-sharing.png")});
    await a.goto(origin+"/games");
    const highlight=a.getByRole("link",{name:/game against sampleopponent.*highlight, mating combination, move 16/i});
    await expect(highlight).toBeVisible();
    await expect(highlight.getByText("Mating combination · Move 16")).toBeVisible();
    await a.getByRole("button",{name:"Highlights · 1"}).click();
    await expect(a).toHaveURL(/\/games\?filter=highlights$/);
    const gallery=a.getByRole("region",{name:"Highlights by date"});
    const board=gallery.getByRole("link",{name:/Review and share: Mating combination vs sampleopponent/});
    await expect(board).toBeVisible();
    await a.screenshot({path:test.info().outputPath("mobile-highlight-gallery.png")});
    await board.click();
    await expect(a).toHaveURL(/\/create\/moment\/[a-f0-9-]+\?ply=30&highlight=1$/);
    const quick=a.getByRole("region",{name:"Share-ready highlight"});
    await expect(quick.getByRole("heading",{name:"Send position"})).toBeVisible();
    await expect(quick.getByText("Mating combination",{exact:true})).toBeVisible();
    await expect(quick.locator(".highlight-review-board")).toHaveAttribute("data-ply","31");
    await a.screenshot({path:test.info().outputPath("mobile-recommended-picker.png")});
    await expect(quick.getByRole("textbox",{name:"Question"})).toHaveValue("What would you play?");
    await quick.getByRole("button",{name:"Next move"}).click();
    await expect(quick.locator(".highlight-review-board")).toHaveAttribute("data-ply","32");
    await expect(quick.getByRole("img",{name:/Engine evaluation:/})).toBeVisible();
    await expect(quick.getByRole("region",{name:"Engine analysis"})).toHaveCount(0);
    await expect(quick.locator(".board-arrows")).toHaveCount(0);
    // Browsing another ply with the engine always on must not change the published position.

    const published=a.waitForRequest(r=>r.url().endsWith("/api/v1/challenges") && r.method()==="POST");
    await quick.getByRole("button",{name:"Send position"}).click();
    expect((await published).postDataJSON()).toMatchObject({plyIndex:30,question:"What would you play?",challengeMode:"move",includeLink:false,note:""});
    await expect(a.getByRole("textbox",{name:"Share link"})).toHaveValue(/\/c\/[a-f0-9-]+/);
    await expect(a).toHaveURL(/\/create\/share\?token=/);
    await a.goto(origin+"/home");
    await expect(shelf.getByText(/No highlights waiting right now/)).toBeVisible();
    await expect(shelf.getByText("Mating combination",{exact:true})).toHaveCount(0);
  } finally {await context.close();}
});


test("share again from archived Results, keeping navigation mounted during scoped loads", async ({browser})=>{
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {
    accounts:{id:string;handle:string;token:string}[]; archive:{challenge:string;link:string}
  };
  const archive=data.accounts[11];
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const outsider=await browser.newContext();
  try {
    await context.addCookies([{name:"samemove_session",value:archive.token,url:origin,httpOnly:true}]);
    const a=await context.newPage();
    await a.goto(origin+"/responses");
    const share=a.getByRole("link",{name:"Share again: Archive challenge to share again"});
    await expect(a.getByRole("heading",{name:"Responses."})).toBeVisible();
    await expect(share).toHaveCount(0);
    await expect(a.getByRole("link",{name:/Share again: Closed archive fixture/})).toHaveCount(0);
    await a.getByRole("button",{name:"Load older positions"}).click();
    await expect(share).toBeVisible();
    await a.screenshot({path:test.info().outputPath("desktop-archived-share-action.png")});
    const header=a.locator(".web-header");
    await header.evaluate(el=>el.setAttribute("data-persistence-check","same-node"));
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    await a.route("**/api/v1/bootstrap?**",async route=>{
      if(new URL(route.request().url()).searchParams.get("token")===data.archive.challenge)await gate;
      await route.continue().catch(()=>{});
    });
    try {
      await share.click();
      await expect(a).toHaveURL(new RegExp("/responses/"+data.archive.challenge+"/share$"));
      await expect(a.locator(".route-loading-content")).toBeVisible();
      await expect(header).toHaveAttribute("data-persistence-check","same-node");
      await expect(header.getByRole("link",{name:"Responses"})).toBeVisible();
    } finally {release();}
    await expect(a.getByRole("textbox",{name:"Share link"})).toHaveValue(origin+"/c/"+data.archive.link);
    await expect(a.getByText("Archive challenge to share again",{exact:true})).toBeVisible();
    await expect(header).toHaveAttribute("data-persistence-check","same-node");
    await a.screenshot({path:test.info().outputPath("desktop-archive-reshare.png")});
    // A scoped page must remain owner-only even when the URL is copied.
    const guest=await outsider.newPage();
    await outsider.addCookies([{name:"samemove_session",value:data.accounts[2].token,url:origin,httpOnly:true}]);
    await guest.goto(a.url());
    await expect(guest.getByRole("heading",{name:"Position unavailable"})).toBeVisible();
    await expect(guest.getByText("Archive challenge to share again",{exact:true})).toHaveCount(0);
    await expect(guest.getByRole("textbox",{name:"Share link"})).toHaveCount(0);
  } finally {await context.close();await outsider.close();}
});

test("daily community puzzle: green board, real player distribution, persistent reveal", async ({browser}) => {
  const data = JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {accounts:{token:string}[]};
  const contexts = await Promise.all([browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),browser.newContext(),browser.newContext()]);
  try {
    for (const [i,account] of [data.accounts[8],data.accounts[9]].entries()) await contexts[i].addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    const [a,b,guest] = await Promise.all(contexts.map(c=>c.newPage()));
    // When the shelf is hidden for launch, bookmarked daily positions still
    // work. Obtain the fixture's daily ID from the public shelf contract.
    let path:string;
    if(discoverEnabled){
      await a.goto(origin + "/discover");
      const card=a.getByRole("region",{name:"Community puzzles"}).getByRole("link",{name:/Daily position/});
      await expect(card).toBeVisible();
      path=(await card.getAttribute("href"))!;
    }else{
      const shelf=await (await a.request.get(origin+"/api/v1/public/puzzles")).json();
      expect(shelf.items.length).toBeGreaterThan(0);
      path="/daily/"+shelf.items[0].id;
    }
    const preview = await (await guest.request.get(origin+"/api/v1/public/puzzles/"+path.split("/").at(-1))).json();
    expect(preview.solution).toBeUndefined();
    expect(preview.community).toBeUndefined();
    const og=await guest.request.get(origin+path+"/opengraph-image");
    expect(og.ok()).toBeTruthy();
    expect(og.headers()["content-type"]).toContain("image/png");
    const image=await og.body();
    expect(image.readUInt32BE(16)).toBe(1200);
    expect(image.readUInt32BE(20)).toBe(630);
    const moves = new Chess(preview.fen).moves({verbose:true}).filter(m=>!m.promotion);
    expect(moves.length).toBeGreaterThan(1);
    await a.goto(origin+path);
    await expect(a.locator(".position-invitation.bg-lime")).toBeVisible();
    await a.getByRole("button",{name:moves[0].from,exact:true}).click();
    await a.getByRole("button",{name:moves[0].to,exact:true}).click();
    await a.getByRole("button",{name:/Lock in /}).click();
    await expect(a.getByRole("region",{name:"Community moves"})).toContainText("1 player");
    const shareResult=a.getByRole("region",{name:"Share daily result"});
    await shareResult.getByRole("button",{name:"Preview & share →"}).click();
    await expect(shareResult.locator("pre")).toContainText("SameMove #");
    await expect(shareResult.locator("pre")).toContainText("1-day streak");
    await expect(shareResult.locator("pre")).not.toContainText(moves[0].san);
    await expect(shareResult.locator("pre")).not.toContainText(preview.fen);
    await shareResult.getByRole("button",{name:"Close preview"}).click();
    const puzzleAnalysis = a.getByRole("region",{name:"Challenge analysis"});
    await expect(puzzleAnalysis.locator("[data-square]")).toHaveCount(64);
    await expect(puzzleAnalysis.getByRole("button",{name:"Puzzle line",exact:true})).toHaveAttribute("aria-pressed","true");
    await expect(a.getByRole("region",{name:"Recommended continuations"})).toBeHidden();
    await a.getByText("Engine analysis · Stockfish",{exact:true}).click();
    await expect(a.getByRole("region",{name:"Recommended continuations"}).getByText(/^Depth /)).toBeVisible({timeout:25000});
    await puzzleAnalysis.getByRole("button",{name:"Your move",exact:true}).click();
    await expect(puzzleAnalysis.getByRole("list",{name:"Moves"})).toContainText(moves[0].san);
    await a.screenshot({path:test.info().outputPath("mobile-daily-reveal.png")});
    await b.goto(origin+path);
    await expect(b.getByRole("region",{name:"Community moves"})).toHaveCount(0);
    await b.getByRole("button",{name:moves[1].from,exact:true}).click();
    await b.getByRole("button",{name:moves[1].to,exact:true}).click();
    await b.getByRole("button",{name:/Lock in /}).click();
    await expect(b.getByRole("region",{name:"Community moves"})).toContainText("2 players");
    await a.reload();
    await expect(a.getByRole("region",{name:"Community moves"})).toContainText("2 players");
    await expect(a.getByRole("button",{name:/Lock in/})).toHaveCount(0);
    await a.goto(origin+"/profile");
    if(discoverEnabled){
      await expect(a.getByLabel("Daily streak",{exact:true})).toContainText("1 day streak");
      await expect(a.getByLabel("Daily streak",{exact:true})).toContainText("Today complete");
    }else{
      await expect(a.getByLabel("Daily streak",{exact:true})).toHaveCount(0);
      const shelf=await (await a.request.get(origin+"/api/v1/public/puzzles")).json();
      expect(shelf.habit).toMatchObject({streak:1,playedToday:true});
    }
    await guest.goto(origin+path);
    await expect(guest.locator(".position-invitation.bg-lime")).toBeVisible();
    await guest.getByRole("button",{name:moves[0].from,exact:true}).click();
    await guest.getByRole("button",{name:moves[0].to,exact:true}).click();
    await guest.getByRole("button",{name:/Sign in to lock in/}).click();
    await expect(guest).toHaveURL(/\/sign-in\?next=.*daily.*move/);
  } finally { for(const c of contexts) await c.close(); }
});

test("defense challenge: mobile continuation resumes, submits once, sender replays actual line and groups responses", async ({browser}) => {
  const data = JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {accounts:{id:string;handle:string;token:string}[]};
  const [owner, recipient, other] = [data.accounts[6], data.accounts[7], data.accounts[8]];
  const contexts = await Promise.all([browser.newContext({viewport:{width:1280,height:900}}),browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),browser.newContext()]);
  try {
    for (const [i,user] of [owner,recipient,other].entries()) await contexts[i].addCookies([{name:"samemove_session",value:user.token,url:origin,httpOnly:true}]);
    const [a,b,c] = await Promise.all(contexts.map(ctx=>ctx.newPage()));
    await a.goto(origin+"/create/pgn");
    await a.getByPlaceholder("1. e4 e5 2. Nf3 …").fill(pgn);
    await a.getByPlaceholder("Your chess username").fill("alice");
    await a.getByRole("button",{name:"Import PGN"}).click();
    await expect(a).toHaveURL(/\/create\/moment\//);
    await a.getByRole("button",{name:"Use this position"}).click();
    await a.getByPlaceholder("What would you play?").fill("Can you prove your idea?");
    await a.setViewportSize({width:390,height:844});
    const optional=a.getByRole("region",{name:"Advanced options"});
    const toggle=optional.getByRole("button",{name:/^Advanced options/});
    await a.getByRole("region",{name:"Response format"}).getByRole("button",{name:"Prove your idea"}).click();
    if(await toggle.getAttribute("aria-expanded")==="false") await toggle.click();
    await a.getByRole("button",{name:"+ Record line"}).click();
    await expect(a.getByRole("button",{name:"e2",exact:true})).toBeVisible();
    await expect(a.getByRole("button",{name:"Done",exact:true})).toHaveCount(1);
    await a.screenshot({path:test.info().outputPath("mobile-line-composer.png")});
    await expect(a.getByRole("button",{name:"Done editing",exact:true})).toHaveCount(0);
    await expect(a.getByRole("button",{name:"Continue",exact:false})).toBeEnabled();
    await a.getByRole("button",{name:"e2",exact:true}).click();
    await a.getByRole("button",{name:"e4",exact:true}).click();
    await expect(a.getByRole("button",{name:"Clear",exact:true})).toHaveCount(1);
    await a.getByRole("button",{name:"Done",exact:true}).click();
    await expect(a.getByRole("button",{name:"Edit line",exact:true})).toBeVisible();
    await expect(a.getByRole("button",{name:"Clear",exact:true})).toHaveCount(1);
    await toggle.click();
    await expect(toggle).toContainText("Intended line");
    await expect(a.getByRole("button",{name:"Edit line",exact:true})).toBeHidden();
    await toggle.click();
    await expect(a.getByRole("button",{name:"Edit line",exact:true})).toBeVisible();
    await toggle.click();
    await a.setViewportSize({width:1280,height:900});
    await a.getByRole("button",{name:"Continue"}).click();
    const link = await a.getByRole("textbox",{name:"Share link"}).inputValue();
    const share = link.split("/").at(-1)!;
    const cid = new URL(a.url()).searchParams.get("token")!;
    await b.goto(link);
    await expect(b.getByRole("heading",{name:"Can you prove your idea?"})).toBeVisible();
    const lineUrl = origin+"/api/v1/shares/"+share+"/line";
    await expect.poll(async()=> (await b.request.get(lineUrl)).status()).toBe(200);
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await expect(b.getByText("0/3 moves",{exact:true})).toBeVisible();
    await expect(b.getByRole("button",{name:"Change",exact:true})).toBeEnabled();
    await b.getByRole("button",{name:"Change",exact:true}).click();
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await b.getByRole("button",{name:"Play d4",exact:true}).click();
    await expect(b.getByText("1/3 moves",{exact:true})).toBeVisible();
    await b.reload();
    await expect(b.getByText("1/3 moves",{exact:true})).toBeVisible();
    for(let step=2;step<=3;step++) {
      const state=await (await b.request.get(lineUrl)).json();
      // Pick a legal follow-up without relying on a particular Stockfish version.
      const move=new Chess(state.fen).moves({verbose:true}).find(m=>!m.promotion)!;
      await b.getByRole("button",{name:move.from,exact:true}).click();
      await b.getByRole("button",{name:move.to,exact:true}).click();
      await b.getByRole("button",{name:"Play "+move.san,exact:true}).click();
      await expect(b.getByText(step+"/3 moves",{exact:true})).toBeVisible();
    }
    const committed = await (await b.request.get(lineUrl)).json();
    await b.getByRole("button",{name:"+ Add your reasoning (optional)"}).click();
    await b.getByPlaceholder("What was your idea?").fill("I wanted central control.");
    await b.screenshot({path:test.info().outputPath("mobile-defense-completed.png")});
    await b.getByRole("button",{name:"Submit my line"}).click();
    await expect(b).toHaveURL(/\/reveal\//);
    const result = b.getByRole("region",{name:"Challenge analysis"});
    await expect(result.locator("[data-square]")).toHaveCount(64);
    expect(await result.locator(".analysis-presets").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    expect(await result.locator(".analysis-presets .chip").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1))).toBeTruthy();
    await expect(b.getByRole("region",{name:"Recommended continuations"})).toBeHidden();
    await b.getByText("Engine analysis · Stockfish",{exact:true}).click();
    const recs = b.getByRole("region",{name:"Recommended continuations"});
    await expect(recs.getByText(/^Depth /)).toBeVisible({timeout:25000});
    const stable = await recs.locator(".review-continuation").allTextContents();
    const calculation=b.getByRole("region",{name:"Your calculation"});
    await expect(calculation).toBeVisible();
    expect(await calculation.locator(".review-ply small").evaluateAll(labels=>labels.every(label=>label.getBoundingClientRect().height <= 16))).toBeTruthy();
    await b.screenshot({path:test.info().outputPath("mobile-line-review.png"),fullPage:true});
    await result.getByRole("button",{name:"Your line",exact:true}).click();
    expect(await result.getByRole("list",{name:"Moves"}).getByRole("button").allTextContents()).toEqual(committed.moves.map((m:{san:string})=>m.san));
    expect(await recs.locator(".review-continuation").allTextContents()).toEqual(stable);
    const turn=b.getByRole("button",{name:/Review turning point/});
    if(await turn.count()) {
      await turn.click();
      await expect(b.getByRole("region",{name:"At the turning point"}).getByText(/^Depth /)).toBeVisible({timeout:30000});
      await b.getByRole("region",{name:"At the turning point"}).getByRole("button",{name:/Review .* continuation/}).first().click();
      await expect(result.getByRole("button",{name:"Engine follow-up"})).toHaveAttribute("aria-pressed","true");
    }
    await b.getByRole("button",{name:"Explore position freely"}).click();
    await result.getByRole("button",{name:/^Best move /}).click();
    await expect(result.getByRole("button",{name:/Explore .* engine line/}).first()).toBeVisible({timeout:25000});
    await result.getByRole("button",{name:/Explore .* engine line/}).first().click();
    await expect(result.getByText("Exploring a new line")).toBeVisible();
    await b.getByRole("button",{name:"Back to guided review"}).click();
    await result.getByRole("button",{name:"Your line",exact:true}).click();
    expect(await result.getByRole("list",{name:"Moves"}).getByRole("button").allTextContents()).toEqual(committed.moves.map((m:{san:string})=>m.san));
    await expect(b.getByText("“I wanted central control.”")).toBeVisible();
    await expect(b.getByRole("button",{name:"Play against best defense"})).toBeVisible();
    await c.goto(link);
    await expect(c.getByRole("heading",{name:"Can you prove your idea?"})).toBeVisible();
    await expect.poll(async()=> (await c.request.get(lineUrl)).status()).toBe(200);
    // An ambiguous/busy request must retry the same selection, not permit a takeback.
    let blocked = false;
    await c.route("**/api/v1/shares/*/line", async route => {
      if (route.request().method() === "POST" && !blocked) {
        blocked = true;
        await route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({detail:{code:"ENGINE_BUSY",message:"Try again"}})});
      } else await route.continue();
    });
    await c.getByRole("button",{name:"e2",exact:true}).click();
    await c.getByRole("button",{name:"e4",exact:true}).click();
    await c.getByRole("button",{name:"Play e4",exact:true}).click();
    await expect(c.getByRole("button",{name:"Retry submission"})).toBeVisible();
    await expect(c.getByRole("button",{name:"Change",exact:true})).toBeDisabled();
    await c.getByRole("button",{name:"Retry submission"}).click();
    await expect(c.getByText("1/3 moves",{exact:true})).toBeVisible();
    await c.getByRole("button",{name:"Submit first move only"}).click();
    await expect(c).toHaveURL(/\/reveal\//);
    await expect(c.getByRole("heading",{name:"First move only"})).toBeVisible();
    await a.goto(origin+"/responses/"+cid);
    const track = a.getByRole("region",{name:"Challenge analysis"});
    await expect(track.locator("[data-square]")).toHaveCount(64);
    await expect(a.locator(".move-comparison")).toHaveCount(0);
    await expect(a.getByRole("button",{name:"Lines",exact:true})).toBeVisible();
    await a.getByRole("button",{name:"Moves",exact:true}).click();
    await expect(a.getByText("d4",{exact:true}).first()).toBeVisible();
    await a.getByRole("button",{name:"Lines",exact:true}).click();
    await expect(a.getByText("e4 · Move only",{exact:true})).toBeVisible();
    await a.screenshot({path:test.info().outputPath("desktop-track-lines.png")});
    await a.setViewportSize({width:390,height:844});
    await a.getByRole("button",{name:"People",exact:true}).click();
    const row=a.locator(".result-person-row").first();
    await expect(row.locator(".result-person-handle")).toContainText("@");
    expect(await row.locator(".result-person-handle").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await a.screenshot({path:test.info().outputPath("mobile-track-people.png"),fullPage:true});
  } finally { for (const ctx of contexts) await ctx.close(); }
});

test("named external circles, independent public publishing and scoped outcome", async ({browser})=>{
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!,"utf8")) as {accounts:{id:string;handle:string;token:string}[]};
  const accounts=[data.accounts[2],data.accounts[6],data.accounts[7]];
  const contexts=await Promise.all(accounts.map(()=>browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})));
  try{
    for(const [i,account] of accounts.entries())await contexts[i].addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    const api=async(path:string,method="GET",body?:unknown,key?:string)=>{
      const request=contexts[0].request;
      const session=await(await request.get(origin+"/api/v1/session")).json();
      const headers:Record<string,string>={origin,"x-csrf-token":session.csrfToken??""};
      if(key)headers["Idempotency-Key"]=key;
      const r=await request.fetch(origin+"/api/v1"+path,{method,headers,...(body===undefined?{}:{data:body})});
      expect(r.ok(),path+" "+await r.text()).toBeTruthy();
      return r.json();
    };
    const {games}=await api("/games/import","POST",{mode:"pgn",provider:"chesscom",username:"alice",pgn});
    const {id}=await api("/challenges","POST",{gameId:games[0].id,plyIndex:0,question:"External circle challenge"},"named-circle-"+accounts[0].id);
    const [a,b,c]=await Promise.all(contexts.map(ctx=>ctx.newPage()));
    await a.goto(origin+"/create/share?token="+id);
    await expect(a.getByRole("textbox",{name:"Share link",exact:true})).toHaveValue(/\/c\/[a-f0-9-]+/);
    const defaultLink=await a.getByRole("textbox",{name:"Share link",exact:true}).inputValue();
    await a.locator("summary").filter({hasText:/^Advanced options/}).click();
    await a.getByRole("textbox",{name:"Link label"}).fill("Weekend chess");
    await a.getByRole("button",{name:"Create named link"}).click();
    await expect(a.getByRole("combobox",{name:"Sharing link"})).toBeVisible();
    await expect(a.getByRole("textbox",{name:"Share link",exact:true})).not.toHaveValue(defaultLink);
    const named=await a.getByRole("textbox",{name:"Share link",exact:true}).inputValue();
    if(!(await a.locator("details").filter({has:a.locator("summary",{hasText:/^Advanced options/})}).evaluate(d=>(d as HTMLDetailsElement).open)))
      await a.locator("summary").filter({hasText:/^Advanced options/}).click();
    await a.getByRole("button",{name:"Publish publicly"}).click();
    await a.getByRole("button",{name:"Confirm public publish"}).click();
    await a.getByText("Public share link",{exact:true}).click();
    await expect(a.getByRole("textbox",{name:"Public share link",exact:true})).toHaveValue(/\/c\/[a-f0-9-]+/);
    const pub=await a.getByRole("textbox",{name:"Public share link",exact:true}).inputValue();
    expect(new Set([defaultLink,named,pub]).size).toBe(3);
    await b.goto(named);
    await b.getByRole("button",{name:"d2",exact:true}).click();
    await b.getByRole("button",{name:"d4",exact:true}).click();
    await b.getByRole("button",{name:"Lock in d4"}).click();
    await expect(b).toHaveURL(/\/reveal\//);
    await c.goto(named);
    await expect(c.getByRole("region",{name:"Other players’ responses"})).toHaveCount(0);
    await c.getByRole("button",{name:"e2",exact:true}).click();
    await c.getByRole("button",{name:"e4",exact:true}).click();
    await c.getByRole("button",{name:"Lock in e4"}).click();
    await expect(c.getByRole("region",{name:"Other players’ responses"})).toContainText("d4");
    await b.goto(pub);
    await expect(b).toHaveURL(/\/reveal\//);
    await a.goto(origin+"/responses/"+id);
    await a.getByText("Share the outcome",{exact:true}).click();
    await expect(a.getByLabel("Spoiler-free outcome").locator(".outcome-metrics > div").filter({hasText:"Attempts"})).toContainText("2");
    await a.getByText("Manage position",{exact:true}).click();
    const dest=a.locator(".result-destination").filter({hasText:"Weekend chess"});
    await dest.getByText("Link options",{exact:true}).click();
    await dest.getByRole("button",{name:"Disable this link"}).click();
    await dest.getByRole("button",{name:"Confirm disable"}).click();
    await expect(dest).toContainText("Closed");
    await a.goto(origin+"/u/"+accounts[0].handle);
    await expect(a.getByText("0 played",{exact:true})).toBeVisible();
    // The public link remains available after the named link closes.
    const publicPreview=await c.request.get(origin+"/api/v1/bootstrap?token="+pub.split("/").at(-1));
    expect(publicPreview.ok()).toBeTruthy();
  }finally{for(const context of contexts)await context.close().catch(()=>{});}
});

test("phase 1: responsive import tabs, active own-profile navigation and desktop home", async ({browser}) => {
  const data = JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!, "utf8")) as {accounts:{token:string;handle:string}[]};
  const account = data.accounts[10];
  const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try {
    await ctx.addCookies([{name:"samemove_session",value:account.token,url:origin,httpOnly:true}]);
    const p = await ctx.newPage();
    for (const width of [320,390,430]) {
      await p.setViewportSize({width,height:844});
      await p.goto(origin+"/create/import?source=pgn");
      const tabs=p.getByRole("tablist",{name:"Import from"});
      await expect(tabs.getByRole("tab",{name:"PGN"})).toBeVisible();
      expect(await tabs.evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBeTruthy();
      expect(await tabs.getByRole("tab").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1))).toBeTruthy();
      expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
    }
    await p.goto(origin+"/u/"+account.handle);
    await expect(p.getByRole("heading",{name:"@"+account.handle})).toBeVisible();
    await expect(p.getByRole("navigation",{name:"Main"}).getByRole("link",{name:"Profile"})).toHaveAttribute("aria-current","page");
    await p.screenshot({path:test.info().outputPath("mobile-own-profile.png")});
    await p.setViewportSize({width:1440,height:900});
    await p.goto(origin+"/home");
    await expect(p.getByRole("region",{name:"Community puzzles"})).toHaveCount(0);
    expect(await p.locator(".personal-home-grid").evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(2);
    await p.screenshot({path:test.info().outputPath("desktop-home.png")});
    await p.goto(origin+"/u/"+account.handle);
    await expect(p.getByRole("heading",{name:"@"+account.handle})).toBeVisible();
    await expect(p.getByRole("navigation",{name:"Main"}).getByRole("link",{name:"Profile"})).toHaveAttribute("aria-current","page");
    await p.screenshot({path:test.info().outputPath("desktop-own-profile.png")});
  } finally { await ctx.close(); }
});

test("phase 3: playable landing, automatic unlisted link and nickname-only reveal", async ({browser})=>{
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!,"utf8")) as {accounts:{id:string;handle:string;token:string}[]};
  const owner=data.accounts[11] ?? data.accounts[10];
  const ctx=await browser.newContext({viewport:{width:1280,height:900}});
  const guest=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    await ctx.addCookies([{name:"samemove_session",value:owner.token,url:origin,httpOnly:true}]);
    const a=await ctx.newPage(), p=await guest.newPage();
    await p.goto(origin+"/");
    const sample=p.getByRole("group",{name:"Try a sample position"});
    await p.getByRole("button",{name:"Try a position",exact:true}).click();
    await sample.getByRole("button",{name:"c3",exact:true}).click();
    await sample.getByRole("button",{name:"g3",exact:true}).click();
    await sample.getByRole("button",{name:/Lock in Qg3/}).click();
    await expect(sample.getByRole("heading",{name:"Same move!"})).toBeVisible();
    expect(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    await a.goto(origin+"/games");
    const session=await (await a.request.get(origin+"/api/v1/session")).json();
    const req={headers:{"x-csrf-token":session.csrfToken,origin}};
    const imported=await a.request.post(origin+"/api/v1/games/import",{...req,data:{mode:"pgn",provider:"pgn",username:"alice",pgn:'[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'}});
    expect(imported.ok()).toBeTruthy();
    const gameId=(await imported.json()).games[0].id;
    const published=await a.request.post(origin+"/api/v1/challenges",{headers:{...req.headers,"idempotency-key":"phase3-"+owner.id},data:{gameId,plyIndex:0,question:"Guest test",note:"Private until play"}});
    expect(published.ok()).toBeTruthy();
    const cid=(await published.json()).id;
    await a.goto(origin+"/create/share?token="+cid);
    const field=a.getByRole("textbox",{name:"Share link",exact:true});
    await expect(field).toHaveValue(/\/c\/[a-f0-9-]+/);
    const link=await field.inputValue();
    await a.reload();
    await expect(field).toHaveValue(link);
    await p.goto(link);
    await p.getByRole("button",{name:"e2",exact:true}).click();
    await p.getByRole("button",{name:"e4",exact:true}).click();
    await p.getByRole("button",{name:"Play as guest",exact:true}).click();
    await p.getByPlaceholder("e.g. knight42").fill("rookfriend");
    await p.getByRole("button",{name:"Lock in as guest"}).click();
    await expect(p).toHaveURL(/\/reveal\//);
    await expect(p.getByRole("heading",{name:"Same move!"})).toBeVisible();
    await expect(p.getByRole("region",{name:"Save your guest account"})).toBeVisible();
    await p.reload();
    await expect(p.getByRole("heading",{name:"Same move!"})).toBeVisible();
    const guestSession=await (await p.request.get(origin+"/api/v1/session")).json();
    expect(guestSession.guest).toBe(true);
    await p.getByRole("link",{name:"Find my highlights"}).click();
    await expect(p.getByRole("button",{name:"Continue with Google"})).toBeVisible();
    await a.goto(origin+"/responses/"+cid);
    await expect(a.getByText(/@rookfriend_.*guest/).first()).toBeVisible();
    await a.getByText("Manage position",{exact:true}).click();
    await a.getByRole("button",{name:"Disable all links"}).click();
    await a.getByRole("button",{name:"Confirm",exact:true}).click();
    await a.goto(origin+"/create/share?token="+cid);
    await expect(a.getByRole("button",{name:"Create unlisted link"})).toBeVisible();
    await expect(field).toHaveCount(0);
  }finally{await ctx.close();await guest.close();}
});

test("selected position survives slow and failed save, reload and send", async ({browser})=>{
  const data=JSON.parse(readFileSync(process.env.SM_TEST_SESSIONS!,"utf8")) as {accounts:{token:string}[]};
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    await ctx.addCookies([{name:"samemove_session",value:data.accounts[10].token,url:origin,httpOnly:true}]);
    const p=await ctx.newPage();
    await p.goto(origin+"/create/pgn");
    await p.getByPlaceholder("1. e4 e5 2. Nf3 …").fill(pgn);
    await p.getByPlaceholder("Your chess username").fill("alice");
    await p.getByRole("button",{name:"Import PGN"}).click();
    await expect(p).toHaveURL(/\/create\/moment\//);
    const picker=p.url();
    await p.getByRole("button",{name:"Select 2. Nf3",exact:true}).click();
    await p.route("**/api/v1/draft",async route=>{
      if(route.request().method()!=="PUT")return route.continue();
      await route.fulfill({status:503,json:{detail:{code:"BUSY"}}});
    },{times:1});
    await p.getByRole("button",{name:"Use this position"}).click();
    await expect(p.locator(".feedback[role=alert]")).toBeVisible();
    await expect(p).toHaveURL(picker);
    await expect(p.getByRole("button",{name:"Select 2. Nf3",exact:true})).toHaveAttribute("aria-pressed","true");

    let release!:()=>void;
    const gate=new Promise<void>(r=>{release=r;});
    await p.route("**/api/v1/draft",async route=>{
      if(route.request().method()!=="PUT")return route.continue();
      await gate;await route.continue();
    },{times:1});
    await p.getByRole("button",{name:"Use this position"}).click();
    try{
      await expect(p.getByRole("button",{name:"Saving position…"})).toBeDisabled();
      await expect(p).toHaveURL(picker);
      await p.waitForTimeout(800);
    }finally{release();}
    await expect(p).toHaveURL(/\/create\/question$/);
    await expect(p.getByText("2. Nf3",{exact:true})).toBeVisible();
    await p.reload();
    await expect(p.getByRole("button",{name:"Edit position"})).toBeVisible();
    await expect(p.getByText("2. Nf3",{exact:true})).toBeVisible();
    await p.getByPlaceholder("What would you play?").fill("Mobile saved move");
    await p.getByRole("button",{name:/Continue to sharing/}).click();
    await expect(p.getByRole("textbox",{name:"Share link"})).toHaveValue(/\/c\/[a-f0-9-]+/);
    await expect(p.getByText("Pick a position first")).toHaveCount(0);
  }finally{await ctx.close();}
});
