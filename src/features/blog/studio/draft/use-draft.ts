"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getPostAction, saveDraftAction } from "@/features/blog/actions";
import type { BlogContent, BlogPostDetail } from "@/features/blog/model";
import { callAction } from "../call-action";
import {
  createDeviceCopyKey,
  listDeviceCopies,
  removeDeviceCopy,
  removeReadCopy,
  takeOverCopy,
  writeDeviceCopy,
} from "../device-copies";
import { isSameContent } from "./is-same-content";
import { type LocalDraftCopy, localDraftPrefix, localDraftSchema } from "./local-draft";

const AUTOSAVE_DELAY_MS = 1500;

export type SaveState =
  | { type: "saved" }
  | { type: "pending" }
  | { type: "saving" }
  | { type: "failed"; error: string; needsLogin: boolean }
  | { type: "conflict"; theirs: BlogPostDetail };

export function toContent({ title, excerpt, body, tags }: BlogContent): BlogContent {
  return { title, excerpt, body, tags };
}

/** 編集中の下書き。サーバーにある版（base）と画面の内容を分けて持ち、base に続く保存だけを送る。 */
export function useDraft({ post }: { post: BlogPostDetail }) {
  const postId = post.id;
  const [content, setContent] = useState<BlogContent>(() => toContent(post));
  const [revision, setRevision] = useState(post.revision);
  const [saveState, setSaveState] = useState<SaveState>({ type: "saved" });
  const [isKeptOnDevice, setIsKeptOnDevice] = useState(true);
  const [wasRestored, setWasRestored] = useState(false);
  const [copyKey] = useState(() => createDeviceCopyKey({ prefix: localDraftPrefix({ postId }) }));
  const [leftovers, setLeftovers] = useState<LocalDraftCopy[]>([]);

  const contentRef = useRef(content);
  const baseRef = useRef({ revision: post.revision, content });
  const lastSentRef = useRef<BlogContent | null>(null);
  const conflictRef = useRef(false);
  const composingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const runningRef = useRef<Promise<boolean> | null>(null);

  const isDirty = useCallback(
    () => !isSameContent({ a: contentRef.current, b: baseRef.current.content }),
    [],
  );

  const keepOnDevice = useCallback(() => {
    setIsKeptOnDevice(
      writeDeviceCopy({
        key: copyKey,
        value: { baseRevision: baseRef.current.revision, content: contentRef.current },
      }),
    );
  }, [copyKey]);

  const adopt = useCallback(
    (next: { revision: number; content: BlogContent }) => {
      clearTimeout(timerRef.current);
      baseRef.current = next;
      contentRef.current = next.content;
      conflictRef.current = false;
      setContent(next.content);
      setRevision(next.revision);
      setSaveState({ type: "saved" });
      removeDeviceCopy({ key: copyKey });
    },
    [copyKey],
  );

  const setBase = useCallback((next: { revision: number; content: BlogContent }) => {
    baseRef.current = next;
    setRevision(next.revision);
  }, []);

  const showConflict = useCallback((theirs: BlogPostDetail) => {
    conflictRef.current = true;
    setSaveState({ type: "conflict", theirs });
  }, []);

  const send = useCallback(async (): Promise<boolean> => {
    const sent = contentRef.current;
    const previousSent = lastSentRef.current;
    lastSentRef.current = sent;
    setSaveState({ type: "saving" });

    const result = await callAction({
      run: () =>
        saveDraftAction({ postId, expectedRevision: baseRef.current.revision, content: sent }),
    });
    if (result.ok) {
      setBase({ revision: result.value.revision, content: sent });
      if (isDirty()) {
        keepOnDevice();
        setSaveState({ type: "pending" });
      } else {
        removeDeviceCopy({ key: copyKey });
        setSaveState({ type: "saved" });
      }
      return true;
    }

    let failure = result;
    if (result.code === "conflict") {
      const latest = await callAction({ run: () => getPostAction({ postId }) });
      if (latest.ok) {
        const theirs = toContent(latest.value);
        // 前の保存がサーバーに届いて応答だけ失われると、自分の保存と衝突したように見える
        const isOwnSave = [sent, previousSent].some(
          (own) => own !== null && isSameContent({ a: own, b: theirs }),
        );
        if (!isOwnSave) {
          showConflict(latest.value);
          return false;
        }
        setBase({ revision: latest.value.revision, content: theirs });
        if (!isDirty()) {
          removeDeviceCopy({ key: copyKey });
          setSaveState({ type: "saved" });
          return true;
        }
        return send();
      }
      failure = latest;
    }
    setSaveState({
      type: "failed",
      error: failure.error,
      needsLogin: failure.code === "unauthenticated",
    });
    return false;
  }, [postId, copyKey, isDirty, keepOnDevice, setBase, showConflict]);

  const sendOnce = useCallback(async () => {
    clearTimeout(timerRef.current);
    if (runningRef.current) return runningRef.current;
    const running = send().finally(() => {
      runningRef.current = null;
    });
    runningRef.current = running;
    return running;
  }, [send]);

  const schedule = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      if (composingRef.current || conflictRef.current || !isDirty()) return;
      const wasRunning = runningRef.current !== null;
      const isSaved = await sendOnce();
      // 送信中の入力は、その送信に含まれていない
      if (isSaved && (wasRunning || isDirty())) schedule();
    }, AUTOSAVE_DELAY_MS);
  }, [isDirty, sendOnce]);

  const change = useCallback(
    (patch: Partial<BlogContent>) => {
      contentRef.current = { ...contentRef.current, ...patch };
      setContent(contentRef.current);
      keepOnDevice();
      if (conflictRef.current) return;
      if (!runningRef.current) setSaveState({ type: isDirty() ? "pending" : "saved" });
      if (!isDirty() && !runningRef.current) {
        clearTimeout(timerRef.current);
        removeDeviceCopy({ key: copyKey });
        return;
      }
      schedule();
    },
    [copyKey, isDirty, keepOnDevice, schedule],
  );

  /** 未保存の入力を送り終え、画面の内容と一致する版の番号を返す。保存できなければ null。 */
  const flush = useCallback(async (): Promise<number | null> => {
    while (runningRef.current || isDirty()) {
      if (conflictRef.current || composingRef.current) return null;
      if (!(await sendOnce())) return null;
    }
    return conflictRef.current ? null : baseRef.current.revision;
  }, [isDirty, sendOnce]);

  const keepMine = useCallback(async () => {
    if (saveState.type !== "conflict") return null;
    setBase({ revision: saveState.theirs.revision, content: toContent(saveState.theirs) });
    conflictRef.current = false;
    keepOnDevice();
    return flush();
  }, [saveState, setBase, keepOnDevice, flush]);

  /** 読み直した記事を取り込む。未保存の入力があれば触らず、次の保存で競合として扱う。 */
  const receive = useCallback(
    (latest: BlogPostDetail) => {
      if (latest.revision <= baseRef.current.revision) return;
      if (runningRef.current || isDirty()) return;
      adopt({ revision: latest.revision, content: toContent(latest) });
    },
    [adopt, isDirty],
  );

  const handleCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);
  const handleCompositionEnd = useCallback(() => {
    composingRef.current = false;
    if (isDirty() && !conflictRef.current) schedule();
  }, [isDirty, schedule]);

  const dropLeftover = useCallback((copy: LocalDraftCopy) => {
    setLeftovers((current) => current.filter(({ key }) => key !== copy.key));
  }, []);
  const discardLeftover = useCallback(
    (copy: LocalDraftCopy) => {
      removeReadCopy({ copy });
      dropLeftover(copy);
    },
    [dropLeftover],
  );
  const restoreLeftover = useCallback(
    (copy: LocalDraftCopy) => {
      takeOverCopy({ copy, key: copyKey });
      change(copy.value.content);
      dropLeftover(copy);
    },
    [copyKey, change, dropLeftover],
  );

  const initialPostRef = useRef(post);
  const hasLoadedCopiesRef = useRef(false);
  useEffect(() => {
    // 開発時の StrictMode は 2 度呼ぶ。2 度目に残りの控えを引き取ると、戻したばかりの内容を上書きする
    if (hasLoadedCopiesRef.current) return;
    hasLoadedCopiesRef.current = true;
    const initial = initialPostRef.current;
    const copies = listDeviceCopies({
      prefix: localDraftPrefix({ postId }),
      schema: localDraftSchema,
    });
    const unsaved = copies.filter((copy) => {
      const isSaved = isSameContent({ a: copy.value.content, b: toContent(initial) });
      if (isSaved) removeReadCopy({ copy });
      return !isSaved;
    });
    const [newest, ...older] = unsaved;
    if (!newest) return;
    takeOverCopy({ copy: newest, key: copyKey });
    setLeftovers(older);
    const { baseRevision, content: kept } = newest.value;
    contentRef.current = kept;
    setContent(kept);
    setWasRestored(true);
    if (baseRevision === initial.revision) {
      setSaveState({ type: "pending" });
      schedule();
    } else {
      showConflict(initial);
    }
  }, [postId, copyKey, schedule, showConflict]);

  useEffect(() => {
    const retry = () => {
      if (isDirty() && !conflictRef.current) schedule();
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [isDirty, schedule]);

  // 戻る操作は止められないので、離れる時点の内容を送っておく。送れなくても端末には残っている
  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
      if (isDirty() && !conflictRef.current) void sendOnce();
    },
    [isDirty, sendOnce],
  );

  return {
    content,
    revision,
    saveState,
    isKeptOnDevice,
    wasRestored,
    leftover: leftovers.at(0),
    discardLeftover,
    restoreLeftover,
    change,
    flush,
    adopt,
    receive,
    keepMine,
    handleCompositionStart,
    handleCompositionEnd,
  };
}

export type Draft = ReturnType<typeof useDraft>;
