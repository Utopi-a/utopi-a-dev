"use client";

import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type { BlogContent, BlogPostKind } from "@/features/blog/model";
import { callAction } from "../call-action";
import { isSameContent } from "../draft/is-same-content";
import type { RenderedPreview } from "./render-preview";
import { renderPreviewAction } from "./render-preview-action";

const PREVIEW_DELAY_MS = 600;

/** 編集中の内容をサーバーで描画し直す。Server Action は 1 件ずつ順に動くので、保存を待たせないよう重ねて送らない。 */
export function useLivePreview({
  kind,
  content,
  initial,
}: {
  kind: BlogPostKind;
  content: BlogContent;
  initial: RenderedPreview;
}) {
  const [preview, setPreview] = useState({ rendered: initial, source: content });
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const isRunningRef = useRef(false);
  const isCurrent = isSameContent({ a: preview.source, b: content });

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt は、終わった描画の間に進んだ入力と、再試行の合図
  useEffect(() => {
    if (isCurrent) {
      setError(null);
      return;
    }
    const timer = setTimeout(async () => {
      if (isRunningRef.current) return;
      isRunningRef.current = true;
      const result = await callAction({ run: () => renderPreviewAction({ kind, content }) });
      isRunningRef.current = false;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      startTransition(() => {
        setPreview({ rendered: result.value, source: content });
        setError(null);
        setAttempt((current) => current + 1);
      });
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [kind, content, isCurrent, attempt]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  return { ...preview.rendered, source: preview.source, isCurrent, error, retry };
}

export type LivePreview = ReturnType<typeof useLivePreview>;
