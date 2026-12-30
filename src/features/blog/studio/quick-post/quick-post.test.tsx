import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quickPublishAction, withdrawPostAction } from "@/features/blog/actions";
import { uploadImage } from "../edit/upload-image";
import { QuickPost } from "./quick-post";

// next/font は Next のビルドでだけ関数になる
vi.mock("@/lib/theme/site-fonts", () => ({ siteFontVariables: "" }));
vi.mock("../edit/upload-image", () => ({ uploadImage: vi.fn() }));
vi.mock("@/features/blog/actions", () => ({
  quickPublishAction: vi.fn(),
  withdrawPostAction: vi.fn(),
}));

const quickPublish = vi.mocked(quickPublishAction);
const saved = { ok: true as const, value: { postId: "p", slug: "s", revision: 1 } };
const input = () => screen.getByLabelText<HTMLTextAreaElement>("短文");
const write = (value: string) => fireEvent.change(input(), { target: { value } });
const sendWithKeyboard = () => fireEvent.keyDown(input(), { key: "Enter", metaKey: true });
const sentId = (call: number) => quickPublish.mock.calls[call]?.[0].id;

const assetId = "4cad7bed-30a9-44c9-ae1e-72385fb8850b";
const photoUrl = `/blog/media/${assetId}`;
const uploaded = {
  ok: true as const,
  asset: { id: assetId, url: photoUrl, fileName: "a.jpg", width: 4, height: 3, widths: [4] },
};
const publishButton = () => screen.getByRole("button", { name: "公開する" });

function choosePhoto() {
  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!fileInput) throw new Error("写真の入力がありません");
  const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
  fireEvent.change(fileInput, { target: { files: [file] } });
}

function renderOpened() {
  return render(
    <>
      <QuickPost isInitiallyOpen />
      <Toaster />
    </>,
  );
}

describe("QuickPost", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    // jsdom に無い
    URL.createObjectURL = () => "blob:preview";
    URL.revokeObjectURL = () => {};
  });

  it("書きかけを端末に残し、変換中の確定では送らない", async () => {
    renderOpened();
    write("変換ちゅう");
    fireEvent.keyDown(input(), { key: "Enter", metaKey: true, isComposing: true });
    expect(quickPublish).not.toHaveBeenCalled();
    expect(localStorage.getItem("utopi-blog:quick-post")).toContain("変換ちゅう");
  });

  it("送信に失敗したら本文を残し、同じ id で送り直す", async () => {
    quickPublish.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(saved);
    renderOpened();
    write("思いつき");
    sendWithKeyboard();
    expect(await screen.findByRole("alert")).toHaveTextContent("公開できませんでした");
    expect(input()).toHaveValue("思いつき");

    sendWithKeyboard();
    await screen.findByText("短文を公開しました");
    expect(sentId(1)).toBe(sentId(0));
    expect(localStorage.getItem("utopi-blog:quick-post")).toBeNull();
  });

  it("失敗のあとに直した本文は、結果の分からない本文をすべて添えて同じ id で送る", async () => {
    quickPublish
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(saved);
    renderOpened();
    for (const text of ["書き間違い", "直した文"]) {
      write(text);
      sendWithKeyboard();
      await screen.findByRole("alert");
    }
    write("もう一度直した文");
    sendWithKeyboard();

    await screen.findByText("短文を公開しました");
    expect(quickPublish.mock.calls[2]?.[0]).toEqual({
      id: sentId(0),
      body: "もう一度直した文",
      unconfirmedBodies: ["書き間違い", "直した文"],
    });
  });

  it("応答の前に画面を閉じても、次に開いたときは送信済みの本文を添えて送る", async () => {
    quickPublish.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(saved);
    const { unmount } = renderOpened();
    write("届いたか分からない文");
    sendWithKeyboard();
    await waitFor(() => expect(quickPublish).toHaveBeenCalledTimes(1));
    unmount();

    renderOpened();
    write("直した文");
    sendWithKeyboard();
    await waitFor(() => expect(quickPublish).toHaveBeenCalledTimes(2));
    expect(quickPublish.mock.calls[1]?.[0]).toEqual({
      id: sentId(0),
      body: "直した文",
      unconfirmedBodies: ["届いたか分からない文"],
    });
  });

  it("別の画面で変更されていたら入力と写真を残して知らせ、次に押すと新しい id で公開する", async () => {
    vi.mocked(uploadImage).mockResolvedValue(uploaded);
    quickPublish
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: false, code: "conflict", error: "変更されています" })
      .mockResolvedValueOnce(saved);
    const { unmount } = renderOpened();
    write("書き間違い");
    choosePhoto();
    await waitFor(() => expect(publishButton()).toBeEnabled());
    fireEvent.change(screen.getByLabelText("写真 1 の説明"), { target: { value: "テスター" } });
    fireEvent.click(publishButton());
    await screen.findByText(/公開できませんでした/);
    write("直した文");
    fireEvent.click(publishButton());

    const notice =
      /投稿済みで、そのあと別の画面で変更されたか取り下げられて.*別の短文として公開します/;
    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(input()).toHaveValue("直した文");
    expect(screen.getByLabelText("写真 1 の説明")).toHaveValue("テスター");
    expect(quickPublish).toHaveBeenCalledTimes(2);

    unmount();
    renderOpened();
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(input()).toHaveValue("直した文");
    fireEvent.click(publishButton());
    await screen.findByText("短文を公開しました");
    expect(quickPublish.mock.calls[2]?.[0]).toEqual({
      id: expect.not.stringMatching(sentId(0) ?? ""),
      body: `直した文\n\n![テスター](${photoUrl})`,
      unconfirmedBodies: [],
    });
    expect(localStorage.getItem("utopi-blog:quick-post")).toBeNull();
  });

  it("取り消すと取り下げて本文を戻し、次は新しい id で投稿する", async () => {
    quickPublish.mockResolvedValue(saved);
    vi.mocked(withdrawPostAction).mockResolvedValue(saved);
    renderOpened();
    write("やっぱり直したい");
    sendWithKeyboard();
    fireEvent.click(await screen.findByRole("button", { name: "取り消す" }));

    await waitFor(() => expect(input()).toHaveValue("やっぱり直したい"));
    expect(withdrawPostAction).toHaveBeenCalledWith({ postId: sentId(0) });
    sendWithKeyboard();
    await waitFor(() => expect(quickPublish).toHaveBeenCalledTimes(2));
    expect(sentId(1)).not.toBe(sentId(0));
  });

  it("写真を送り終えるまで公開できず、失敗した写真はやり直せる", async () => {
    let finish: (value: { ok: false; error: string }) => void = () => {};
    vi.mocked(uploadImage)
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce(uploaded);
    quickPublish.mockResolvedValue(saved);
    renderOpened();
    write("測った");
    choosePhoto();
    expect(publishButton()).toBeDisabled();
    sendWithKeyboard();

    await waitFor(() => expect(uploadImage).toHaveBeenCalled());
    finish({ ok: false, error: "通信できませんでした" });
    fireEvent.click(await screen.findByRole("button", { name: "やり直す" }));
    expect(publishButton()).toBeDisabled();
    expect(quickPublish).not.toHaveBeenCalled();

    await waitFor(() => expect(publishButton()).toBeEnabled());
    fireEvent.click(publishButton());
    await screen.findByText("短文を公開しました");
    expect(quickPublish.mock.calls[0]?.[0].body).toBe(`測った\n\n![](${photoUrl})`);
  });

  it("取り消すと本文と写真を分けて戻し、端末の書きかけにも残す", async () => {
    vi.mocked(uploadImage).mockResolvedValue(uploaded);
    quickPublish.mockResolvedValue(saved);
    vi.mocked(withdrawPostAction).mockResolvedValue(saved);
    renderOpened();
    write("測った");
    choosePhoto();
    await waitFor(() => expect(publishButton()).toBeEnabled());
    fireEvent.change(screen.getByLabelText("写真 1 の説明"), { target: { value: "テスター" } });
    fireEvent.click(publishButton());
    fireEvent.click(await screen.findByRole("button", { name: "取り消す" }));

    await waitFor(() => expect(input()).toHaveValue("測った"));
    expect(screen.getByLabelText("写真 1 の説明")).toHaveValue("テスター");
    const kept = JSON.parse(localStorage.getItem("utopi-blog:quick-post") ?? "");
    expect(kept).toMatchObject({ text: "測った", photos: [{ assetId, alt: "テスター" }] });
    expect(kept.id).not.toBe(sentId(0));
  });
});
