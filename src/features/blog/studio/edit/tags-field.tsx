"use client";

import { type KeyboardEvent, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { MAX_TAG_LENGTH, MAX_TAGS } from "../../schema";
import { ruledFieldClass } from "./ruled-field-class";

const SEPARATOR = /[,、，\n]/;

function parseTags({ text }: { text: string }) {
  const tags = text
    .split(SEPARATOR)
    .map((tag) => tag.trim())
    .filter(Boolean);
  return [...new Set(tags)];
}

/** カーソルがあるタグの範囲。前後の空白は含めない。 */
function findTagRange({ text, caret }: { text: string; caret: number }) {
  let from = Math.min(caret, text.length);
  while (from > 0 && !SEPARATOR.test(text[from - 1])) from--;
  let to = from;
  while (to < text.length && !SEPARATOR.test(text[to])) to++;
  const isLast = to === text.length;
  const segment = text.slice(from, to);
  const tag = segment.trim();
  from += segment.length - segment.trimStart().length;
  return { from, to: isLast ? to : from + tag.length, tag, isLast };
}

/** 変換前のひらがなでもカタカナのタグが見つかるよう、表記をそろえて比べる。 */
function toSearchKey({ text }: { text: string }) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));
}

function findMatches({
  text,
  caret,
  suggestions,
}: {
  text: string;
  caret: number;
  suggestions: string[];
}) {
  const { from, to, tag } = findTagRange({ text, caret });
  const otherTags = parseTags({ text: `${text.slice(0, from)},${text.slice(to)}` });
  if (otherTags.length >= MAX_TAGS) return [];
  const query = toSearchKey({ text: tag });
  return suggestions.filter(
    (suggestion) =>
      suggestion !== tag &&
      !otherTags.includes(suggestion) &&
      toSearchKey({ text: suggestion }).includes(query),
  );
}

function findWarnings({ tags }: { tags: string[] }) {
  const warnings: string[] = [];
  if (tags.length > MAX_TAGS) {
    warnings.push(`タグは${MAX_TAGS}個までです（現在${tags.length}個）`);
  }
  if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    warnings.push(`1つのタグは${MAX_TAG_LENGTH}文字までです`);
  }
  return warnings;
}

function replaceRange({
  input,
  from,
  to,
  text,
}: {
  input: HTMLInputElement;
  from: number;
  to: number;
  text: string;
}) {
  input.setSelectionRange(from, to);
  // execCommand は非推奨だが、入力を「元に戻す」で取り消せる方法がほかに無い
  if (document.execCommand?.("insertText", false, text)) return;
  input.setRangeText(text, from, to, "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function TagsField({
  id,
  tags,
  suggestions = [],
  onChange,
}: {
  id: string;
  tags: string[];
  suggestions?: string[];
  onChange: (tags: string[]) => void;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const isComposingRef = useRef(false);
  const [caret, setCaret] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  // 区切りを打った直後の「写真, 」を保つため、入力中の文字は別に持つ
  const [text, setText] = useState(() => tags.join(", "));
  const isOutdated = parseTags({ text }).join("\n") !== tags.join("\n");
  if (isOutdated && text !== tags.join(", ")) setText(tags.join(", "));

  const matches = isOpen ? findMatches({ text, caret, suggestions }) : [];
  const activeIndex = activeTag === null ? -1 : matches.indexOf(activeTag);
  const warnings = findWarnings({ tags });
  const optionId = (index: number) => `${listId}-${index}`;

  const close = () => {
    setIsOpen(false);
    setActiveTag(null);
  };

  const pick = ({ tag }: { tag: string }) => {
    const input = inputRef.current;
    if (!input) return;
    if (isComposingRef.current) {
      // 変換中に書き換えると未確定の文字が残るので、先に確定させる
      input.blur();
    }
    input.focus();
    const { from, to, isLast } = findTagRange({
      text: input.value,
      caret: input.selectionStart ?? input.value.length,
    });
    replaceRange({ input, from, to, text: isLast ? `${tag}, ` : tag });
    close();
  };

  const moveActive = ({ step }: { step: 1 | -1 }) => {
    const start = activeIndex === -1 && step === -1 ? 0 : activeIndex;
    const index = (start + step + matches.length) % matches.length;
    setActiveTag(matches[index]);
    document.getElementById(optionId(index))?.scrollIntoView({ block: "nearest" });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Safari は確定の Enter を変換の終了後に送るので、keyCode でも見分ける
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (matches.length > 0) {
        event.preventDefault();
        moveActive({ step: event.key === "ArrowDown" ? 1 : -1 });
      } else if (event.key === "ArrowDown" && suggestions.length > 0) {
        event.preventDefault();
        setIsOpen(true);
      }
    } else if (event.key === "Enter" && activeIndex !== -1) {
      event.preventDefault();
      pick({ tag: matches[activeIndex] });
    } else if (event.key === "Escape" && matches.length > 0) {
      event.preventDefault();
      close();
    }
  };

  const comboboxProps =
    suggestions.length > 0
      ? {
          role: "combobox",
          "aria-autocomplete": "list" as const,
          "aria-expanded": matches.length > 0,
          "aria-controls": matches.length > 0 ? listId : undefined,
          "aria-activedescendant": activeIndex === -1 ? undefined : optionId(activeIndex),
        }
      : {};

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        id={id}
        value={text}
        placeholder="充電器, 測定"
        autoComplete="off"
        className={cn("h-11", ruledFieldClass)}
        aria-invalid={warnings.length > 0 || undefined}
        aria-describedby={warnings.length > 0 ? `${listId}-warning` : undefined}
        {...comboboxProps}
        onChange={(event) => {
          setText(event.target.value);
          setCaret(event.target.selectionStart ?? event.target.value.length);
          setIsOpen(true);
          setActiveTag(null);
          onChange(parseTags({ text: event.target.value }));
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
        onClick={() => setIsOpen(true)}
        onBlur={close}
        onKeyDown={handleKeyDown}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
        }}
      />
      {matches.length > 0 ? (
        <div
          id={listId}
          role="listbox"
          aria-label="これまでに使ったタグ"
          tabIndex={-1}
          className="absolute inset-x-0 top-11 z-20 max-h-56 overflow-y-auto overscroll-contain rounded-md border bg-popover text-popover-foreground"
          // 押したときに入力欄のフォーカスが外れると、選ぶ前に候補が閉じる
          onMouseDown={(event) => event.preventDefault()}
        >
          {matches.map((tag, index) => (
            <button
              key={tag}
              id={optionId(index)}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              tabIndex={-1}
              className="block min-h-11 w-full px-3 py-2 text-left text-sm wrap-anywhere hover:bg-muted aria-selected:bg-muted"
              onClick={() => pick({ tag })}
            >
              {tag}
            </button>
          ))}
        </div>
      ) : null}
      <p
        id={`${listId}-warning`}
        role="status"
        className="mt-1 text-sm text-destructive empty:hidden"
      >
        {warnings.join("。") || null}
      </p>
    </div>
  );
}
