"use client";

import { type MouseEvent, useEffect, useState } from "react";

const messages = { idle: "", copied: "コピーしました", failed: "コピーできませんでした" };

export function CopyCodeButton() {
  const [status, setStatus] = useState<keyof typeof messages>("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 3_000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    // 本文を props で渡すと、同じコードを HTML と二重に配ることになる
    const code = event.currentTarget.closest(".blog-code")?.querySelector("pre")?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <span className="blog-code-copy">
      <span role="status">{messages[status]}</span>
      <button type="button" onClick={copy}>
        コピー
      </button>
    </span>
  );
}
