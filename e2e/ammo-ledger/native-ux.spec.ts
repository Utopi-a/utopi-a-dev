import { writeFile } from "node:fs/promises";
import type { Locator, Page, Request } from "@playwright/test";
import { consumePath, expect, test } from "./fixtures";

const homePath = "/lab/ammo-ledger";

/** 画面を開くための要求。画面内のリンクの先読みは含めない。 */
function isPageNavigationRequest(request: Request): boolean {
  const headers = request.headers();
  return (
    request.isNavigationRequest() ||
    (headers.rsc !== undefined && headers["next-router-prefetch"] === undefined)
  );
}

function isConsumeSave(request: Request): boolean {
  return (
    request.method() === "POST" &&
    Boolean(request.headers()["next-action"]) &&
    Boolean(request.postData()?.includes('"inputKind":"consume"'))
  );
}

/** 端末内で切り替える画面の先読みが済むまで、ホームで待つ。 */
async function openHomeAndPreload({ page }: { page: Page }) {
  await page.goto(homePath);
  await expect(page.getByRole("region", { name: "いまの状況" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function expectNoHorizontalOverflow({ page }: { page: Page }) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

function visibleRow({ page, id }: { page: Page; id: string }): Locator {
  return page.locator(`[data-ledger-entry-id="${id}"]:visible`);
}

test("ホームと記録の入力画面は、通信が切れていても切り替えられる", async ({
  page,
  ledger: _ledger,
}, testInfo) => {
  await openHomeAndPreload({ page });
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (isPageNavigationRequest(request)) navigations.push(request.url());
  });

  // 見出しが描画されるまでを、テストランナーの待機を含めずにページ内で測る。
  const milliseconds = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const tile = [...document.querySelectorAll<HTMLElement>("main a")].find((link) =>
          link.textContent?.startsWith("消費した"),
        );
        const start = performance.now();
        const observer = new MutationObserver(() => {
          if (document.querySelector("main h1")?.textContent === "消費した") {
            observer.disconnect();
            resolve(Math.round(performance.now() - start));
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        tile?.click();
      }),
  );
  const measurementPath = testInfo.outputPath("home-to-consume.json");
  await writeFile(measurementPath, JSON.stringify({ milliseconds }));
  await testInfo.attach("home-to-consume-ms", {
    path: measurementPath,
    contentType: "application/json",
  });
  await expect(page).toHaveURL(new RegExp(`${consumePath}$`));
  await expect(page).toHaveTitle("消費の記録 | 実包管理帳簿");

  await page.context().setOffline(true);
  await page.getByRole("link", { name: "← ホーム", exact: true }).click();
  await expect(page.getByRole("heading", { name: "実包管理帳簿", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("実包管理帳簿");
  await page.getByRole("link", { name: /^譲り受けた/ }).click();
  await expect(page.getByRole("heading", { name: "入庫・出庫の記録", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("入庫・出庫の記録 | 実包管理帳簿");
  await page.getByRole("tab", { name: "廃棄", exact: true }).click();
  await expect(page).toHaveURL(/\/inflow\/new\?tab=dispose$/);
  await page.getByRole("link", { name: "まとめて追加", exact: true }).click();
  await expect(page.getByRole("heading", { name: "まとめて追加", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("まとめて追加 | 実包管理帳簿");

  await page.goBack();
  await expect(page).toHaveURL(/\/inflow\/new\?tab=dispose$/);
  await expect(page.getByRole("tab", { name: "廃棄", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.goBack();
  await expect(page.getByRole("heading", { name: "実包管理帳簿", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "入庫・出庫の記録", exact: true })).toBeVisible();
  expect(navigations).toEqual([]);
  await page.context().setOffline(false);
});

test("射撃場をひらがなで検索して選び、増減ボタンだけで数量を入れて保存する", async ({
  page,
  ledger,
}, testInfo) => {
  await openHomeAndPreload({ page });
  await page.getByRole("link", { name: /^消費した/ }).click();
  await page.getByLabel("銃", { exact: true }).selectOption(ledger.gunId);
  await page.getByLabel("弾", { exact: true }).selectOption(ledger.ammoTypeId);

  await page.getByRole("button", { name: "場所", exact: true }).click();
  const sheet = page.getByRole("dialog");
  const search = sheet.getByRole("searchbox", { name: "名前・都道府県・市区町村で検索" });
  await expect(search).toBeVisible();
  await expect(search).not.toBeFocused();

  // 全国一覧の画面外は描画を省くが、離れた都道府県へも移動できる。
  await sheet.getByRole("button", { name: /全国一覧から選ぶ/ }).click();
  await expect(sheet.locator("[data-prefecture]").first()).toHaveCSS("content-visibility", "auto");
  await sheet.getByRole("complementary").getByRole("button", { name: /^広島/ }).click();
  const hiroshima = sheet.locator('[data-prefecture="広島県"]');
  await expect
    .poll(() =>
      hiroshima.evaluate((section) => {
        const list = section.closest(".catalog-scroll-list") as HTMLElement;
        return Math.abs(section.getBoundingClientRect().top - list.getBoundingClientRect().top);
      }),
    )
    .toBeLessThanOrEqual(2);

  await search.fill("栗山くれー　夕張");
  await expect(sheet.getByRole("status")).toHaveText("1件");
  await page.screenshot({ path: testInfo.outputPath("picker-search.png") });
  // お気に入りの登録はサーバー側の再検証を伴うが、入力中のフォームを失わない。
  const favorite = sheet.getByRole("button", { name: "栗山クレーをお気に入り" });
  await favorite.click();
  await expect
    .poll(async () => {
      const favorites = await ledger.sql`
        select 1 from ammo_catalog_favorite where user_id = ${ledger.userId}
      `;
      return favorites.length;
    })
    .toBe(1);
  await expect(search).toHaveValue("栗山くれー　夕張");
  await sheet.getByRole("button", { name: /^栗山クレー\s*北海道/ }).click();
  await expect(page.getByRole("button", { name: "場所", exact: true })).toHaveAccessibleDescription(
    "栗山クレー",
  );
  await expect(page.getByLabel("銃", { exact: true })).toHaveValue(ledger.gunId);

  await page.getByRole("button", { name: "小箱 +2", exact: true }).click();
  await page.getByRole("button", { name: "小箱 -1", exact: true }).click();
  await page.getByRole("button", { name: "バラ +5", exact: true }).click();
  await expect(page.getByLabel("小箱", { exact: true })).toHaveValue("1");
  await expect(page.getByText("30発", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "リセット", exact: true }).click();
  await expect(page.getByText("0発", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "小箱 +1", exact: true }).click();
  await expectNoHorizontalOverflow({ page });
  await page.screenshot({ path: testInfo.outputPath("consume-steppers.png"), fullPage: true });
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page.getByText("消費記録を保存しました", { exact: true })).toBeVisible();
  const saved = await ledger.sql`
    select entry.quantity, range.name from ammo_ledger_entry entry
    join ammo_transaction tx on tx.id = entry.transaction_id
    join ammo_range range on range.id = tx.range_id
    where entry.user_id = ${ledger.userId} and entry.id <> ${ledger.consumedEntryId}
      and entry.category = 'consume'
  `;
  expect(saved).toEqual([{ quantity: 25, name: "栗山クレー" }]);
});

test("帳簿を絞り込んでも、残っている行の残数は絞り込む前と変わらない", async ({
  page,
  ledger,
}, testInfo) => {
  // サーバーで描画した帳簿は操作を受け付ける前から見えるため、端末内の切り替えで開く。
  await openHomeAndPreload({ page });
  await page.getByRole("button", { name: "帳簿", exact: true }).click();
  await page.getByLabel("対象年").selectOption(String(ledger.year));
  const consumed = visibleRow({ page, id: ledger.consumedEntryId });
  const carryover = visibleRow({ page, id: ledger.shootingCarryoverId });
  await expect(consumed).toContainText("90個");
  const before = await consumed.innerText();

  await page.getByRole("button", { name: "消費", exact: true }).click();
  await expect(carryover).toHaveCount(0);
  expect(await consumed.innerText()).toBe(before);
  await expect(page.getByRole("status").filter({ hasText: "払出" })).toHaveText("1件払出 −10個");

  const search = page.getByRole("searchbox");
  await search.fill("別の射撃場");
  await expect(consumed).toHaveCount(0);
  await expect(page.getByText("条件に合う記録はありません。")).toBeVisible();
  await search.fill("e2e架空射撃場　架空銃");
  await expect(consumed).toBeVisible();
  expect(await consumed.innerText()).toBe(before);
  await expectNoHorizontalOverflow({ page });
  await page.screenshot({ path: testInfo.outputPath("ledger-filter.png"), fullPage: true });

  await page.getByRole("button", { name: "絞り込みを解除", exact: true }).click();
  await expect(carryover).toBeVisible();
  expect(await consumed.innerText()).toBe(before);
});

test("ホームから2回のタップで前回と同じ条件の消費を記録し、連打しても1件だけ保存する", async ({
  page,
  ledger,
}, testInfo) => {
  await openHomeAndPreload({ page });
  const card = page.getByRole("region", { name: "前回の条件ですぐ消費" });
  await expect(card).toContainText("E2E架空実包");
  await expect(card).toContainText("射撃用の残90個");
  await expect(card).toContainText("E2E架空銃");
  await expect(card).toContainText("E2E架空射撃場");
  await expect(card.getByRole("button", { name: "4箱（100発）", exact: true })).toBeDisabled();

  await card.getByRole("button", { name: "2箱（50発）", exact: true }).click();
  await expect(card).toContainText("射撃用の残90個 → 記録後 40個");
  await expectNoHorizontalOverflow({ page });
  await page.screenshot({ path: testInfo.outputPath("home-quick-consume.png"), fullPage: true });
  await card.getByRole("button", { name: "2箱（50発）を消費として保存", exact: true }).dblclick();

  await expect(page).toHaveURL(/\/ledger\?purpose=shooting&entry=[0-9a-f-]{36}$/);
  const entryId = new URL(page.url()).searchParams.get("entry") as string;
  await expect(page.getByText("消費記録を保存しました", { exact: true })).toBeVisible();
  await expect(visibleRow({ page, id: entryId })).toContainText("50個");
  const saved = await ledger.sql`
    select entry.id, entry.quantity, entry.purpose, entry.gun_id, entry.location,
      tx.range_id = previous_tx.range_id as same_range
    from ammo_ledger_entry entry
    join ammo_transaction tx on tx.id = entry.transaction_id
    join ammo_ledger_entry previous on previous.id = ${ledger.consumedEntryId}
    join ammo_transaction previous_tx on previous_tx.id = previous.transaction_id
    where entry.user_id = ${ledger.userId} and entry.category = 'consume'
      and entry.id <> ${ledger.consumedEntryId}
  `;
  expect(saved).toEqual([
    {
      id: entryId,
      quantity: 50,
      purpose: "shooting",
      gun_id: ledger.gunId,
      location: "E2E架空射撃場 東京都架空町1-2-3",
      same_range: true,
    },
  ]);
});

test("射撃場の住所を変えた直後でも、ホームで確認した場所がそのまま帳簿に残る", async ({
  page,
  ledger,
}) => {
  await openHomeAndPreload({ page });
  const card = page.getByRole("region", { name: "前回の条件ですぐ消費" });
  await expect(card).toContainText("E2E架空射撃場 東京都架空町1-2-3");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("link", { name: /^射撃場/ }).click();
  await page.getByRole("link", { name: "編集", exact: true }).click();
  // 一覧の追加フォームにも同じ名前の欄があるため、編集画面に変わってから入力する。
  await expect(page).toHaveURL(/\/settings\/ranges\/[^/]+\/edit$/);
  await expect(page.getByRole("button", { name: "変更を保存", exact: true })).toBeVisible();
  await page.getByLabel("所在地", { exact: true }).fill("東京都架空町9-9-9");
  await page.getByRole("button", { name: "変更を保存", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/ranges$/);

  const [range] = await ledger.sql`select address from ammo_range where user_id = ${ledger.userId}`;
  expect(range.address).toBe("東京都架空町9-9-9");
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await expect(card).toContainText("E2E架空射撃場 東京都架空町9-9-9");
  await card.getByRole("button", { name: "1箱（25発）", exact: true }).click();
  await card.getByRole("button", { name: "1箱（25発）を消費として保存", exact: true }).click();
  await expect(page.getByText("消費記録を保存しました", { exact: true })).toBeVisible();
  const saved = await ledger.sql`
    select location from ammo_ledger_entry
    where user_id = ${ledger.userId} and category = 'consume' and quantity = 25
  `;
  expect(saved).toEqual([{ location: "E2E架空射撃場 東京都架空町9-9-9" }]);
});

test("ホームからの記録が保存できなければ、消費の入力画面に戻って同じ記録を保存し直せる", async ({
  page,
  ledger,
}) => {
  await openHomeAndPreload({ page });
  let rejectSave = true;
  await page.route("**/*", async (route) => {
    if (rejectSave && isConsumeSave(route.request())) {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  const card = page.getByRole("region", { name: "前回の条件ですぐ消費" });
  await card.getByRole("button", { name: "1箱（25発）", exact: true }).click();
  await card.getByRole("button", { name: "1箱（25発）を消費として保存", exact: true }).click();

  const failure = page.getByRole("alert").filter({ hasText: "を保存できたか確認できませんでした" });
  await expect(failure).toBeVisible();
  rejectSave = false;
  await failure.getByRole("link", { name: "入力に戻る", exact: true }).click();

  await expect(page).toHaveURL(/\/consume\/new\?restore=/);
  await expect(page.getByLabel("小箱", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("銃", { exact: true })).toHaveValue(ledger.gunId);
  await expect(page.getByRole("button", { name: "場所", exact: true })).toHaveAccessibleDescription(
    "E2E架空射撃場",
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("消費記録を保存しました", { exact: true })).toBeVisible();
  const saved = await ledger.sql`
    select quantity from ammo_ledger_entry
    where user_id = ${ledger.userId} and category = 'consume' order by quantity
  `;
  expect(saved).toEqual([{ quantity: 10 }, { quantity: 25 }]);
});

test("先読みの前に圏外になって画面を開けなくても、ナビを残して再試行で開ける", async ({
  page,
  ledger: _ledger,
}) => {
  const chunkPattern = /\/_next\/static\/chunks\/[^"'\\?\s]+\.js/;
  const html = await (await page.request.get(homePath)).text();
  const initialChunks = new Set(html.match(new RegExp(chunkPattern, "g")));
  // 最初の表示に使うスクリプトは通し、後から読み込む画面のスクリプトだけを失敗させる。
  await page.route(chunkPattern, async (route) => {
    if (initialChunks.has(new URL(route.request().url()).pathname)) {
      await route.continue();
      return;
    }
    await route.abort("failed");
  });
  await page.goto(homePath);
  await expect(page.getByRole("region", { name: "いまの状況" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: /^譲り受けた/ }).click();
  const alert = page.getByRole("alert").filter({ hasText: "画面を表示できませんでした" });
  await expect(alert).toBeVisible();
  await expect(page.getByRole("navigation", { name: "帳簿メニュー" })).toBeVisible();

  await page.unrouteAll();
  await alert.getByRole("button", { name: "再試行", exact: true }).click();
  await expect(page.getByRole("heading", { name: "入庫・出庫の記録", exact: true })).toBeVisible();
  await expect(alert).toHaveCount(0);
});
