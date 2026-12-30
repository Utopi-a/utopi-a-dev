import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quickPublishAction, undoPublishAction } from "@/features/blog/actions";
import { uploadImage } from "../edit/upload-image";
import { QuickPost } from "./quick-post";

// next/font は Next のビルドでだけ関数になる
vi.mock("@/lib/theme/site-fonts", () => ({ siteFontVariables: "" }));
vi.mock("../edit/upload-image", () => ({ uploadImage: vi.fn() }));
vi.mock("@/features/blog/actions", () => ({
  quickPublishAction: vi.fn(),
  undoPublishAction: vi.fn(),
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

const kept = () => Object.values({ ...localStorage }).join("\n");

function renderOpened({ userId = "owner-a" }: { userId?: string } = {}) {
  return render(
    <>
      <QuickPost userId={userId} isInitiallyOpen />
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
    expect(kept()).toContain("変換ちゅう");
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
    expect(localStorage).toHaveLength(0);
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
    expect(localStorage).toHaveLength(0);
  });

  it("取り消すと取り下げて本文を戻し、次は新しい id で投稿する", async () => {
    quickPublish.mockResolvedValue(saved);
    vi.mocked(undoPublishAction).mockResolvedValue(saved);
    renderOpened();
    write("やっぱり直したい");
    sendWithKeyboard();
    fireEvent.click(await screen.findByRole("button", { name: "取り消す" }));

    await waitFor(() => expect(input()).toHaveValue("やっぱり直したい"));
    expect(undoPublishAction).toHaveBeenCalledWith({ postId: sentId(0), publishedRevision: 1 });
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
    vi.mocked(undoPublishAction).mockResolvedValue(saved);
    renderOpened();
    write("測った");
    choosePhoto();
    await waitFor(() => expect(publishButton()).toBeEnabled());
    fireEvent.change(screen.getByLabelText("写真 1 の説明"), { target: { value: "テスター" } });
    fireEvent.click(publishButton());
    fireEvent.click(await screen.findByRole("button", { name: "取り消す" }));

    await waitFor(() => expect(input()).toHaveValue("測った"));
    expect(screen.getByLabelText("写真 1 の説明")).toHaveValue("テスター");
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    cleanup();
    renderOpened();
    expect(input()).toHaveValue("測った");
    expect(screen.getByLabelText("写真 1 の説明")).toHaveValue("テスター");
    fireEvent.click(publishButton());
    await waitFor(() => expect(quickPublish).toHaveBeenCalledTimes(2));
    expect(sentId(1)).not.toBe(sentId(0));
  });

  it("別の画面で更新が公開されていたら、取り消さずに知らせ、入力欄に戻さない", async () => {
    quickPublish.mockResolvedValue(saved);
    vi.mocked(undoPublishAction).mockResolvedValue({
      ok: false,
      code: "conflict",
      error: "別の画面で更新が公開されています",
    });
    renderOpened();
    write("最初の文");
    sendWithKeyboard();
    fireEvent.click(await screen.findByRole("button", { name: "取り消す" }));

    expect(await screen.findByText(/取り消せませんでした.*別の画面で更新/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "もう一度" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("短文")).not.toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it("書きかけを持ち主ごとに分け、別の人には出さない", () => {
    const first = renderOpened({ userId: "owner-a" });
    write("A の非公開の文");
    first.unmount();

    const second = renderOpened({ userId: "owner-b" });
    expect(input()).toHaveValue("");
    second.unmount();

    renderOpened({ userId: "owner-a" });
    expect(input()).toHaveValue("A の非公開の文");
  });

  it("持ち主を区別していなかった頃の書きかけは、誰にも戻さず消す", () => {
    const legacy = {
      id: crypto.randomUUID(),
      text: "誰のものか分からない文",
      photos: [],
      unconfirmedBodies: [],
      isSeparatePost: false,
    };
    localStorage.setItem("utopi-blog:quick-post", JSON.stringify(legacy));
    renderOpened();
    expect(input()).toHaveValue("");
    expect(localStorage).toHaveLength(0);
  });

  it("写真の記法を足すと長すぎる短文は送らずに理由を伝え、短くすれば公開できる", async () => {
    vi.mocked(uploadImage).mockResolvedValue(uploaded);
    quickPublish.mockResolvedValue(saved);
    renderOpened();
    write("あ".repeat(200_000));
    choosePhoto();
    await waitFor(() => expect(publishButton()).toBeEnabled());
    fireEvent.click(publishButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("200,000 文字まで");
    expect(quickPublish).not.toHaveBeenCalled();

    write("短くした文");
    fireEvent.click(publishButton());
    await screen.findByText("短文を公開しました");
    expect(quickPublish.mock.calls[0]?.[0].unconfirmedBodies).toEqual([]);
  });

  it("長すぎる本文が送信済みとして端末に残っていても、送り直せる", async () => {
    quickPublish.mockResolvedValue(saved);
    const { unmount } = renderOpened();
    write("短くした文");
    unmount();
    for (const [key, value] of Object.entries({ ...localStorage })) {
      const tooLong = JSON.stringify(["あ".repeat(200_001), "届いたかもしれない文"]);
      localStorage.setItem(
        key,
        value.replace('"unconfirmedBodies":[]', `"unconfirmedBodies":${tooLong}`),
      );
    }
    renderOpened();
    sendWithKeyboard();
    await screen.findByText("短文を公開しました");
    expect(quickPublish.mock.calls[0]?.[0].unconfirmedBodies).toEqual(["届いたかもしれない文"]);
  });

  it("サーバーが拒んだ本文は、次の送信に添えない", async () => {
    quickPublish
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: false, code: "invalid", error: "使えないリンクがあります" })
      .mockResolvedValueOnce(saved);
    renderOpened();
    for (const text of ["届いたかもしれない文", "拒まれた文"]) {
      write(text);
      sendWithKeyboard();
      await screen.findByRole("alert");
    }
    write("直した文");
    sendWithKeyboard();
    await screen.findByText("短文を公開しました");
    expect(quickPublish.mock.calls[2]?.[0].unconfirmedBodies).toEqual(["届いたかもしれない文"]);
  });

  it("別のタブの公開が成功しても、書きかけは次に開いたときに戻る", async () => {
    quickPublish.mockResolvedValue(saved);
    const first = renderOpened();
    const second = render(<QuickPost userId="owner-a" isInitiallyOpen />);
    const [firstInput, secondInput] = screen.getAllByLabelText("短文", { selector: "textarea" });
    if (!firstInput || !secondInput) throw new Error("入力欄が 2 つありません");
    fireEvent.change(firstInput, { target: { value: "タブ A の文" } });
    fireEvent.change(secondInput, { target: { value: "タブ B の文" } });
    fireEvent.keyDown(firstInput, { key: "Enter", metaKey: true });
    await screen.findByText("短文を公開しました");
    first.unmount();
    second.unmount();

    renderOpened();
    expect(input()).toHaveValue("タブ B の文");
  });

  it("2 つのタブに残った書きかけは、新しいものから 1 つずつ戻す", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    quickPublish.mockResolvedValue(saved);
    const first = renderOpened();
    const second = render(<QuickPost userId="owner-a" isInitiallyOpen />);
    const [firstInput, secondInput] = screen.getAllByLabelText("短文", { selector: "textarea" });
    if (!firstInput || !secondInput) throw new Error("入力欄が 2 つありません");
    fireEvent.change(firstInput, { target: { value: "タブ A の文" } });
    vi.setSystemTime(Date.now() + 1000);
    fireEvent.change(secondInput, { target: { value: "タブ B の文" } });
    first.unmount();
    second.unmount();
    vi.useRealTimers();

    renderOpened();
    expect(input()).toHaveValue("タブ B の文");
    sendWithKeyboard();
    await screen.findByText("短文を公開しました");
    fireEvent.click(screen.getByRole("button", { name: "短文を書く" }));
    expect(input()).toHaveValue("タブ A の文");
  });
});
