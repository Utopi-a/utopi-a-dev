"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlogContent } from "@/features/blog/model";
import { diffContent } from "../content-diff/content-diff";
import { ContentDiffView } from "../content-diff/content-diff-view";
import { StudioDialog } from "../studio-dialog";

/** 復元しなかった別のタブの書きかけ。編集中の内容を勝手に入れ替えず、押されてから差分を開く。 */
export function LeftoverNotice({
  current,
  leftover,
  onDiscard,
  onRestore,
}: {
  current: BlogContent;
  leftover: BlogContent;
  onDiscard: () => void;
  onRestore: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"
    >
      <p>この端末に、保存していない別の書きかけが残っています。</p>
      <Button variant="outline" size="lg" className="h-11" onClick={() => setIsOpen(true)}>
        差分を見て選ぶ
      </Button>
      <StudioDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        title="どちらの内容を残しますか"
        description="削除は今の内容だけにある文、追加は残っている書きかけだけにある文です。"
        className="sm:max-w-3xl"
        footer={
          <>
            <Button variant="outline" size="lg" onClick={onDiscard}>
              書きかけを捨てる
            </Button>
            <Button size="lg" onClick={onRestore}>
              書きかけに置き換える
            </Button>
          </>
        }
      >
        <ContentDiffView
          diff={diffContent({ before: current, after: leftover })}
          sameText="内容は同じです。"
        />
      </StudioDialog>
    </div>
  );
}
