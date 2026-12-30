import type { BlogComment } from "@/features/blog/model";

export type LocatedComment = {
  comment: BlogComment;
  /** 今の本文での段落。記事全体へのメモと、元の段落が見つからないメモは null */
  blockIndex: number | null;
  isMissing: boolean;
};

/** 本文が変わると番号がずれるので、元の段落と同じ文を探し直す。同じ文が複数あれば元の位置に近いものを選ぶ。 */
export function locateComments({
  comments,
  blocks,
}: {
  comments: BlogComment[];
  blocks: ReadonlyArray<{ index: number; source: string }>;
}): LocatedComment[] {
  return comments
    .filter((comment) => comment.resolvedAt === null)
    .map((comment) => {
      const original = comment.blockIndex;
      if (original === null) return { comment, blockIndex: null, isMissing: false };
      const quote = comment.quote.trim();
      const [nearest] = blocks
        .filter((block) => block.source.trim() === quote)
        .sort((a, b) => Math.abs(a.index - original) - Math.abs(b.index - original));
      return { comment, blockIndex: nearest?.index ?? null, isMissing: !nearest };
    });
}
