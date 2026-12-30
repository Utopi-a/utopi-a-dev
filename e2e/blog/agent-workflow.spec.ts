import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createBlogCli } from "./blog-cli";
import { test as base, expect } from "./fixtures";
import { addComment, publish } from "./studio-steps";

const test = base.extend<{ home: string }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright は第 1 引数に分割代入を求める
  home: async ({}, use) => {
    const home = await mkdtemp(path.join(tmpdir(), "blog-e2e-home-"));
    await use(home);
    await rm(home, { recursive: true, force: true });
  },
});

test("エージェントが CLI で書いた下書きを、メモと改稿案を経て公開する", async ({
  studio,
  visitor,
  home,
}) => {
  const cli = createBlogCli({ home });

  await test.step("端末の接続を画面で許可する", async () => {
    const login = cli.startLogin({ name: "架空のエージェント" });
    try {
      const waiting = await login.read<{ url: string; confirmationCode: string }>();
      await studio.goto(waiting.url);
      await expect(studio.getByText(waiting.confirmationCode, { exact: true })).toBeVisible();
      await studio.getByRole("button", { name: "許可する", exact: true }).click();
      await expect(studio.getByText("「架空のエージェント」を許可しました")).toBeVisible();
      expect(await login.read()).toMatchObject({ status: "connected" });
    } finally {
      login.stop();
    }
    const credentials = await stat(path.join(home, ".config/utopi-blog/credentials.json"));
    expect(credentials.mode & 0o777).toBe(0o600);
  });

  const manuscript = path.join(home, "draft.md");
  await writeFile(
    manuscript,
    [
      "---",
      'title: "架空の充電器を測る"',
      'excerpt: "架空の測定の記録"',
      'tags: ["充電"]',
      "---",
      "",
      "書き出しの段落。",
      "",
      "測定は一回だけ。",
      "",
    ].join("\n"),
  );
  const { saved } = await cli.run<{ saved: { postId: string } }>("create", manuscript);
  const { url } = await cli.run<{ url: string }>("preview", saved.postId);

  await studio.goto(url);
  await expect(studio.getByRole("heading", { name: "架空の充電器を測る" })).toBeVisible();
  await addComment({ studio, paragraph: "測定は一回だけ。", comment: "三回測って平均を書く" });

  await test.step("メモを読んで改稿案を出す", async () => {
    const { comments } = await cli.run<{
      comments: { id: string; quote: string; body: string }[];
    }>("comments", saved.postId);
    expect(comments).toMatchObject([{ quote: "測定は一回だけ。", body: "三回測って平均を書く" }]);
    const revised = path.join(home, "revised.md");
    await cli.run("read", saved.postId, "--out", revised);
    const source = await readFile(revised, "utf8");
    await writeFile(revised, source.replace("測定は一回だけ。", "三回測り、平均を書いた。"));
    await cli.run(
      "revise",
      saved.postId,
      revised,
      "--note",
      "測定の回数を増やした",
      "--comments",
      comments[0].id,
    );
  });

  await test.step("差分を見て反映する", async () => {
    await studio.reload();
    await expect(studio.getByText("改稿案が 1 件届いています")).toBeVisible();
    await studio.getByRole("button", { name: "差分を見る" }).click();
    const dialog = studio.getByRole("dialog", { name: "改稿案" });
    await expect(dialog.getByText("測定の回数を増やした")).toBeVisible();
    await expect(dialog.getByRole("deletion")).toContainText("測定は一回だけ。");
    await expect(dialog.getByRole("insertion")).toContainText("三回測り、平均を書いた。");
    await dialog.getByRole("button", { name: "下書きに反映" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      studio.getByRole("article", { name: "プレビュー" }).getByText("三回測り、平均を書いた。"),
    ).toBeVisible();
    // 改稿案が応えたメモは、反映と同時に解決済みになる
    expect(await cli.run("comments", saved.postId)).toMatchObject({ comments: [] });
  });

  const publicPath = await test.step("公開するまで匿名では読めない", async () => {
    await visitor.goto("/blog");
    await expect(visitor.getByRole("heading", { name: "ブログ" })).toBeVisible();
    await expect(visitor.getByRole("link", { name: "架空の充電器を測る" })).toHaveCount(0);
    return (await publish({ studio })).path;
  });

  await visitor.goto("/blog");
  await visitor.locator(`a[href="${publicPath}"]`).click();
  await expect(visitor.getByRole("heading", { name: "架空の充電器を測る" })).toBeVisible();
  await expect(visitor.getByText("三回測り、平均を書いた。")).toBeVisible();
  await expect(visitor.getByText("測定は一回だけ。")).toHaveCount(0);
});
