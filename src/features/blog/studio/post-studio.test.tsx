import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Toaster } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deletePostAction,
  getPostAction,
  saveDraftAction,
  withdrawPostAction,
} from "@/features/blog/actions";
import type { BlogPostDetail } from "@/features/blog/model";
import { PostStudio } from "./post-studio";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// next/font は Next のビルドでだけ関数になる
vi.mock("@/lib/theme/site-fonts", () => ({ siteFontVariables: "" }));
vi.mock("./preview/render-preview-action", () => ({ renderPreviewAction: vi.fn() }));
vi.mock("@/features/blog/actions", () => ({
  deletePostAction: vi.fn(),
  getPostAction: vi.fn(),
  saveDraftAction: vi.fn(),
  withdrawPostAction: vi.fn(),
}));

const postId = "5f0c3c0e-6d0d-4a53-9d8e-0d8d5a6f3a11";
const getPost = vi.mocked(getPostAction);
const saveDraft = vi.mocked(saveDraftAction);
const withdrawPost = vi.mocked(withdrawPostAction);
const deletePost = vi.mocked(deletePostAction);
const conflict = { ok: false as const, code: "conflict" as const, error: "版が違います" };

function makePost(patch: Partial<BlogPostDetail> = {}): BlogPostDetail {
  return {
    id: postId,
    kind: "article",
    slug: "20261230-abc123",
    title: "架空の題名",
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

function openEditor({ post }: { post: BlogPostDetail }) {
  getPost.mockResolvedValue({ ok: true, value: post });
  render(
    <>
      <PostStudio
        initialPost={post}
        initialPreview={{ content: null, toc: [], issues: [] }}
        products={[]}
        initialView="edit"
      />
      <Toaster />
    </>,
  );
}

const pressDelete = () => fireEvent.click(screen.getByRole("button", { name: "原稿を削除" }));
const confirmDelete = async () => {
  const dialog = await screen.findByRole("dialog", { name: "原稿を完全に削除しますか" });
  fireEvent.click(within(dialog).getByRole("button", { name: "完全に削除" }));
};

describe("原稿の削除", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    // jsdom に無い
    window.scrollTo = () => {};
  });

  it("公開中の原稿は取り下げてから、別の確認を経て削除する", async () => {
    openEditor({ post: makePost({ isPublished: true, publishedAt: "2026-12-30T03:00:00.000Z" }) });
    withdrawPost.mockImplementation(async () => {
      getPost.mockResolvedValue({
        ok: true,
        value: makePost({ publishedAt: "2026-12-30T03:00:00.000Z" }),
      });
      return { ok: true, value: { postId, slug: "s", revision: 3 } };
    });
    deletePost.mockResolvedValue({ ok: true, value: null });

    pressDelete();
    const first = await screen.findByRole("dialog", { name: "先に取り下げてください" });
    fireEvent.click(within(first).getByRole("button", { name: "取り下げて次へ" }));
    await screen.findByRole("dialog", { name: "原稿を完全に削除しますか" });
    expect(withdrawPost).toHaveBeenCalledWith({ postId, expectedRevision: 3 });
    expect(deletePost).not.toHaveBeenCalled();

    await confirmDelete();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/lab/blog/manage"));
    expect(deletePost).toHaveBeenCalledWith({
      postId,
      expectedRevision: 3,
      expectedPublished: false,
    });
  });

  it("書きかけを保存した版で削除を確認し、保存できなければ確認を出さない", async () => {
    openEditor({ post: makePost() });
    const body = screen.getByRole("textbox", { name: "Markdown" });
    saveDraft.mockResolvedValue({ ok: false, code: "unavailable", error: "失敗" });
    fireEvent.change(body, { target: { value: "書き足した本文" } });
    pressDelete();
    expect(await screen.findByText(/編集中の内容を保存できていないため/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    saveDraft.mockResolvedValue({ ok: true, value: { postId, slug: "s", revision: 4 } });
    deletePost.mockResolvedValue({ ok: true, value: null });
    pressDelete();
    await confirmDelete();
    await waitFor(() =>
      expect(deletePost).toHaveBeenCalledWith({
        postId,
        expectedRevision: 4,
        expectedPublished: false,
      }),
    );
  });

  it("確認中に別の画面で直されたら削除せず、新しい内容を見せる", async () => {
    openEditor({ post: makePost() });
    deletePost.mockResolvedValue(conflict);
    pressDelete();
    await screen.findByRole("dialog", { name: "原稿を完全に削除しますか" });
    getPost.mockResolvedValue({ ok: true, value: makePost({ revision: 4, body: "直された本文" }) });
    await confirmDelete();
    expect(await screen.findByText(/原稿が更新されたため/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: "Markdown" })).toHaveValue("直された本文");
    expect(router.replace).not.toHaveBeenCalled();
  });
});
