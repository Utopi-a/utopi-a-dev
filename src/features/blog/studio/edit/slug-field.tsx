"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changeSlugAction } from "@/features/blog/actions";
import { blogSlugSchema } from "@/features/blog/schema";
import { cn } from "@/lib/cn";
import { callAction } from "../call-action";
import { ruledFieldClass } from "./ruled-field-class";

export function SlugField({
  id,
  postId,
  slug,
  onChanged,
}: {
  id: string;
  postId: string;
  slug: string;
  onChanged: (slug: string) => void;
}) {
  const [value, setValue] = useState(slug);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const errorId = `${id}-error`;

  const save = async () => {
    if (!blogSlugSchema.safeParse(value).success) {
      setError("英小文字、数字、ハイフンで書いてください");
      return;
    }
    setIsSaving(true);
    const result = await callAction({ run: () => changeSlugAction({ postId, slug: value }) });
    setIsSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setValue(result.value.slug);
    onChanged(result.value.slug);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">/blog/</span>
        <Input
          id={id}
          value={value}
          spellCheck={false}
          autoCapitalize="none"
          className={cn("h-11", ruledFieldClass)}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button
          variant="outline"
          size="lg"
          className="h-11"
          disabled={value === slug || isSaving}
          onClick={() => void save()}
        >
          変更
        </Button>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
