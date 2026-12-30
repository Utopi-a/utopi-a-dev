"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlogContent, BlogPostDetail } from "@/features/blog/model";
import { diffContent } from "../content-diff/content-diff";
import { ContentDiffView } from "../content-diff/content-diff-view";
import { StudioDialog } from "../studio-dialog";

/** 入力の途中で画面を奪わないよう、差分は押されてから開く。 */
export function ConflictNotice({
  mine,
  theirs,
  onKeepMine,
  onLoadTheirs,
}: {
  mine: BlogContent;
  theirs: BlogPostDetail;
  onKeepMine: () => void;
  onLoadTheirs: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-destructive/40 py-3 text-sm"
    >
      <p className="font-medium text-destructive">
        この原稿は別の場所で更新されました。自分の内容はまだ保存していません。
      </p>
      <Button variant="outline" size="lg" className="h-11" onClick={() => setIsOpen(true)}>
        差分を見て選ぶ
      </Button>
      <StudioDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        title="どちらの内容を残しますか"
        description="削除は新しい内容だけにある文、追加は自分の内容だけにある文です。"
        className="sm:max-w-3xl"
        footer={
          <>
            <Button variant="outline" size="lg" onClick={onLoadTheirs}>
              新しい内容を読み込む
            </Button>
            <Button size="lg" onClick={onKeepMine}>
              自分の内容で保存
            </Button>
          </>
        }
      >
        <ContentDiffView
          diff={diffContent({ before: theirs, after: mine })}
          sameText="内容は同じです。"
        />
      </StudioDialog>
    </div>
  );
}
