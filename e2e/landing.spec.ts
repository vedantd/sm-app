import { expect, test, type Page } from "@playwright/test";
import { emptyView } from "../src/lib/social-types";

async function openLanding(page: Page) {
  await page.addInitScript(()=>{
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(frames,options) {
      if(this.hasAttribute("data-board-piece") && this.closest("#try-position")) {
        const slides=JSON.parse(document.documentElement.dataset.heroSlides||"[]");
        const duration=typeof options==="number"?options:options?.duration;
        slides.push({square:this.parentElement?.getAttribute("data-square"),duration});
        document.documentElement.dataset.heroSlides=JSON.stringify(slides);
      }
      return animate.call(this,frames,options);
    };
    // Record the short automatic lock-in phases even on a busy CI runner.
    const observer=new MutationObserver(()=>{
      const phase=document.querySelector("#try-position")?.getAttribute("data-demo-phase");
      if(!phase)return;
      const phases=JSON.parse(document.documentElement.dataset.heroPhases||"[]") as string[];
      if(phases.at(-1)!==phase) {
        document.documentElement.dataset.heroPhases=JSON.stringify([...phases,phase]);
      }
    });
    observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:["data-demo-phase"]});
  });
  await page.route("**/api/v1/**", route=>route.fulfill({json:{...emptyView,user:null,workspace:{games:[],draft:null,revision:0}}}));
  await page.goto("/");
  return page.getByRole("group",{name:"Try a sample position"});
}

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
  test(`landing: floating board, automatic queen move and lock-in at ${viewport.width}px`, async ({page})=>{
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion:"no-preference"});
    const board=await openLanding(page);
    await expect(page.getByRole("link",{name:"Sign in",exact:true})).toHaveCount(1);
    await expect(page.getByRole("heading",{name:"Find your best moves.",level:1})).toBeVisible();
    await expect(page.getByRole("link",{name:"Find my highlights",exact:true})).toBeInViewport({ratio:1});
    await expect(board.locator("button[data-square]").first()).toHaveAttribute("data-square","h1");
    await expect(board.locator(".hero-rook")).toBeVisible();
    await expect(board).not.toHaveClass(/hero-game-card/);
    await expect(board.locator(".hero-game-card,.hero-game-head")).toHaveCount(0);
    await expect(board.getByRole("heading",{name:"The Gold Coins Game"})).toHaveCount(0);

    // The Easter egg performs the same pick, lock-in and reveal as an actual attempt.
    await expect(board).toHaveAttribute("data-demo-phase","shown");
    await expect(board.getByRole("button",{name:"g3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Empty");
    await expect(board.locator(".hero-board-wrap")).toHaveAttribute("data-payoff","true");
    await expect(board.getByRole("heading",{name:"Queen sacrifice!"})).toBeVisible();
    await expect(board.locator(".hero-tag")).toHaveText("Qg3!!");
    await expect(board.getByRole("link",{name:"Find your own highlights — sign in"})).toHaveAttribute("href","/sign-in?next=/home");
    await expect(page.locator("html")).toHaveAttribute("data-hero-slides",JSON.stringify([{square:"g3",duration:440}]));
    await expect(page.locator("html")).toHaveAttribute("data-hero-phases",JSON.stringify(["preview","moving","selected","locking","shown"]));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    await page.screenshot({path:test.info().outputPath(`gold-coins-easter-egg-${viewport.width}.png`)});

    await board.getByRole("button",{name:"Replay move"}).click();
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board).toHaveAttribute("data-demo-phase","shown");
    await expect(page.locator("html")).toHaveAttribute("data-hero-slides",JSON.stringify([{square:"g3",duration:440},{square:"g3",duration:440}]));

    // A visitor's explicit choice always wins over the automatic replay.
    await board.getByRole("button",{name:"Replay move"}).click();
    await page.getByRole("button",{name:"Try a position",exact:true}).click();
    await expect(board).toHaveAttribute("data-demo-phase","try");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board.getByRole("button",{name:"c5",exact:true})).toHaveAccessibleDescription("White rook");
    await page.waitForTimeout(2600);
    await expect(board).toHaveAttribute("data-demo-phase","try");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");

    await board.getByRole("button",{name:"c3",exact:true}).click();
    await board.getByRole("button",{name:"g3",exact:true}).click();
    await board.getByRole("button",{name:"Lock in Qg3"}).click();
    await expect(board.getByRole("heading",{name:"Same move!"})).toBeVisible();
    await expect(board.locator(".hero-board-wrap")).toHaveAttribute("data-payoff","true");
    await board.getByRole("button",{name:"Try again"}).click();
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await board.getByRole("button",{name:"c3",exact:true}).click();
    await board.getByRole("button",{name:"c2",exact:true}).click();
    await board.getByRole("button",{name:"Lock in Qxc2"}).click();
    await expect(board.getByRole("heading",{name:"Different moves!"})).toBeVisible();
    await expect(board.locator(".hero-board-wrap")).toHaveAttribute("data-payoff","false");
  });
}

test("landing: reduced motion shows the historic move without a glide",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:"reduce"});
  const board=await openLanding(page);
  await expect(board).toHaveAttribute("data-demo-phase","shown");
  await expect(board.getByRole("button",{name:"g3",exact:true})).toHaveAccessibleDescription("Black queen");
  expect(await page.locator("html").getAttribute("data-hero-slides")).toBeNull();
  await board.getByRole("link",{name:"Find your own highlights — sign in"}).click();
  await expect(page).toHaveURL(/\/sign-in\?next=\/home$/);
  await expect(page.getByRole("heading",{name:"Find your highlights."})).toBeVisible();
  await page.goto("/");
  await page.getByRole("button",{name:"Try a position",exact:true}).click();
  await expect(board).toHaveAttribute("data-demo-phase","try");
  await expect(board.getByRole("button",{name:"c3",exact:true})).toBeEnabled();
  await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
});
