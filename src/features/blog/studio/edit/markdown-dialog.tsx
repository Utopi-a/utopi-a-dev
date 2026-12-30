"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StudioDialog } from "../studio-dialog";
import { hasInsertedReference, insertFootnote, listFootnotes } from "./footnote";
import { formatMarkdown, type MarkdownFormat } from "./markdown-format";
import { type Edit, type Selection, shortcuts } from "./markdown-input";
import { makeTable, tableSize } from "./markdown-table";
import type { Panel } from "./markdown-tools";

const titles = { formats: "Markdown の書式", footnote: "脚注を入れる", table: "表を入れる" };

const groups: {
  name: string;
  commands: [MarkdownFormat | "footnote" | "table", string, string][];
}[] = [
  {
    name: "文字とリンク",
    commands: [
      ["bold", "太字", "**"],
      ["italic", "斜体", "*"],
      ["strike", "打ち消し線", "~~"],
      ["code", "コード", "`"],
      ["link", "リンク", "[]()"],
      ["reference", "参照リンク", "[][]"],
      ["footnote", "脚注", "[^1]"],
      ["image", "画像 URL", "![]"],
    ],
  },
  {
    name: "段落",
    commands: [
      ["bullet", "箇条書き", "-"],
      ["numbered", "番号リスト", "1."],
      ["task", "チェックリスト", "[ ]"],
      ["quote", "引用", ">"],
      ["table", "表", "| |"],
      ["fence", "コードブロック", "```"],
      ["rule", "区切り線", "---"],
      ["break", "強制改行", "\\"],
      ["math", "行内数式", "$"],
      ["mathBlock", "数式ブロック", "$$"],
    ],
  },
  {
    name: "見出し",
    commands: [
      ["h2", "見出し 2", "##"],
      ["h3", "見出し 3", "###"],
      ["h4", "見出し 4", "####"],
      ["h5", "見出し 5", "#####"],
      ["h6", "見出し 6", "######"],
    ],
  },
];

function FootnoteFields({
  selection,
  onPick,
  onChange,
}: {
  selection: Selection;
  onPick: (edit: Edit) => void;
  onChange: (note: string) => void;
}) {
  const inputId = useId();
  const notes = useMemo(() => listFootnotes({ value: selection.value }), [selection.value]);
  return (
    <>
      <label htmlFor={inputId} className="block text-sm font-medium">
        注記
        <Textarea
          id={inputId}
          className="mt-2 min-h-24 text-base md:text-base"
          placeholder="補足や出典を書いてください"
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {notes.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-1 text-sm font-medium text-muted-foreground">既存の脚注を使う</h3>
          {notes.map(({ id, text }) => (
            <button
              key={id}
              type="button"
              className="flex min-h-11 w-full items-baseline gap-3 border-t py-3 text-left text-sm hover:text-primary focus-visible:text-primary"
              onClick={() => onPick(insertFootnote({ ...selection, note: { id } }))}
            >
              <span className="max-w-1/3 wrap-anywhere font-mono text-primary">[^{id}]</span>
              <span className="line-clamp-2 min-w-0 wrap-anywhere">{text}</span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}

export default function MarkdownDialog({
  initial,
  selection,
  onFinish,
}: {
  initial: Panel;
  selection: Selection;
  onFinish: (edit: Edit | null) => void;
}) {
  const id = useId();
  const [panel, setPanel] = useState(initial);
  const [open, setOpen] = useState(true);
  const pending = useRef<Edit | null>(null);
  const [note, setNote] = useState("");
  const [size] = useState(() => tableSize(selection));
  const [columns, setColumns] = useState(String(size.columns));
  const [rows, setRows] = useState(String(size.rows));
  const table =
    panel === "table" ? makeTable({ ...selection, columns: +columns, rows: +rows }) : null;
  const [failure, setFailure] = useState("");
  const choose = (edit: Edit) => {
    if (panel === "footnote" && !hasInsertedReference({ value: selection.value, edit })) {
      setFailure("ここでは脚注になりません。本文の文字の後にカーソルを置いてください。");
      return;
    }
    pending.current = edit;
    setOpen(false);
  };
  return (
    <StudioDialog
      open={open}
      onOpenChange={setOpen}
      title={titles[panel]}
      onCloseAutoFocus={(event) => {
        if (pending.current) event.preventDefault();
        onFinish(pending.current);
      }}
      footer={
        panel === "formats" ? null : (
          <Button
            type="button"
            disabled={panel === "footnote" ? !note.trim() : !table}
            onClick={() => {
              if (panel === "footnote")
                choose(insertFootnote({ ...selection, note: { text: note.trim() } }));
              else if (table) choose(table);
            }}
          >
            {panel === "footnote" ? "脚注を挿入" : "表を挿入"}
          </Button>
        )
      }
    >
      {failure && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {failure}
        </p>
      )}
      {panel === "formats" ? (
        <div className="space-y-4">
          {groups.map(({ name, commands }) => (
            <section key={name}>
              <h3 className="border-b pb-2 text-sm font-medium text-muted-foreground">{name}</h3>
              <div className="grid grid-cols-2 gap-x-3 sm:gap-x-6">
                {commands.map(([id, label, example]) => {
                  const key = id !== "table" && id !== "footnote" && shortcuts[id];
                  return (
                    <button
                      type="button"
                      key={id}
                      title={key ? `${label}（⌘ / Ctrl + ${key}）` : label}
                      className="flex min-h-11 items-center justify-between gap-1 text-left text-sm hover:text-primary focus-visible:text-primary"
                      onClick={() => {
                        if (id === "footnote" || id === "table") setPanel(id);
                        else choose(formatMarkdown({ ...selection, format: id }));
                      }}
                    >
                      {label}
                      <span
                        aria-hidden
                        className="hidden shrink-0 font-mono text-xs text-muted-foreground min-[380px]:inline"
                      >
                        {example}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : panel === "footnote" ? (
        <FootnoteFields selection={selection} onChange={setNote} onPick={choose} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <label htmlFor={`${id}-columns`}>
              列数
              <Input
                id={`${id}-columns`}
                type="number"
                min={1}
                max={20}
                value={columns}
                onChange={(e) => setColumns(e.target.value)}
                className="mt-2 h-11"
              />
            </label>
            <label htmlFor={`${id}-rows`}>
              本文の行数
              <Input
                id={`${id}-rows`}
                type="number"
                min={1}
                max={100}
                value={rows}
                onChange={(e) => setRows(e.target.value)}
                className="mt-2 h-11"
              />
            </label>
          </div>
          <p className="text-sm text-muted-foreground">
            {table
              ? "タブ区切りの文字を選ぶと、先頭行を見出しにして表に変換します。"
              : +columns < size.columns || +rows < size.rows
                ? "選択した範囲が入るように行数と列数を増やしてください。"
                : "見出しを除く1〜100行、1〜20列の範囲で入力・選択してください。"}
          </p>
        </div>
      )}
    </StudioDialog>
  );
}
