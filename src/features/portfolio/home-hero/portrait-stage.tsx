"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Live2DStageHandle } from "@/features/utopia-live2d/utopia-live2d-stage";
import { cn } from "@/lib/cn";
import portraitImage from "./portrait.webp";

// Pixi とモデルは合わせて数 MB あるので、「動かす」を押した人にだけ読み込む
const UtopiaLive2DStage = dynamic(
  () =>
    import("@/features/utopia-live2d/utopia-live2d-stage").then(
      (module) => module.UtopiaLive2DStage,
    ),
  { ssr: false },
);

export function PortraitStage({ className }: { className?: string }) {
  const [isMoving, setIsMoving] = useState(false);
  const handleRef = useRef<Live2DStageHandle | null>(null);
  const voiceLevelRef = useRef(0);
  const followCursorRef = useRef(true);

  const start = () => {
    followCursorRef.current = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setIsMoving(true);
  };

  return (
    <section className={cn("portrait", className)} aria-label="ゆーとぴあちゃん">
      <div className="portrait-window">
        <div className="portrait-figure">
          <Image
            src={portraitImage}
            alt="ゆーとぴあちゃん"
            fill
            priority
            sizes="(min-width: 64rem) 36rem, (min-width: 40rem) 30rem, 20rem"
          />
          {isMoving ? (
            <UtopiaLive2DStage
              handleRef={handleRef}
              voiceLevelRef={voiceLevelRef}
              followCursorRef={followCursorRef}
              reactionExpression="shy"
            />
          ) : null}
        </div>
      </div>
      <div className="portrait-bar">
        <p className="portrait-caption" aria-live="polite">
          {isMoving
            ? "動き出したら、頭を撫でてみてください。"
            : "看板キャラクターのゆーとぴあちゃん"}
        </p>
        <div className="portrait-actions">
          <Button size="lg" onClick={isMoving ? () => setIsMoving(false) : start}>
            {isMoving ? "止める" : "動かす"}
          </Button>
          <Link
            href="/lab/utopia"
            prefetch={false}
            className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
          >
            話しかける
          </Link>
        </div>
      </div>
    </section>
  );
}
