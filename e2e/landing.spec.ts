import { expect, test } from "@playwright/test";
import { emptyView } from "../src/lib/social-types";

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
  test(`landing: Gold Coins Game and one sign-in at ${viewport.width}px`, async ({page})=>{
    await page.setViewportSize(viewport);
    await page.route("**/api/v1/**", route=>route.fulfill({json:{...emptyView, user:null, workspace:{games:[],draft:null,revision:0}}}));
    await page.goto("/");
    // Role queries exclude the hidden mobile or desktop header.
    await expect(page.getByRole("link",{name:"Sign in",exact:true})).toHaveCount(1);
    const board=page.getByRole("group",{name:"Try a sample position"});
    await expect(board.getByText("Black to move")).toBeVisible();
    await expect(board.locator("button[data-square]").first()).toHaveAttribute("data-square","h1");
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await expect(board.getByRole("button",{name:"c5",exact:true})).toHaveAccessibleDescription("White rook");
    await board.getByRole("button",{name:"c3",exact:true}).click();
    await board.getByRole("button",{name:"g3",exact:true}).click();
    await board.getByRole("button",{name:"Lock in Qg3"}).click();
    await expect(board.getByRole("heading",{name:"Same move!"})).toBeVisible();
    await expect(board.getByText(/Frank Marshall played 23…Qg3/)).toBeVisible();
    await board.getByRole("button",{name:"Try again"}).click();
    await expect(board.getByRole("button",{name:"c3",exact:true})).toHaveAccessibleDescription("Black queen");
    await board.getByRole("button",{name:"c3",exact:true}).click();
    await board.getByRole("button",{name:"c2",exact:true}).click();
    await board.getByRole("button",{name:"Lock in Qxc2"}).click();
    await expect(board.getByRole("heading",{name:"Different moves!"})).toBeVisible();
  });
}
