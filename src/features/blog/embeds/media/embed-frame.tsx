"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type SelfSizedProvider = "x" | "instagram";

export type EmbedFrameSource = {
  title: string;
  src: string;
  /** ダークテーマで代わりに読み込む URL。size が "x" か "instagram" のときだけ使う */
  darkSrc?: string;
  /** 数値は高さ（px）。"x" と "instagram" は、埋め込んだ側が知らせる高さに合わせる */
  size: "landscape" | "portrait" | SelfSizedProvider | number;
};

const heightReports: Record<
  SelfSizedProvider,
  { origin: string; readHeight: (data: unknown) => unknown }
> = {
  x: {
    origin: "https://platform.twitter.com",
    readHeight: (data) => {
      const call = (data as { "twttr.embed"?: { method?: unknown; params?: unknown } } | null)?.[
        "twttr.embed"
      ];
      if (call?.method !== "twttr.private.resize" || !Array.isArray(call.params)) return null;
      return call.params[0]?.height;
    },
  },
  instagram: {
    origin: "https://www.instagram.com",
    readHeight: (data) => {
      if (typeof data !== "string") return null;
      try {
        const message = JSON.parse(data);
        return message?.type === "MEASURE" ? message.details?.height : null;
      } catch {
        return null;
      }
    },
  },
};
const maxReportedHeight = 3000;

function isSelfSized(size: EmbedFrameSource["size"]): size is SelfSizedProvider {
  return size === "x" || size === "instagram";
}

const subscribeNothing = () => () => {};

export function EmbedFrame({
  title,
  src,
  darkSrc,
  size,
  preview,
}: EmbedFrameSource & { preview: boolean }) {
  const [isRequested, setIsRequested] = useState(!preview);
  const [reportedHeight, setReportedHeight] = useState<number | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const isHydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!isSelfSized(size)) return;
    const { origin, readHeight } = heightReports[size];
    function resize({ source, origin: sender, data }: MessageEvent) {
      if (sender !== origin || !source || source !== frameRef.current?.contentWindow) return;
      const height = readHeight(data);
      if (typeof height !== "number" || !(height > 0)) return;
      setReportedHeight(Math.min(Math.ceil(height), maxReportedHeight));
    }
    window.addEventListener("message", resize);
    return () => window.removeEventListener("message", resize);
  }, [size]);

  const height = typeof size === "number" ? size : (reportedHeight ?? undefined);

  if (!isRequested) {
    return (
      <button
        type="button"
        className="blog-embed-frame"
        style={{ height }}
        onClick={() => setIsRequested(true)}
      >
        {title}を表示
      </button>
    );
  }
  // 高さの通知は 1 度しか届かないことがあるので、受け取れるようになってから iframe を作る
  if (isSelfSized(size) && !isHydrated) return <div className="blog-embed-frame" />;

  const themedSrc = darkSrc && resolvedTheme === "dark" ? darkSrc : src;
  return (
    <iframe
      // src だけを書き換えると、ブラウザの「戻る」に余分な履歴が残る
      key={themedSrc}
      ref={frameRef}
      src={themedSrc}
      title={title}
      className="blog-embed-frame"
      style={{ height }}
      loading="lazy"
      allowFullScreen
      allow="encrypted-media; fullscreen; picture-in-picture; clipboard-write; web-share"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-storage-access-by-user-activation"
      // YouTube は参照元のないページでの再生を拒む
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
