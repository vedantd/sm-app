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
  });
  await page.route("**/api/v1/**", route=>route.fulfill({json:{...emptyView,user:null,workspace:{games:[],draft:null,revision:0}}}));
  await page.goto("/");
  return page.getByRole("group",{name:"Try a sample position"});
}

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
  test(`landing: automatic Gold Coins replay and playable demo at ${viewport.width}px`, async ({page})=>{
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion:"no-preference"});
    const board=await openLanding(page);
    await expect(page.getByRole("link",{name:"Sign in",exact:true})).toHaveCount(1);
    await expect(board.locator("button[data-square]").first()).toHaveAttribute("data-square","h1");

    // No click is necessary: only the historic queen glides and the payoff appears.
    await expect(board).toHaveAttribute("data-demo-phase","shown");
    await expect(board.getByRole("button",{name:"g3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Empty");
    await expect(board.locator(".hero-board-wrap")).toHaveAttribute("data-payoff","true");
    await expect(board.getByText("Queen sacrifice. Three ways to take it. All lose.")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-hero-slides",JSON.stringify([{square:"g3",duration:440}]));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    await page.screenshot({path:test.info().outputPath(`gold-coins-${viewport.width}.png`)});

    await board.getByRole("button",{name:"Replay move"}).click();
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board).toHaveAttribute("data-demo-phase","shown");
    await expect(page.locator("html")).toHaveAttribute("data-hero-slides",JSON.stringify([{square:"g3",duration:440},{square:"g3",duration:440}]));

    // Enter try mode while another replay is queued. It must never steal a move.
    await board.getByRole("button",{name:"Replay move"}).click();
    await board.getByRole("button",{name:"Try it yourself"}).click();
    await expect(board).toHaveAttribute("data-demo-phase","try");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board.getByRole("button",{name:"c5",exact:true})).toHaveAccessibleDescription("White rook");
    await page.waitForTimeout(1300);
    await expect(board).toHaveAttribute("data-demo-phase","try");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");

    await board.getByRole("button",{name:"c3",exact:true}).click();
    await board.getByRole("button",{name:"g3",exact:true}).click();
    await board.getByRole("button",{name:"Lock in Qg3"}).click();
    await expect(board.getByRole("heading",{name:"Same move!"})).toBeVisible();
    await expect(board.getByText(/Frank Marshall played 23…Qg3/)).toBeVisible();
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
  // The secondary hero action also resets to an interactive, unspoiled position.
  await page.getByRole("button",{name:"Try a position",exact:true}).click();
  await expect(board).toHaveAttribute("data-demo-phase","try");
  await expect(board.getByRole("button",{name:"c3",exact:true})).toBeEnabled();
  await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
});
