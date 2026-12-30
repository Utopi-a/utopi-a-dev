"use client";

import { FilePlus2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createPostAction } from "@/features/blog/actions";
import { callAction } from "../call-action";

export function CreateArticleButton() {
  const router = useRouter();
  // 送信に失敗しても、同じ id の再送なら記事は 1 件にまとまる
  const idRef = useRef<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  return (
    <Button
      variant="ghost"
      className="h-11 px-3 max-sm:-ml-3"
      disabled={isCreating}
      onClick={async () => {
        idRef.current ??= crypto.randomUUID();
        const id = idRef.current;
        setIsCreating(true);
        const result = await callAction({
          run: () =>
            createPostAction({
              id,
              kind: "article",
              content: { title: "", excerpt: "", body: "", tags: [] },
            }),
        });
        if (result.ok) {
          router.push(`/lab/blog/manage/${id}?view=edit`);
          return;
        }
        setIsCreating(false);
        toast.error(`記事を作れませんでした。${result.error}`);
      }}
    >
      <FilePlus2Icon aria-hidden />
      記事を書く
    </Button>
  );
}
