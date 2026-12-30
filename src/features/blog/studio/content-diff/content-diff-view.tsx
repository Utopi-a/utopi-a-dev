import { cn } from "@/lib/cn";
import type { ContentDiff } from "./content-diff";

function DiffText({ type, text }: { type: "removed" | "added"; text: string }) {
  const Tag = type === "removed" ? "del" : "ins";
  return (
    <Tag
      className={cn(
        "grid grid-cols-[1.25rem_minmax(0,1fr)] rounded-md py-2.5 pr-3 pl-2 text-[0.9375rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]",
        type === "removed"
          ? "bg-destructive/10 decoration-destructive/60 dark:bg-destructive/15"
          : "bg-emerald-600/12 no-underline dark:bg-emerald-400/12",
      )}
    >
      <span aria-hidden className="inline-block font-bold no-underline select-none">
        {type === "removed" ? "−" : "+"}
      </span>
      <span>
        <span className="sr-only">{type === "removed" ? "削除: " : "追加: "}</span>
        {text}
      </span>
    </Tag>
  );
}

function DiffField({
  label,
  removed,
  added,
}: {
  label: string;
  removed: string[];
  added: string[];
}) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold text-muted-foreground">{label}</h3>
      {removed.filter(Boolean).map((text) => (
        <DiffText key={text} type="removed" text={text} />
      ))}
      {added.filter(Boolean).map((text) => (
        <DiffText key={text} type="added" text={text} />
      ))}
    </section>
  );
}

export function ContentDiffView({ diff, sameText }: { diff: ContentDiff; sameText: string }) {
  if (diff.isSame) return <p className="text-muted-foreground">{sameText}</p>;
  const hasBodyChange = diff.body.some((change) => change.type === "changed");
  return (
    <div className="space-y-6">
      {diff.title ? (
        <DiffField label="題名" removed={[diff.title.before]} added={[diff.title.after]} />
      ) : null}
      {diff.excerpt ? (
        <DiffField label="概要" removed={[diff.excerpt.before]} added={[diff.excerpt.after]} />
      ) : null}
      {diff.tags ? (
        <DiffField label="タグ" removed={diff.tags.removed} added={diff.tags.added} />
      ) : null}
      {hasBodyChange ? (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-muted-foreground">本文</h3>
          {diff.body.map((change, index) =>
            change.type === "unchanged" ? (
              <p
                // biome-ignore lint/suspicious/noArrayIndexKey: 差分は作り直すたびに全体が入れ替わり、並べ替えない
                key={index}
                className="flex items-center gap-3 text-xs text-muted-foreground after:h-px after:flex-1 after:bg-border"
              >
                変更のない {change.count} 段落
              </p>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: 同上
              <div key={index} className="space-y-1.5">
                {change.removed.map((text, line) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文の段落が並ぶことがある
                  <DiffText key={line} type="removed" text={text} />
                ))}
                {change.added.map((text, line) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同上
                  <DiffText key={line} type="added" text={text} />
                ))}
              </div>
            ),
          )}
        </section>
      ) : null}
      {diff.hasOnlyBlankLineChanges ? (
        <p className="text-muted-foreground">本文は、空行や行末の空白だけが変わっています。</p>
      ) : null}
    </div>
  );
}
