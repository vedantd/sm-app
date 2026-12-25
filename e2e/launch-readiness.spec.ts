import { expect, test } from "@playwright/test";
import { emptyView } from "../src/lib/social-types";

test("landing and legal pages are readable without waiting for the API", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/v1/bootstrap**",async route=>{
    await hold;
    await route.fulfill({status:503,json:{detail:{code:"TEMPORARILY_UNAVAILABLE"}}}).catch(()=>{});
  });
  try {
    await page.goto("/",{waitUntil:"domcontentloaded"});
    await expect(page.getByRole("heading",{name:"Find your best moves.",level:1})).toBeVisible();
    await expect(page.getByRole("link",{name:"Find my highlights",exact:true})).toBeVisible();
    await page.getByRole("link",{name:"Privacy",exact:true}).click();
    await expect(page.getByRole("heading",{name:"Privacy.",exact:true})).toBeVisible();
    await page.goto("/terms",{waitUntil:"domcontentloaded"});
    await expect(page.getByRole("heading",{name:"Terms.",exact:true})).toBeVisible();
  } finally {release();}
});

test("settled anonymous landing does not poll bootstrap; private tabs reuse the existing scope", async ({page})=>{
  await page.setViewportSize({width:1280,height:900});
  let authed=false, requests=0;
  await page.clock.install();
  await page.route("**/api/v1/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/bootstrap")){
      requests++;
      return route.fulfill({json:{...emptyView,google:true,version:"test",
        ...(authed?{user:{id:"launch_fixture",handle:"launch_fixture"},workspace:{games:[],draft:null,revision:0}}:{})}});
    }
    return route.fulfill({json:{items:[],total:0}});
  });
  const initial=page.waitForResponse(r=>r.url().includes("/api/v1/bootstrap"));
  await page.goto("/");
  await initial;
  await expect(page.getByRole("heading",{name:"Find your best moves.",level:1})).toBeVisible();
  // Give the initial fetch and React session update time to settle before
  // advancing the polling clock. Focus events may also trigger a refresh.
  await page.clock.runFor(1000);
  const settled=requests;
  expect(settled).toBeGreaterThan(0);
  await page.clock.fastForward(60_000);
  await page.clock.runFor(500);
  expect(requests).toBe(settled);
  authed=true;
  await page.goto("/home");
  await expect(page.getByRole("region",{name:"Find your highlights"})).toBeVisible();
  const before=requests;
  await page.getByRole("navigation",{name:"Main"}).getByRole("link",{name:"Responses",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Responses.",exact:true})).toBeVisible();
  expect(requests).toBe(before);
});
