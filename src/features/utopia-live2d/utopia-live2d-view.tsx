"use client";

import { EyeIcon, EyeOffIcon, MicIcon, MicOffIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/features/portfolio/page-header/page-header";
import { CompanionTalkPanel } from "@/features/utopia-companion/companion-talk-panel";
import { useVoiceLevel } from "@/features/utopia-live2d/use-voice-level";
import { utopiaExpressions } from "@/features/utopia-live2d/utopia-expressions";
import {
  type Live2DStageHandle,
  UtopiaLive2DStage,
} from "@/features/utopia-live2d/utopia-live2d-stage";

const voiceLabel = {
  off: "マイクの声に合わせて口を動かす",
  starting: "マイクを準備中",
  on: "マイクを止める",
  denied: "マイクを使えません",
} as const;

export function UtopiaLive2DView() {
  const handleRef = useRef<Live2DStageHandle | null>(null);
  const [expression, setExpression] = useState<string>(utopiaExpressions[0].id);
  const voice = useVoiceLevel();
  const speechLevelRef = useRef(0);
  const [followsCursor, setFollowsCursor] = useState(true);
  const followCursorRef = useRef(followsCursor);
  followCursorRef.current = followsCursor;
  const selected = utopiaExpressions.find((item) => item.id === expression);

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        parent={{ href: "/lab", label: "Lab" }}
        title="ゆーとぴあちゃん"
        description="頭をなでると照れて、顔をタップするとうなずきます。"
      />

      <div className="flex flex-col items-center gap-8 lg:flex-row lg:items-start">
        {/* 横並びでは、話す欄をスクロールしても表情が見える位置に残す */}
        <div className="w-full max-w-[min(21rem,34svh)] lg:sticky lg:top-16 lg:w-96 lg:max-w-[54svh] lg:shrink-0">
          <UtopiaLive2DStage
            handleRef={handleRef}
            voiceLevelRef={voice.levelRef}
            speechLevelRef={speechLevelRef}
            expression={selected?.modelExpression ?? null}
            followCursorRef={followCursorRef}
            reactionExpression="shy"
          />
        </div>

        <div className="w-full max-w-md min-w-0 space-y-6 lg:max-w-none lg:flex-1">
          <section className="space-y-3">
            <h2 className="site-heading">表情</h2>
            <div className="grid grid-cols-3 gap-2">
              {utopiaExpressions.map(({ id, label }) => (
                <Button
                  key={id}
                  className="min-h-10 px-2"
                  variant={expression === id ? "default" : "outline"}
                  aria-pressed={expression === id}
                  onClick={() => setExpression(id)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="site-heading">話す</h2>
            <CompanionTalkPanel
              speechLevelRef={speechLevelRef}
              onReply={({ expression }) => {
                setExpression(expression);
                handleRef.current?.playMotion("Nod");
              }}
            />
          </section>

          <section className="space-y-3">
            <h2 className="site-heading">視線</h2>
            <Button
              variant={followsCursor ? "default" : "outline"}
              className="w-full"
              aria-pressed={followsCursor}
              onClick={() => setFollowsCursor((prev) => !prev)}
            >
              {followsCursor ? <EyeIcon /> : <EyeOffIcon />}
              指やカーソルを目で追う
            </Button>
          </section>

          <section className="space-y-3">
            <h2 className="site-heading">口パク</h2>
            <Button
              variant={voice.state === "on" ? "default" : "outline"}
              className="w-full"
              disabled={voice.state === "starting"}
              onClick={() => (voice.state === "on" ? voice.stop() : void voice.start())}
            >
              {voice.state === "on" ? <MicOffIcon /> : <MicIcon />}
              {voiceLabel[voice.state]}
            </Button>
            {voice.state === "denied" ? (
              <p className="text-sm text-muted-foreground">
                ブラウザでマイクの使用を許可すると、声に合わせて口が動きます。
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
