import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPostAction, saveDraftAction } from "@/features/blog/actions";
import type { BlogPostDetail } from "@/features/blog/model";
import { ConflictNotice } from "./conflict-notice";
import { DraftStatus } from "./draft-status";
import { LeftoverNotice } from "./leftover-notice";
import { toContent, useDraft } from "./use-draft";

// next/font は Next のビルドでだけ関数になる
vi.mock("@/lib/theme/site-fonts", () => ({ siteFontVariables: "" }));
vi.mock("@/features/blog/actions", () => ({ getPostAction: vi.fn(), saveDraftAction: vi.fn() }));

const postId = "5f0c3c0e-6d0d-4a53-9d8e-0d8d5a6f3a11";
const kept = () => Object.values({ ...localStorage }).join("\n");
const save = vi.mocked(saveDraftAction);
const getPost = vi.mocked(getPostAction);

function makePost(patch: Partial<BlogPostDetail> = {}): BlogPostDetail {
  return {
    id: postId,
    kind: "article",
    slug: "20261230-abc123",
    title: "題名",
    excerpt: "",
    body: "最初の本文",
    tags: [],
    revision: 3,
    updatedAt: "2026-12-30T03:00:00.000Z",
    publishedAt: null,
    isPublished: false,
    hasUnpublishedChanges: false,
    sourcePostId: null,
    comments: [],
    proposals: [],
    ...patch,
  };
}

function Harness({ post }: { post: BlogPostDetail }) {
  const draft = useDraft({ post });
  const { saveState, leftover } = draft;
  return (
    <div
      onCompositionStart={draft.handleCompositionStart}
      onCompositionEnd={draft.handleCompositionEnd}
    >
      <textarea
        aria-label="本文"
        value={draft.content.body}
        onChange={(event) => draft.change({ body: event.target.value })}
      />
      <DraftStatus
        postId={postId}
        saveState={saveState}
        isKeptOnDevice={draft.isKeptOnDevice}
        onRetry={() => void draft.flush()}
      />
      {saveState.type === "conflict" ? (
        <ConflictNotice
          mine={draft.content}
          theirs={saveState.theirs}
          onKeepMine={() => void draft.keepMine()}
          onLoadTheirs={() =>
            draft.adopt({
              revision: saveState.theirs.revision,
              content: toContent(saveState.theirs),
            })
          }
        />
      ) : null}
      {leftover && saveState.type !== "conflict" ? (
        <LeftoverNotice
          key={leftover.key}
          current={draft.content}
          leftover={leftover.value.content}
          onDiscard={() => draft.discardLeftover(leftover)}
          onRestore={() => draft.restoreLeftover(leftover)}
        />
      ) : null}
    </div>
  );
}

const body = () => screen.getByLabelText<HTMLTextAreaElement>("本文");
const type = (value: string) => fireEvent.change(body(), { target: { value } });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const saved = (revision: number) => ({
  ok: true as const,
  value: { postId, slug: "20261230-abc123", revision },
});
const conflict = { ok: false as const, code: "conflict" as const, error: "競合" };

describe("useDraft", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it("入力が止まってから 1 回だけ保存し、次は新しい版に続けて保存する", async () => {
    save.mockResolvedValueOnce(saved(4)).mockResolvedValueOnce(saved(5));
    render(<Harness post={makePost()} />);

    type("途中");
    await wait(1000);
    type("途中まで書いた");
    await wait(1499);
    expect(save).not.toHaveBeenCalled();
    await wait(1);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      expectedRevision: 3,
      content: { body: "途中まで書いた" },
    });
    expect(screen.getByRole("status")).toHaveTextContent("保存済み");
    expect(localStorage).toHaveLength(0);

    type("続き");
    await wait(1500);
    expect(save.mock.calls[1]?.[0]).toMatchObject({ expectedRevision: 4 });
  });

  it("保存中に書き足した分も、続けて保存する", async () => {
    let finish: (value: ReturnType<typeof saved>) => void = () => {};
    save
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce(saved(5));
    render(<Harness post={makePost()} />);
    type("一");
    await wait(1500);
    type("一二");
    await wait(2000);
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => finish(saved(4)));
    await wait(1500);

    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[0]).toMatchObject({
      expectedRevision: 4,
      content: { body: "一二" },
    });
    expect(screen.getByRole("status")).toHaveTextContent("保存済み");
  });

  it("変換中は保存せず、確定してから保存する", async () => {
    save.mockResolvedValue(saved(4));
    render(<Harness post={makePost()} />);
    fireEvent.compositionStart(body());
    type("にほんご");
    await wait(5000);
    expect(save).not.toHaveBeenCalled();

    type("日本語");
    fireEvent.compositionEnd(body());
    await wait(1500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({ content: { body: "日本語" } });
  });

  it("通信に失敗しても入力と端末の控えを残し、もう一度保存できる", async () => {
    save.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(saved(4));
    render(<Harness post={makePost()} />);
    type("消えては困る文");
    await wait(1500);

    expect(screen.getByRole("status")).toHaveTextContent("保存できませんでした");
    expect(body()).toHaveValue("消えては困る文");
    expect(kept()).toContain("消えては困る文");

    fireEvent.click(screen.getByRole("button", { name: "もう一度保存" }));
    await wait(0);
    expect(screen.getByRole("status")).toHaveTextContent("保存済み");
  });

  it("競合したら上書きせず、選ぶまで自動でも送らない", async () => {
    save.mockResolvedValueOnce(conflict).mockResolvedValueOnce(saved(8));
    getPost.mockResolvedValue({ ok: true, value: makePost({ revision: 7, body: "別の端末の文" }) });
    render(<Harness post={makePost()} />);
    type("自分の文");
    await wait(1500);
    type("自分の文の続き");
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(body()).toHaveValue("自分の文の続き");

    fireEvent.click(screen.getByRole("button", { name: "差分を見て選ぶ" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("別の端末の文");
    fireEvent.click(screen.getByRole("button", { name: "自分の内容で保存" }));
    await wait(0);
    expect(save.mock.calls[1]?.[0]).toMatchObject({
      expectedRevision: 7,
      content: { body: "自分の文の続き" },
    });
  });

  it("競合で新しい内容を選ぶと、その内容に置き換える", async () => {
    save.mockResolvedValueOnce(conflict);
    getPost.mockResolvedValue({ ok: true, value: makePost({ revision: 7, body: "別の端末の文" }) });
    render(<Harness post={makePost()} />);
    type("自分の文");
    await wait(1500);
    fireEvent.click(screen.getByRole("button", { name: "差分を見て選ぶ" }));
    fireEvent.click(screen.getByRole("button", { name: "新しい内容を読み込む" }));
    expect(body()).toHaveValue("別の端末の文");
    expect(localStorage).toHaveLength(0);
  });

  it("保存は届いて応答だけ失われたとき、自分の保存を競合として見せない", async () => {
    save
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce(saved(5));
    getPost.mockResolvedValue({ ok: true, value: makePost({ revision: 4, body: "届いていた文" }) });
    render(<Harness post={makePost()} />);
    type("届いていた文");
    await wait(1500);
    type("届いていた文と続き");
    await wait(1500);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(save.mock.calls[2]?.[0]).toMatchObject({
      expectedRevision: 4,
      content: { body: "届いていた文と続き" },
    });
    expect(screen.getByRole("status")).toHaveTextContent("保存済み");
  });

  it("端末に残った書きかけを戻す。元の版が古ければ保存せず選ばせる", async () => {
    save.mockRejectedValue(new Error("offline"));
    const { unmount } = render(<Harness post={makePost({ revision: 2 })} />);
    type("端末の書きかけ");
    unmount();
    await wait(0);
    save.mockClear();

    render(<Harness post={makePost()} />);
    await wait(5000);
    expect(body()).toHaveValue("端末の書きかけ");
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  describe("同じ記事を 2 つのタブで開いたとき", () => {
    function openTab({ post = makePost() }: { post?: BlogPostDetail } = {}) {
      const { container, unmount } = render(<Harness post={post} />);
      const input = within(container).getByLabelText<HTMLTextAreaElement>("本文");
      return {
        input,
        type: (value: string) => fireEvent.change(input, { target: { value } }),
        close: unmount,
      };
    }

    async function leaveTwoCopies() {
      save.mockRejectedValue(new Error("offline"));
      const [first, second] = [openTab(), openTab()];
      first.type("タブ A の文");
      await wait(10);
      second.type("タブ B の文");
      await wait(1500);
      first.close();
      second.close();
      await wait(0);
      save.mockReset();
    }

    it("片方の保存が成功しても、もう片方の未保存の入力は次に開いたときに戻る", async () => {
      save.mockResolvedValueOnce(saved(4)).mockRejectedValue(new Error("offline"));
      const [first, second] = [openTab(), openTab()];
      first.type("タブ A の文");
      await wait(1000);
      second.type("タブ B の文");
      await wait(500);
      first.close();
      second.close();
      await wait(0);

      const reopened = openTab({ post: makePost({ revision: 4, body: "タブ A の文" }) });
      expect(reopened.input).toHaveValue("タブ B の文");
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    it("どちらも保存できなければ、新しい方を戻し、残りも差分を見て選べる", async () => {
      await leaveTwoCopies();
      save.mockResolvedValueOnce(saved(4)).mockResolvedValueOnce(saved(5));
      const reopened = openTab();
      expect(reopened.input).toHaveValue("タブ B の文");
      await wait(1500);
      expect(save.mock.calls[0]?.[0]).toMatchObject({ content: { body: "タブ B の文" } });

      fireEvent.click(screen.getByRole("button", { name: "差分を見て選ぶ" }));
      expect(screen.getByRole("dialog")).toHaveTextContent("タブ A の文");
      fireEvent.click(screen.getByRole("button", { name: "書きかけに置き換える" }));
      expect(reopened.input).toHaveValue("タブ A の文");
      expect(kept()).toContain("タブ A の文");
      await wait(1500);
      expect(save.mock.calls[1]?.[0]).toMatchObject({
        expectedRevision: 4,
        content: { body: "タブ A の文" },
      });
      expect(localStorage).toHaveLength(0);
    });

    it("残りの書きかけは、選ぶまで開き直しても残り、捨てると選んだ分だけ消える", async () => {
      await leaveTwoCopies();
      save.mockResolvedValue(saved(4));
      const first = openTab();
      await wait(1500);
      first.close();

      const latest = makePost({ revision: 4, body: "タブ B の文" });
      const second = openTab({ post: latest });
      expect(second.input).toHaveValue("タブ A の文");
      second.close();
      await wait(0);
      localStorage.clear();

      await leaveTwoCopies();
      save.mockResolvedValue(saved(4));
      const third = openTab();
      fireEvent.click(screen.getByRole("button", { name: "差分を見て選ぶ" }));
      fireEvent.click(screen.getByRole("button", { name: "書きかけを捨てる" }));
      expect(third.input).toHaveValue("タブ B の文");
      expect(kept()).not.toContain("タブ A の文");
      expect(kept()).toContain("タブ B の文");
    });
  });
});
