"use client";

import {
  BoldIcon,
  ChevronDownIcon,
  CodeIcon,
  Heading2Icon,
  ItalicIcon,
  Link2Icon,
  ListIcon,
  TableIcon,
} from "lucide-react";
import { lazy, type RefObject, Suspense, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatMarkdown } from "./markdown-format";
import { applyEdit, type Edit, readSelection, type Selection, shortcuts } from "./markdown-input";

const MarkdownDialog = lazy(() => import("./markdown-dialog"));

const buttons = [
  ["h2", "見出し 2", Heading2Icon, ""],
  ["bold", "太字", BoldIcon, ""],
  ["italic", "斜体", ItalicIcon, "hidden @[21rem]:inline-flex"],
  ["link", "リンク", Link2Icon, ""],
  ["bullet", "箇条書き", ListIcon, "hidden @[19rem]:inline-flex"],
  ["code", "コード", CodeIcon, "hidden @[24rem]:inline-flex"],
  ["table", "表", TableIcon, "hidden @[27rem]:inline-flex"],
] as const;

export type Panel = "formats" | "footnote" | "table";

export function MarkdownTools({
  textareaRef,
  compact = false,
  disabled = false,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  compact?: boolean;
  disabled?: boolean;
}) {
  const [panel, setPanel] = useState<{ type: Panel; selection: Selection } | null>(null);
  function open(type: Panel) {
    const field = textareaRef.current;
    if (field && !field.readOnly) setPanel({ type, selection: readSelection(field) });
  }
  function finish(edit: Edit | null) {
    setPanel(null);
    const field = textareaRef.current;
    if (!field || !edit || !panel) return;
    if (field.value !== panel.selection.value) {
      toast.error("本文が変わったため挿入できませんでした。位置を選び直してください。");
      return;
    }
    applyEdit(field, edit);
  }

  return (
    <>
      {!compact &&
        buttons.map(([format, label, Icon, visibility]) => {
          const shortcut = format !== "table" ? shortcuts[format] : undefined;
          return (
            <Button
              key={format}
              type="button"
              variant="ghost"
              aria-label={label}
              title={shortcut ? `${label}（⌘ / Ctrl + ${shortcut}）` : label}
              className={`size-11 rounded-md px-0 ${visibility}`}
              onClick={() => {
                const field = textareaRef.current;
                if (format === "table") open("table");
                else if (field)
                  applyEdit(field, formatMarkdown({ ...readSelection(field), format }));
              }}
            >
              <Icon aria-hidden />
            </Button>
          );
        })}
      <Button
        type="button"
        variant="ghost"
        className="h-11 rounded-md px-2.5"
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => open("footnote")}
      >
        脚注
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="h-11 gap-1 rounded-md px-2"
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => open("formats")}
      >
        書式
        <ChevronDownIcon aria-hidden />
      </Button>
      {panel && (
        <Suspense
          fallback={
            <span role="status" className="text-sm">
              読み込み中…
            </span>
          }
        >
          <MarkdownDialog selection={panel.selection} initial={panel.type} onFinish={finish} />
        </Suspense>
      )}
    </>
  );
}
