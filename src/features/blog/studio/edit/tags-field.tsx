"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { ruledFieldClass } from "./ruled-field-class";

function parseTags({ text }: { text: string }) {
  const tags = text
    .split(/[,、，\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  return [...new Set(tags)];
}

export function TagsField({
  id,
  tags,
  onChange,
}: {
  id: string;
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  // 区切りを打った直後の「写真, 」を保つため、入力中の文字は別に持つ
  const [text, setText] = useState(() => tags.join(", "));
  const isOutdated = parseTags({ text }).join("\n") !== tags.join("\n");
  if (isOutdated) setText(tags.join(", "));

  return (
    <Input
      id={id}
      value={text}
      placeholder="充電器, 測定"
      className={cn("h-11", ruledFieldClass)}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseTags({ text: event.target.value }));
      }}
    />
  );
}
