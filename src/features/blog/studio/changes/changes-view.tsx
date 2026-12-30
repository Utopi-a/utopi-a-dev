"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getPublishedContentAction,
  getRevisionContentAction,
  listRevisionsAction,
} from "@/features/blog/actions";
import type { BlogContent, BlogResult, BlogRevisionSummary } from "@/features/blog/model";
import { cn } from "@/lib/cn";
import { callAction } from "../call-action";
import { diffContent } from "../content-diff/content-diff";
import { ContentDiffView } from "../content-diff/content-diff-view";
import { formatTokyoDateTime } from "../format-tokyo-date-time";

const ORIGIN_LABELS: Record<BlogRevisionSummary["origin"], string> = {
  owner: "自分の編集",
  agent: "エージェントの下書き",
  proposal: "改稿案を反映",
  restore: "過去の版を復元",
};

const PUBLISHED = "published";

type Loaded<T> =
  | { type: "loading" }
  | { type: "ready"; value: T }
  | { type: "failed"; error: string };

function toLoaded<T>({ result }: { result: BlogResult<T> }): Loaded<T> {
  return result.ok
    ? { type: "ready", value: result.value }
    : { type: "failed", error: result.error };
}

export function ChangesView({
  postId,
  isPublished,
  draft,
  revision,
  onRestore,
}: {
  postId: string;
  isPublished: boolean;
  draft: BlogContent;
  revision: number;
  onRestore: (options: { revisionId: string }) => Promise<void>;
}) {
  const [history, setHistory] = useState<Loaded<BlogRevisionSummary[]>>({ type: "loading" });
  const [selected, setSelected] = useState<string | null>(isPublished ? PUBLISHED : null);
  const [before, setBefore] = useState<Loaded<BlogContent | null>>({ type: "loading" });
  const [isRestoring, setIsRestoring] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 保存や復元で版が増えたら履歴を読み直す
  const loadHistory = useCallback(async () => {
    const result = await callAction({ run: () => listRevisionsAction({ postId }) });
    setHistory(toLoaded({ result }));
  }, [postId, revision]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const past =
    history.type === "ready"
      ? history.value
          .filter((entry) => entry.number !== revision)
          .sort((a, b) => b.number - a.number)
      : [];
  // 公開前は、1 つ前の版との差分を最初に出す
  const target = selected ?? past[0]?.id ?? null;

  const loadBefore = useCallback(async () => {
    if (!target) return;
    setBefore({ type: "loading" });
    const result =
      target === PUBLISHED
        ? await callAction({ run: () => getPublishedContentAction({ postId }) })
        : await callAction({
            run: () => getRevisionContentAction({ postId, revisionId: target }),
          });
    setBefore(toLoaded<BlogContent | null>({ result }));
  }, [postId, target]);

  useEffect(() => {
    void loadBefore();
  }, [loadBefore]);

  const entries = [
    ...(isPublished ? [{ id: PUBLISHED, label: "公開中の版", detail: null }] : []),
    ...past.map((entry) => ({
      id: entry.id,
      label: formatTokyoDateTime({ iso: entry.createdAt }),
      detail: `${ORIGIN_LABELS[entry.origin]}${entry.isPublished ? "、公開中" : ""}`,
    })),
  ];

  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,43.5rem)] lg:gap-12">
      <nav aria-label="比べる版" className="min-w-0 lg:sticky lg:top-36 lg:self-start">
        <h2 className="mb-2 text-sm font-semibold">比べる版</h2>
        {history.type === "failed" ? (
          <p role="alert" className="text-sm text-destructive">
            {history.error}
          </p>
        ) : null}
        <ul className="max-h-48 space-y-0.5 overflow-y-auto lg:max-h-[calc(100dvh-12rem)]">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                aria-pressed={entry.id === target}
                onClick={() => setSelected(entry.id)}
                className={cn(
                  "min-h-11 w-full rounded-md px-3 py-2 text-left text-sm leading-snug outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                  entry.id === target && "bg-accent font-semibold text-primary",
                )}
              >
                {entry.label}
                {entry.detail ? (
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {entry.detail}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section aria-label="変更点" className="min-w-0" aria-busy={before.type === "loading"}>
        <div className="mb-5 flex min-h-11 flex-wrap items-center justify-between gap-3">
          <h2 className="site-heading">
            {target === PUBLISHED ? "公開中の版から変えた箇所" : "選んだ版から変えた箇所"}
          </h2>
          {target && target !== PUBLISHED && before.type === "ready" ? (
            <Button
              variant="outline"
              size="lg"
              className="h-11"
              disabled={isRestoring}
              onClick={async () => {
                setIsRestoring(true);
                await onRestore({ revisionId: target });
                setIsRestoring(false);
              }}
            >
              この版に戻す
            </Button>
          ) : null}
        </div>
        {history.type === "ready" && target === null ? <p>まだ前の版がありません。</p> : null}
        {target && before.type === "loading" ? (
          <p className="text-muted-foreground">読み込んでいます…</p>
        ) : null}
        {before.type === "failed" ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-destructive">{before.error}</p>
            <Button variant="outline" className="h-11" onClick={() => void loadBefore()}>
              もう一度読み込む
            </Button>
          </div>
        ) : null}
        {before.type === "ready" && before.value ? (
          <ContentDiffView
            diff={diffContent({ before: before.value, after: draft })}
            sameText="今の下書きと同じ内容です。"
          />
        ) : null}
        {before.type === "ready" && !before.value ? <p>公開中の版はありません。</p> : null}
      </section>
    </div>
  );
}
