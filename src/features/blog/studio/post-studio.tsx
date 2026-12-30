"use client";

import {
  ColumnsIcon,
  DownloadIcon,
  EyeIcon,
  FileOutputIcon,
  GitCompareArrowsIcon,
  ListIcon,
  MessageSquarePlusIcon,
  MonitorIcon,
  NotebookPenIcon,
  SendIcon,
  SmartphoneIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  acceptProposalAction,
  addCommentAction,
  deletePostAction,
  getPostAction,
  publishPostAction,
  rejectProposalAction,
  restoreRevisionAction,
  setCommentResolvedAction,
  withdrawPostAction,
} from "@/features/blog/actions";
import { splitBlocks } from "@/features/blog/markdown/split-blocks";
import type {
  BlogComment,
  BlogFailure,
  BlogPostDetail,
  BlogProduct,
  BlogProposal,
  BlogResult,
} from "@/features/blog/model";
import { cn } from "@/lib/cn";
import { siteFontVariables } from "@/lib/theme/site-fonts";
import { AgentRequestDialog } from "./agent-request/agent-request-dialog";
import { buildAgentRequest } from "./agent-request/build-agent-request";
import { callAction } from "./call-action";
import { ChangesView } from "./changes/changes-view";
import { CommentDialog } from "./comments/comment-dialog";
import { CommentList } from "./comments/comment-list";
import { locateComments } from "./comments/locate-comments";
import { ConfirmDialog } from "./confirm-dialog";
import { ConflictNotice } from "./draft/conflict-notice";
import { DraftStatus } from "./draft/draft-status";
import { LeaveGuard } from "./draft/leave-guard";
import { LeftoverNotice } from "./draft/leftover-notice";
import { toContent, useDraft } from "./draft/use-draft";
import { Editor } from "./edit/editor";
import { ExpandShortDialog } from "./expand-short/expand-short-dialog";
import { Outline } from "./outline";
import { PreviewPaper, type PublicationStatus } from "./preview/preview-paper";
import type { RenderedPreview } from "./preview/render-preview";
import { useLivePreview } from "./preview/use-live-preview";
import { ProposalDialog } from "./proposals/proposal-dialog";
import { PublishDialog } from "./publish/publish-dialog";

export type StudioView = "preview" | "changes" | "edit";

type OpenDialog =
  | { type: "comment"; blockIndex: number }
  | { type: "request" }
  | { type: "proposals" }
  | { type: "publish"; revision: number }
  | { type: "withdraw"; revision: number }
  | { type: "delete"; revision: number; needsWithdrawal: boolean }
  | { type: "expand" };

const VIEWS = [
  { view: "preview", label: "プレビュー", icon: EyeIcon },
  { view: "changes", label: "変更点", icon: GitCompareArrowsIcon },
  { view: "edit", label: "編集", icon: ColumnsIcon },
] as const;

const UNSAVED: BlogFailure = {
  ok: false,
  code: "conflict",
  error: "編集中の内容を保存できていないため、続けられません。保存の状態を確かめてください。",
};

const railItemClass = "h-11 w-full justify-start px-2 pointer-fine:h-9";

function RailButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button variant="ghost" size="lg" className={railItemClass} onClick={onClick}>
      {children}
    </Button>
  );
}

const railLinkClass = cn(buttonVariants({ variant: "ghost", size: "lg" }), railItemClass);

export function PostStudio({
  initialPost,
  initialPreview,
  tagSuggestions,
  products,
  initialView = "preview",
  opensRequest = false,
}: {
  initialPost: BlogPostDetail;
  initialPreview: RenderedPreview;
  tagSuggestions?: string[];
  products: BlogProduct[];
  initialView?: StudioView;
  opensRequest?: boolean;
}) {
  const router = useRouter();
  const [post, setPost] = useState(initialPost);
  const [view, setView] = useState<StudioView>(initialView);
  const [isPhoneWidth, setIsPhoneWidth] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<OpenDialog | null>(
    opensRequest ? { type: "request" } : null,
  );
  const paperRef = useRef<HTMLDivElement>(null);

  const draft = useDraft({ post: initialPost });
  const { content, revision, saveState, leftover, flush, receive, adopt } = draft;
  const preview = useLivePreview({ kind: post.kind, content, initial: initialPreview });
  const postId = post.id;

  const blocks = useMemo(() => splitBlocks({ body: preview.source.body }), [preview.source.body]);
  const comments = useMemo(
    () => locateComments({ comments: post.comments, blocks }),
    [post.comments, blocks],
  );
  const notedBlocks = useMemo(
    () => new Set(comments.flatMap(({ blockIndex }) => (blockIndex === null ? [] : [blockIndex]))),
    [comments],
  );

  const hasUnpublishedChanges =
    post.isPublished && (post.hasUnpublishedChanges || revision !== post.revision);
  const status: PublicationStatus = !post.isPublished
    ? "draft"
    : hasUnpublishedChanges
      ? "changed"
      : "published";

  const reload = useCallback(async () => {
    const result = await callAction({ run: () => getPostAction({ postId }) });
    if (result.ok) {
      setPost(result.value);
      receive(result.value);
    }
    return result;
  }, [postId, receive]);

  // 端末でエージェントが出した改稿案は、この画面へ戻ってきたときに受け取る。
  // 戻る操作で開くと前に描画した内容が渡されるので、開いた直後にも確かめる
  useEffect(() => {
    void reload();
    const refresh = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);

  const adoptLatest = async () => {
    const latest = await reload();
    if (latest.ok) adopt({ revision: latest.value.revision, content: toContent(latest.value) });
  };

  const refreshOnConflict = async ({ failure }: { failure: BlogFailure }): Promise<BlogFailure> => {
    if (failure.code !== "conflict" && failure.code !== "stale") return failure;
    await reload();
    return {
      ...failure,
      error: "原稿が更新されたため、内容を読み直しました。確かめてからもう一度押してください。",
    };
  };

  const changeView = (next: StudioView) => {
    setView(next);
    setIsPicking(false);
    window.scrollTo({ top: 0 });
  };

  const openPublish = async () => {
    const saved = await flush();
    if (saved === null) toast.error(UNSAVED.error);
    else setDialog({ type: "publish", revision: saved });
  };

  const openProposals = async () => {
    if ((await flush()) === null) toast.error(UNSAVED.error);
    else setDialog({ type: "proposals" });
  };

  /** 確認を出している間に別の画面で直された内容を巻き込まないよう、確認を出した時点の版を持たせる。 */
  const openRemoval = async ({ type }: { type: "withdraw" | "delete" }) => {
    setIsSheetOpen(false);
    const saved = await flush();
    if (saved === null) toast.error(UNSAVED.error);
    else if (type === "delete")
      setDialog({ type, revision: saved, needsWithdrawal: post.isPublished });
    else setDialog({ type, revision: saved });
  };

  const closeOnConflict = async ({ failure }: { failure: BlogFailure }) => {
    const refreshed = await refreshOnConflict({ failure });
    if (refreshed.code === "conflict") {
      setDialog(null);
      toast.error(refreshed.error);
    }
    return refreshed;
  };

  const publish = async ({ expectedRevision }: { expectedRevision: number }) => {
    const result = await callAction({
      run: () => publishPostAction({ postId, expectedRevision }),
    });
    if (!result.ok) return closeOnConflict({ failure: result });
    setDialog(null);
    toast.success("公開しました", {
      action: {
        label: "公開ページを見る",
        onClick: () => router.push(`/blog/${result.value.slug}`),
      },
    });
    await reload();
    return result;
  };

  const withdraw = async ({ expectedRevision }: { expectedRevision: number }) => {
    const result = await callAction({
      run: () => withdrawPostAction({ postId, expectedRevision }),
    });
    if (!result.ok) return closeOnConflict({ failure: result });
    setPost((current) => ({ ...current, isPublished: false, hasUnpublishedChanges: false }));
    // 削除から来たときは開いたままにし、続けて削除の確認を見せる
    setDialog((current) =>
      current?.type === "delete"
        ? { type: "delete", revision: result.value.revision, needsWithdrawal: false }
        : null,
    );
    toast("取り下げました");
    await reload();
    return result;
  };

  const remove = async ({
    expectedRevision,
  }: {
    expectedRevision: number;
  }): Promise<BlogResult<null>> => {
    const result = await callAction({
      run: () => deletePostAction({ postId, expectedRevision, expectedPublished: false }),
    });
    // 削除の応答だけが届かずにやり直すと、原稿はもう無い
    if (!result.ok && result.code !== "not-found") {
      return closeOnConflict({
        failure: result.code === "invalid" ? { ...result, code: "conflict" } : result,
      });
    }
    toast("原稿を削除しました");
    router.replace("/lab/blog/manage");
    return { ok: true, value: null };
  };

  const addComment = async ({ blockIndex, body }: { blockIndex: number; body: string }) => {
    const expectedRevision = await flush();
    if (expectedRevision === null) return UNSAVED;
    const result = await callAction({
      run: () => addCommentAction({ postId, expectedRevision, blockIndex, body }),
    });
    if (!result.ok) return refreshOnConflict({ failure: result });
    setPost((current) => ({ ...current, comments: [...current.comments, result.value] }));
    setIsPicking(false);
    return result;
  };

  const setResolved = async ({
    comment,
    resolved,
  }: {
    comment: BlogComment;
    resolved: boolean;
  }) => {
    const result = await callAction({
      run: () => setCommentResolvedAction({ commentId: comment.id, resolved }),
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const resolvedAt = resolved ? new Date().toISOString() : null;
    setPost((current) => ({
      ...current,
      comments: current.comments.map((candidate) =>
        candidate.id === comment.id ? { ...candidate, resolvedAt } : candidate,
      ),
    }));
    if (resolved) {
      toast("メモを解決済みにしました", {
        action: {
          label: "取り消す",
          onClick: () => void setResolved({ comment, resolved: false }),
        },
      });
    }
  };

  const acceptProposal = async ({
    proposal,
    replaceNewerDraft,
  }: {
    proposal: BlogProposal;
    replaceNewerDraft: boolean;
  }): Promise<BlogResult<unknown>> => {
    const result = await callAction({
      run: () =>
        acceptProposalAction({
          proposalId: proposal.id,
          expectedRevision: revision,
          replaceNewerDraft,
        }),
    });
    if (!result.ok) return refreshOnConflict({ failure: result });
    await adoptLatest();
    setDialog(null);
    changeView("preview");
    toast.success("改稿案を下書きに反映しました");
    return result;
  };

  const rejectProposal = async ({ proposal }: { proposal: BlogProposal }) => {
    const result = await callAction({
      run: () => rejectProposalAction({ proposalId: proposal.id }),
    });
    if (!result.ok) return result;
    if (post.proposals.length <= 1) setDialog(null);
    toast("改稿案を見送りました");
    await reload();
    return result;
  };

  const restore = async ({ revisionId }: { revisionId: string }) => {
    const expectedRevision = await flush();
    if (expectedRevision === null) {
      toast.error(UNSAVED.error);
      return;
    }
    const result = await callAction({
      run: () => restoreRevisionAction({ postId, revisionId, expectedRevision }),
    });
    if (!result.ok) {
      toast.error((await refreshOnConflict({ failure: result })).error);
      return;
    }
    await adoptLatest();
    toast.success("選んだ版に戻しました");
  };

  const selectBlock = (blockIndex: number) => setDialog({ type: "comment", blockIndex });

  const jumpToBlock = ({ blockIndex }: { blockIndex: number }) => {
    setIsSheetOpen(false);
    setTimeout(() => {
      paperRef.current
        ?.querySelector(`[data-block="${blockIndex}"]`)
        ?.scrollIntoView({ block: "center" });
    }, 50);
  };

  const openFromRail = (next: OpenDialog) => {
    setIsSheetOpen(false);
    setDialog(next);
  };

  const deleteButton = (
    <Button
      variant="ghost"
      size="lg"
      className="h-11 justify-start px-2 text-destructive hover:bg-destructive/10 hover:text-destructive pointer-fine:h-9"
      onClick={() => void openRemoval({ type: "delete" })}
    >
      <Trash2Icon aria-hidden />
      原稿を削除
    </Button>
  );

  const rail = (
    <div className="space-y-6">
      <Outline toc={preview.toc} onSelect={() => setIsSheetOpen(false)} />
      <section className="space-y-3 border-t pt-5 first:border-t-0 first:pt-0">
        <h2 className="text-sm font-semibold">
          修正メモ<span className="ml-2 tabular-nums">{comments.length}</span>
        </h2>
        <CommentList
          comments={comments}
          onSelect={jumpToBlock}
          onResolve={({ comment }) => void setResolved({ comment, resolved: true })}
        />
        <Button
          variant="outline"
          size="lg"
          className="h-11 w-full"
          onClick={() => openFromRail({ type: "request" })}
        >
          <SendIcon aria-hidden />
          AI への依頼文を作る
        </Button>
      </section>
      <section className="border-t pt-3 *:-mx-2">
        <h2 className="sr-only">出力</h2>
        <a href={`/api/blog/export?post=${postId}`} download className={railLinkClass}>
          <DownloadIcon aria-hidden />
          Markdown を書き出す
        </a>
        {post.isPublished ? (
          <>
            <a href={`/blog/${post.slug}`} target="_blank" rel="noopener" className={railLinkClass}>
              <SquareArrowOutUpRightIcon aria-hidden />
              公開ページを見る
            </a>
            {post.kind === "short" ? (
              <RailButton onClick={() => openFromRail({ type: "expand" })}>
                <NotebookPenIcon aria-hidden />
                記事に広げる
              </RailButton>
            ) : null}
            <RailButton onClick={() => void openRemoval({ type: "withdraw" })}>
              <Undo2Icon aria-hidden />
              取り下げる
            </RailButton>
          </>
        ) : null}
        {post.sourcePostId ? (
          <Link href={`/lab/blog/manage/${post.sourcePostId}`} className={railLinkClass}>
            <FileOutputIcon aria-hidden />
            元の短文を見る
          </Link>
        ) : null}
        {deleteButton}
      </section>
    </div>
  );

  const paper = (
    <PreviewPaper
      kind={post.kind}
      status={status}
      preview={preview}
      isPhoneWidth={view === "preview" && isPhoneWidth}
      notes={view === "preview" ? { notedBlocks, isPicking, onSelect: selectBlock } : undefined}
    />
  );

  const commentedBlock =
    dialog?.type === "comment"
      ? blocks.find((block) => block.index === dialog.blockIndex)
      : undefined;

  return (
    <div className="flex-1 pb-24 lg:pb-8">
      <div className="sticky top-(--site-header-height) z-30 -mx-4 border-y bg-background px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-2 lg:gap-x-4">
          <nav aria-label="表示の切り替え" className="-ml-1.5 flex sm:-ml-3">
            {VIEWS.map(({ view: target, label, icon: Icon }) => (
              <button
                key={target}
                type="button"
                aria-pressed={view === target}
                onClick={() => changeView(target)}
                className={cn(
                  "relative flex h-14 items-center gap-1.5 rounded-sm px-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-3",
                  view === target &&
                    "font-semibold text-foreground after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:bg-primary sm:after:inset-x-3",
                )}
              >
                <Icon aria-hidden className="hidden size-4 sm:block" />
                {label}
              </button>
            ))}
          </nav>
          <div className="order-last basis-full pt-1 pb-2 lg:order-none lg:py-0 lg:ml-auto lg:basis-auto">
            <DraftStatus
              postId={postId}
              saveState={saveState}
              isKeptOnDevice={draft.isKeptOnDevice}
              onRetry={() => void flush()}
            />
          </div>
          {view === "preview" ? (
            <div className="hidden border-l pl-3 lg:flex">
              {[
                { value: false, label: "PC の幅で見る", icon: MonitorIcon },
                { value: true, label: "スマホの幅で見る", icon: SmartphoneIcon },
              ].map(({ value, label, icon: Icon }) => (
                <Button
                  key={label}
                  variant="ghost"
                  size="icon-lg"
                  aria-label={label}
                  title={label}
                  aria-pressed={isPhoneWidth === value}
                  className={cn(
                    "size-11 text-muted-foreground",
                    isPhoneWidth === value && "bg-accent text-primary",
                  )}
                  onClick={() => setIsPhoneWidth(value)}
                >
                  <Icon aria-hidden />
                </Button>
              ))}
            </div>
          ) : null}
          <Button
            size="lg"
            className="ml-auto h-11 px-3 sm:px-4 lg:ml-0"
            disabled={status === "published"}
            onClick={() => void openPublish()}
          >
            {status === "draft" ? "公開" : status === "changed" ? "更新を公開" : "公開中"}
          </Button>
        </div>
      </div>

      <div className="empty:hidden">
        {saveState.type === "conflict" ? (
          <ConflictNotice
            mine={content}
            theirs={saveState.theirs}
            onKeepMine={() => void draft.keepMine()}
            onLoadTheirs={() => {
              adopt({
                revision: saveState.theirs.revision,
                content: toContent(saveState.theirs),
              });
              void reload();
            }}
          />
        ) : null}
        {post.proposals.length > 0 ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-x-3 border-b py-3"
          >
            <p className="font-semibold">改稿案が {post.proposals.length} 件届いています</p>
            <Button
              variant="outline"
              size="lg"
              className="h-11"
              onClick={() => void openProposals()}
            >
              差分を見る
            </Button>
          </div>
        ) : null}
        {leftover && saveState.type !== "conflict" ? (
          <LeftoverNotice
            key={leftover.key}
            current={content}
            leftover={leftover.value.content}
            onDiscard={() => draft.discardLeftover(leftover)}
            onRestore={() => draft.restoreLeftover(leftover)}
          />
        ) : null}
        {draft.wasRestored && saveState.type !== "conflict" ? (
          <p role="status" className="border-b py-3 text-sm text-muted-foreground">
            この端末に残っていた書きかけを戻しました。
          </p>
        ) : null}
      </div>

      {view === "preview" ? (
        <div className="mt-6 lg:mt-10 lg:grid lg:grid-cols-[15rem_minmax(0,43.5rem)] lg:gap-12 lg:pr-12">
          <aside
            aria-label="原稿の情報"
            className="-mx-2 hidden max-h-[calc(100dvh-9rem)] self-start px-2 overflow-y-auto pb-4 lg:sticky lg:top-34 lg:block"
          >
            {rail}
          </aside>
          <div ref={paperRef} className="min-w-0 [&_:is(h2,h3)]:scroll-mt-36">
            {paper}
          </div>
        </div>
      ) : null}
      {view === "changes" ? (
        <div className="mt-6 lg:mt-10">
          <ChangesView
            postId={postId}
            isPublished={post.isPublished}
            draft={content}
            revision={revision}
            onRestore={restore}
          />
        </div>
      ) : null}
      {/* カーソル位置と「元に戻す」の履歴を保つため、隠すだけで外さない */}
      <div
        hidden={view !== "edit"}
        className={cn("mt-6 gap-10", view === "edit" && "lg:grid lg:grid-cols-2")}
      >
        <Editor
          tagSuggestions={tagSuggestions}
          post={post}
          draft={draft}
          products={products}
          onSlugChanged={(slug) => setPost((current) => ({ ...current, slug }))}
        />
        {view === "edit" ? (
          <div className="hidden min-w-0 border-l pl-10 lg:block">{paper}</div>
        ) : null}
      </div>
      {view === "edit" ? <div className="mt-8 border-t pt-3 *:-mx-2">{deleteButton}</div> : null}

      {view === "preview" ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t bg-background px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] max-[22.5rem]:[&_svg]:hidden lg:hidden">
          <Button
            variant="ghost"
            aria-pressed={isPicking}
            className={cn("h-11 px-2", isPicking && "bg-accent text-primary")}
            onClick={() => setIsPicking((current) => !current)}
          >
            <MessageSquarePlusIcon aria-hidden />
            {isPicking ? "段落を選ぶ" : "段落にメモ"}
          </Button>
          <Button variant="ghost" className="h-11 px-2" onClick={() => setIsSheetOpen(true)}>
            <ListIcon aria-hidden />
            目次とメモ
            {comments.length > 0 ? <span className="tabular-nums">{comments.length}</span> : null}
          </Button>
          <Button
            variant="ghost"
            className="h-11 px-2"
            onClick={() => setDialog({ type: "request" })}
          >
            <SendIcon aria-hidden />
            AI に渡す
          </Button>
        </div>
      ) : null}
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          className={cn(
            "site max-h-[80dvh] overflow-y-auto [&>button]:top-2 [&>button]:right-2 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center rounded-t-lg p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]",
            siteFontVariables,
          )}
        >
          <SheetTitle className="sr-only">目次とメモ</SheetTitle>
          {rail}
        </SheetContent>
      </Sheet>

      {dialog?.type === "comment" && commentedBlock ? (
        <CommentDialog
          quote={commentedBlock.source}
          existing={comments
            .filter(({ blockIndex }) => blockIndex === dialog.blockIndex)
            .map(({ comment }) => comment)}
          onClose={() => setDialog(null)}
          onAdd={({ body }) => addComment({ blockIndex: dialog.blockIndex, body })}
          onResolve={({ comment }) => void setResolved({ comment, resolved: true })}
        />
      ) : null}
      {dialog?.type === "request" ? (
        <AgentRequestDialog
          request={buildAgentRequest({
            postId,
            kind: post.kind,
            title: content.title,
            comments: comments.map(({ comment }) => comment),
          })}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === "proposals" && post.proposals.length > 0 ? (
        <ProposalDialog
          proposals={post.proposals}
          draft={content}
          revision={revision}
          onClose={() => setDialog(null)}
          onAccept={acceptProposal}
          onReject={rejectProposal}
        />
      ) : null}
      {dialog?.type === "publish" ? (
        <PublishDialog
          post={post}
          content={content}
          openCommentCount={comments.length}
          onClose={() => setDialog(null)}
          onPublish={() => publish({ expectedRevision: dialog.revision })}
        />
      ) : null}
      {dialog?.type === "withdraw" ? (
        <ConfirmDialog
          title="取り下げますか"
          message="公開ページと一覧から消えます。原稿は残り、あとで公開し直せます。"
          confirmLabel="取り下げる"
          onClose={() => setDialog(null)}
          onConfirm={() => withdraw({ expectedRevision: dialog.revision })}
        />
      ) : null}
      {dialog?.type === "delete" && dialog.needsWithdrawal ? (
        <ConfirmDialog
          title="先に取り下げてください"
          message="公開中の原稿は削除できません。取り下げると公開ページと一覧から消え、続けて削除の確認に進みます。"
          confirmLabel="取り下げて次へ"
          onClose={() => setDialog(null)}
          onConfirm={() => withdraw({ expectedRevision: dialog.revision })}
        />
      ) : null}
      {dialog?.type === "delete" && !dialog.needsWithdrawal ? (
        <ConfirmDialog
          title="原稿を完全に削除しますか"
          message="原稿、履歴、メモ、改稿案がすべて消えます。元には戻せません。"
          confirmLabel="完全に削除"
          onClose={() => setDialog(null)}
          onConfirm={() => remove({ expectedRevision: dialog.revision })}
        />
      ) : null}
      {dialog?.type === "expand" ? (
        <ExpandShortDialog postId={postId} onClose={() => setDialog(null)} />
      ) : null}
      <LeaveGuard
        isUnsaved={saveState.type !== "saved"}
        isKeptOnDevice={draft.isKeptOnDevice}
        onSave={async () => (await flush()) !== null}
      />
    </div>
  );
}
