import { diffArrays } from "diff";
import type { BlogContent } from "@/features/blog/model";

export type BodyChange =
  | { type: "unchanged"; count: number }
  | { type: "changed"; removed: string[]; added: string[] };

export type ContentDiff = {
  title: { before: string; after: string } | null;
  excerpt: { before: string; after: string } | null;
  tags: { removed: string[]; added: string[] } | null;
  body: BodyChange[];
  hasOnlyBlankLineChanges: boolean;
  isSame: boolean;
};

// 承認前の差分から何も落とさず、箇条書きなど長いブロックの一部だけの変更も見分けられるよう、構文によらず空行で分ける
function splitParagraphs({ body }: { body: string }) {
  return body
    .replaceAll("\r\n", "\n")
    .split(/\n(?:[ \t]*\n)+/)
    .map((paragraph) => paragraph.replace(/^\n+|\s+$/g, ""))
    .filter(Boolean);
}

function diffText({ before, after }: { before: string; after: string }) {
  return before.trim() === after.trim() ? null : { before, after };
}

function diffBody({ before, after }: { before: string; after: string }): BodyChange[] {
  const changes: BodyChange[] = [];
  for (const part of diffArrays(
    splitParagraphs({ body: before }),
    splitParagraphs({ body: after }),
  )) {
    if (!part.added && !part.removed) {
      changes.push({ type: "unchanged", count: part.value.length });
      continue;
    }
    let last = changes.at(-1);
    if (last?.type !== "changed") {
      last = { type: "changed", removed: [], added: [] };
      changes.push(last);
    }
    (part.added ? last.added : last.removed).push(...part.value);
  }
  return changes;
}

export function diffContent({
  before,
  after,
}: {
  before: BlogContent;
  after: BlogContent;
}): ContentDiff {
  const title = diffText({ before: before.title, after: after.title });
  const excerpt = diffText({ before: before.excerpt, after: after.excerpt });
  const removedTags = before.tags.filter((tag) => !after.tags.includes(tag));
  const addedTags = after.tags.filter((tag) => !before.tags.includes(tag));
  const tags =
    removedTags.length > 0 || addedTags.length > 0
      ? { removed: removedTags, added: addedTags }
      : null;
  const body = diffBody({ before: before.body, after: after.body });
  const hasBodyChange = body.some((change) => change.type === "changed");
  const hasOnlyBlankLineChanges = !hasBodyChange && before.body !== after.body;
  return {
    title,
    excerpt,
    tags,
    body,
    hasOnlyBlankLineChanges,
    isSame: !title && !excerpt && !tags && !hasBodyChange && !hasOnlyBlankLineChanges,
  };
}
