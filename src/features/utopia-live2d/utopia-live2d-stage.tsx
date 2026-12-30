"use client";

import Image from "next/image";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { CubismInternalModel } from "untitled-pixi-live2d-engine/cubism";
import { loadCubismCore } from "@/features/utopia-live2d/load-cubism-core";
import {
  createUtopiaMotionController,
  getGazeDirection,
  isPointOnMesh,
} from "@/features/utopia-live2d/utopia-motion-controller";

const MODEL_PATH = process.env.NEXT_PUBLIC_UTOPIA_MODEL_PATH;
const REACTION_MILLISECONDS = 2200;
// 句読点で音声が途切れても、相手からカーソルへ視線が跳ねないようにする。
const SPEECH_GAZE_HOLD_SECONDS = 0.5;
/** 触れるのをやめたあと、正面へ戻るまで見続ける秒数 */
const TOUCH_GAZE_HOLD_SECONDS = 0.8;
/** 視線の向きがおよそ 0.7 になる距離（モデルの表示幅に対する割合） */
const GAZE_REACH_RATIO = 0.75;
/** 真下を見たときに上まぶたを下げる量（そのときの目の開きに対する割合） */
const DOWNWARD_GAZE_LID_RATIO = 0.16;
/** 口角を上げきった表情（ParamMouthForm が 1）で、口をすぼめる量を減らす割合。笑顔を保ったまま話す */
const SMILE_ROUND_REDUCTION = 0.4;

const FACE_DRAWABLE = "ArtMeshFace2";
/** 頭として反応する描画パーツ。肩や、髪の外側の何もない所は含めない */
const HEAD_DRAWABLE = /^ArtMesh(Face|FrontHair|BackHair|Headwear|Ears)/;
/** 顔のメッシュの上端から見た、眉と目の高さ（顔の高さに対する割合）。眉より上は頭をなでたと見なす */
const FACE_RATIO = { brow: 0.3, eye: 0.55 } as const;

type StageStatus = "loading" | "ready" | "unsupported";

/** 表示中のモデルへの操作。表情の切り替えなどはページ側から呼ぶ */
export type Live2DStageHandle = {
  setExpression: (name: string | null) => void;
  /** うなずく（Nod）・すり寄る（Shake）など、モデルのモーションを 1 回再生する */
  playMotion: (group: "Nod" | "Shake") => void;
};

export function UtopiaLive2DStage({
  handleRef,
  voiceLevelRef,
  voiceRoundRef,
  speechLevelRef,
  speechRoundRef,
  expression = null,
  followCursorRef,
  reactionExpression,
}: {
  handleRef: RefObject<Live2DStageHandle | null>;
  voiceLevelRef: RefObject<number>;
  /** 声の響きから見積もった口のすぼめ具合 0〜1 */
  voiceRoundRef?: RefObject<number>;
  speechLevelRef?: RefObject<number>;
  speechRoundRef?: RefObject<number>;
  expression?: string | null;
  /** true の間だけカーソルを目で追う。毎フレーム読むので ref で渡す */
  followCursorRef: RefObject<boolean>;
  /** 頭を撫でたときに一時的に出す表情 */
  reactionExpression: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<StageStatus>("loading");
  const reactionRef = useRef(reactionExpression);
  reactionRef.current = reactionExpression;

  // 読み込み中に選んだ表情も、モデルを表示した時点で反映する。
  useEffect(() => {
    if (status === "ready") handleRef.current?.setExpression(expression);
  }, [expression, handleRef, status]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    let disposed = false;
    let settled = false;
    const disposers: (() => void)[] = [];
    function dispose() {
      while (disposers.length > 0) {
        disposers.pop()?.();
      }
    }
    // 破棄したあとに表情やモーションの読み込みが終わると、エンジンが消えた一覧を触って失敗する
    function ignoreAfterDispose(promise: Promise<unknown>) {
      promise.catch((error: unknown) => {
        if (!disposed) {
          console.warn("Live2D の動作を読み込めませんでした", error);
        }
      });
    }

    async function start(target: HTMLDivElement) {
      const probe = document.createElement("canvas").getContext("webgl2");
      if (!probe) {
        throw new Error("WebGL2 を使えません");
      }
      await loadCubismCore();
      const [{ Application, extensions, Point }, { Live2DFactory, Live2DModel, Live2DPlugin }] =
        await Promise.all([import("pixi.js"), import("untitled-pixi-live2d-engine/cubism")]);
      if (disposed) {
        return;
      }
      extensions.add(Live2DPlugin);
      const app = new Application();
      await app.init({
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        resizeTo: target,
        preference: "webgl",
      });
      disposers.push(() => app.destroy(true, { children: true }));
      if (disposed) {
        return;
      }
      // Live2DModel.from は失敗するとモデルを返さず、途中まで作った中身を破棄できないので分けて呼ぶ。
      // autoUpdate は読み込み後に有効にする（読み込み中の経過時間が最初の 1 フレームに積まれないように）
      const model = new Live2DModel<CubismInternalModel>({
        autoUpdate: false,
        autoFocus: false,
        autoHitTest: false,
      });
      disposers.push(() => {
        // エンジンの destroy は internalModel がある前提なので、読み込み前に失敗したときは呼べない
        if (model.internalModel) {
          model.destroy({ children: true });
        } else {
          model.automator.destroy();
        }
      });
      // 待機モーションで個別に付けた首と胴の動きに、エンジンの周期運動を重ねない。
      await Live2DFactory.setupLive2DModel(model, `${MODEL_PATH}/utopia.model3.json`, {
        breathDepth: 0,
        // 自動まばたきはモーションの継ぎ目で表情のあとに両目を上書きし、ウインクなどの閉じた目を開く。
        // まばたきは Idle・Nod・Shake の各モーションが持つ
        eyeBlink: false,
      });
      if (disposed) {
        return;
      }
      target.append(app.canvas);
      app.canvas.setAttribute("role", "img");
      app.canvas.setAttribute("aria-label", "ゆーとぴあちゃん");
      app.canvas.classList.add("size-full", "touch-pan-y", "select-none");
      model.anchor.set(0.5, 0.5);
      app.stage.addChild(model);

      function layout() {
        const scale = Math.min(
          app.screen.width / model.internalModel.width,
          app.screen.height / model.internalModel.height,
        );
        model.scale.set(scale);
        model.position.set(app.screen.width / 2, app.screen.height / 2);
      }
      layout();
      app.renderer.on("resize", layout);

      const { internalModel } = model;
      const { coreModel } = internalModel;
      const headDrawables = internalModel
        .getDrawableIDs()
        .flatMap((id, index) => (HEAD_DRAWABLE.test(id) ? [index] : []));
      // 動いている顔を基準にすると視線と首の動きが互いに影響して揺れるので、読み込み直後の姿勢で測る
      const faceIndex = internalModel.getDrawableIndex(FACE_DRAWABLE);
      const restFace = internalModel.getDrawableBounds(faceIndex);
      const restEyes = {
        x: restFace.x + restFace.width / 2,
        y: restFace.y + restFace.height * FACE_RATIO.eye,
      };

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
      const motion = createUtopiaMotionController();

      function lookAtPointer(event: PointerEvent) {
        if (!event.isPrimary) {
          return;
        }
        const bounds = app.canvas.getBoundingClientRect();
        const eyes = model.toGlobal(internalModel.localTransform.apply(restEyes));
        const pixelRatio = bounds.width / app.screen.width;
        motion.lookAt(
          getGazeDirection({
            origin: {
              x: bounds.left + eyes.x * pixelRatio,
              y: bounds.top + eyes.y * pixelRatio,
            },
            point: { x: event.clientX, y: event.clientY },
            reach: bounds.width * GAZE_REACH_RATIO,
          }),
        );
      }
      function handlePointerEnd(event: PointerEvent) {
        if (event.isPrimary && event.pointerType === "touch") {
          motion.releaseGaze({ holdSeconds: TOUCH_GAZE_HOLD_SECONDS });
        }
      }
      function handlePointerLeave(event: PointerEvent) {
        // 指を離したときも leave が起きる。余韻は handlePointerEnd に任せる
        if (event.pointerType !== "touch") {
          motion.releaseGaze({ holdSeconds: 0 });
        }
      }
      function handleBlur() {
        motion.releaseGaze({ holdSeconds: 0 });
      }
      window.addEventListener("pointerdown", lookAtPointer);
      window.addEventListener("pointermove", lookAtPointer);
      window.addEventListener("pointerup", handlePointerEnd);
      window.addEventListener("pointercancel", handlePointerEnd);
      window.addEventListener("blur", handleBlur);
      document.documentElement.addEventListener("pointerleave", handlePointerLeave);
      disposers.push(() => {
        window.removeEventListener("pointerdown", lookAtPointer);
        window.removeEventListener("pointermove", lookAtPointer);
        window.removeEventListener("pointerup", handlePointerEnd);
        window.removeEventListener("pointercancel", handlePointerEnd);
        window.removeEventListener("blur", handleBlur);
        document.documentElement.removeEventListener("pointerleave", handlePointerLeave);
      });

      const parameterIndex = new Map<string, number>();
      for (let index = 0; index < coreModel.getParameterCount(); index++) {
        parameterIndex.set(coreModel.getParameterId(index).getString().s, index);
      }
      const mouthIndex = parameterIndex.get("ParamMouthOpenY");
      const mouthRoundIndex = parameterIndex.get("ParamMouthRound");
      const mouthOIndex = parameterIndex.get("ParamMouthO");
      const mouthFormIndex = parameterIndex.get("ParamMouthForm");
      const eyeBallYIndex = parameterIndex.get("ParamEyeBallY");
      const eyeOpenIndices = ["ParamEyeLOpen", "ParamEyeROpen"].flatMap(
        (id) => parameterIndex.get(id) ?? [],
      );
      let mouthOpen = 0;
      let mouthRound = 0;
      let speechGazeUntil = 0;
      let previousElapsed = model.elapsedTime;
      const motionValues = new Map<number, number>();

      // 視線は物理演算の前に足し、首の動きで髪も揺れるようにする。ここで足した値はエンジンが次のフレームへ
      // 引き継ぐので、モーションを進める前に元の値へ戻し、積み重なりとモーションの切り替えへの混入を防ぐ
      internalModel.on("beforeMotionUpdate", () => {
        for (const [index, value] of motionValues) {
          coreModel.setParameterValueByIndex(index, value);
        }
        motionValues.clear();
      });
      internalModel.on("afterMotionUpdate", () => {
        // 読み上げ中はカーソルから相手へ視線を戻す。口はマイクと読み上げの大きい方に合わせる。
        const speech = speechLevelRef?.current ?? 0;
        const microphone = voiceLevelRef.current;
        const roundRef = speech >= microphone ? speechRoundRef : voiceRoundRef;
        if (speech > 0) {
          speechGazeUntil = model.elapsedTime + SPEECH_GAZE_HOLD_SECONDS * 1000;
        }
        const pose = motion.advance({
          seconds: (model.elapsedTime - previousElapsed) / 1000,
          followsGaze: followCursorRef.current && model.elapsedTime >= speechGazeUntil,
          voiceLevel: Math.max(microphone, speech),
          voiceRound: roundRef?.current ?? 0,
          reducedMotion: reducedMotion.matches,
        });
        previousElapsed = model.elapsedTime;
        mouthOpen = pose.mouthOpen;
        mouthRound = pose.mouthRound;
        for (const [id, offset] of Object.entries(pose.offsets)) {
          const index = parameterIndex.get(id);
          if (index !== undefined) {
            const value = coreModel.getParameterValueByIndex(index);
            motionValues.set(index, value);
            coreModel.setParameterValueByIndex(index, value + offset);
          }
        }
      });
      // にっこりしたまま小声で話しても動くよう、表情で開いた口から全開までの幅を声に割り当てる。
      internalModel.on("beforeModelUpdate", () => {
        if (mouthIndex !== undefined) {
          const current = coreModel.getParameterValueByIndex(mouthIndex);
          coreModel.setParameterValueByIndex(mouthIndex, current + (1 - current) * mouthOpen);
        }
        if (mouthRoundIndex !== undefined) {
          const readParameter = (index: number | undefined) =>
            index === undefined ? 0 : coreModel.getParameterValueByIndex(index);
          // 驚きの丸い口は別の絵に差し替わる。切り替わる分だけすぼめる量を引き、二重に丸めない
          const roomBesideSurprise = 1 - readParameter(mouthOIndex);
          const smile = Math.max(0, readParameter(mouthFormIndex));
          coreModel.setParameterValueByIndex(
            mouthRoundIndex,
            mouthRound * roomBesideSurprise * (1 - SMILE_ROUND_REDUCTION * smile),
          );
        }
        if (eyeBallYIndex === undefined || reducedMotion.matches) {
          return;
        }
        const gazeY = coreModel.getParameterValueByIndex(eyeBallYIndex);
        if (gazeY < 0) {
          // 掛け算にして、表情やまばたきが閉じた目は閉じたままにする。
          // ここで書いた値はモデル更新後にエンジンが破棄するので、次のフレームへ積み重ならない
          const lidScale = 1 - DOWNWARD_GAZE_LID_RATIO * Math.min(-gazeY, 1);
          for (const index of eyeOpenIndices) {
            coreModel.setParameterValueByIndex(
              index,
              coreModel.getParameterValueByIndex(index) * lidScale,
            );
          }
        }
      });
      model.automator.autoUpdate = true;

      let currentExpression: string | null = null;
      let reactionTimer = 0;
      disposers.push(() => window.clearTimeout(reactionTimer));
      function applyExpression(name: string | null) {
        if (name) {
          ignoreAfterDispose(model.expression(name));
          return;
        }
        const manager = internalModel.motionManager.expressionManager;
        if (!manager) {
          return;
        }
        // エンジンの resetExpression は「今の表情」と読み込み中の予約を更新しない。そのままだと
        // 通常に戻したあと同じ表情を選んでも「適用中」として無視され、読み込み中だった表情が後から上書きする
        manager.currentExpression = manager.defaultExpression;
        manager.reserveExpressionIndex = -1;
        manager.resetExpression();
      }
      function playMotion(group: "Nod" | "Shake") {
        // 首を大きく振るので、動きを減らす設定では表情の変化だけにする
        if (!reducedMotion.matches) {
          ignoreAfterDispose(model.motion(group));
        }
      }
      const handle: Live2DStageHandle = {
        setExpression(name) {
          currentExpression = name;
          window.clearTimeout(reactionTimer);
          applyExpression(name);
        },
        playMotion,
      };
      handleRef.current = handle;
      disposers.push(() => {
        if (handleRef.current === handle) {
          handleRef.current = null;
        }
      });

      function findTouchedPart(event: PointerEvent): "head" | "face" | null {
        const bounds = app.canvas.getBoundingClientRect();
        const point = model.toModelPosition(
          new Point(
            ((event.clientX - bounds.left) * app.screen.width) / bounds.width,
            ((event.clientY - bounds.top) * app.screen.height) / bounds.height,
          ),
        );
        const isTouched = (index: number) =>
          coreModel.getDrawableOpacity(index) > 0 &&
          isPointOnMesh({
            point,
            vertices: internalModel.getDrawableVertices(index),
            indices: coreModel.getDrawableVertexIndices(index),
          });
        const face = internalModel.getDrawableBounds(faceIndex);
        if (point.y >= face.y + face.height * FACE_RATIO.brow && isTouched(faceIndex)) {
          return "face";
        }
        return headDrawables.some(isTouched) ? "head" : null;
      }
      function handleTap(event: PointerEvent) {
        const part = event.isPrimary ? findTouchedPart(event) : null;
        if (!part) {
          return;
        }
        if (part === "head") {
          applyExpression(reactionRef.current);
          window.clearTimeout(reactionTimer);
          reactionTimer = window.setTimeout(
            () => applyExpression(currentExpression),
            REACTION_MILLISECONDS,
          );
        }
        playMotion(part === "head" ? "Shake" : "Nod");
      }
      app.canvas.addEventListener("pointerdown", handleTap);
      disposers.push(() => app.canvas.removeEventListener("pointerdown", handleTap));
      setStatus("ready");
    }

    start(container)
      .catch(() => {
        dispose();
        if (!disposed) {
          setStatus("unsupported");
        }
      })
      .finally(() => {
        settled = true;
        if (disposed) {
          dispose();
        }
      });
    return () => {
      disposed = true;
      // 読み込みの途中で破棄すると、後から届いた中身が残る。読み込みが終わった時点でまとめて破棄する
      if (settled) {
        dispose();
      }
    };
  }, [handleRef, voiceLevelRef, voiceRoundRef, speechLevelRef, speechRoundRef, followCursorRef]);

  return (
    // 絵は胸の下で切れているので、下端を地の色へ溶かす
    <div className="relative aspect-[2/3] w-full max-w-md [mask-image:linear-gradient(to_bottom,#000_86%,transparent)]">
      {status !== "ready" ? (
        <Image
          src={`${MODEL_PATH}/poster.webp`}
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 24rem, 100vw"
          className="pointer-events-none select-none object-contain"
        />
      ) : null}
      <div ref={containerRef} className="absolute inset-0" />
      {status === "unsupported" ? (
        <p className="absolute inset-x-0 bottom-[15%] bg-background/90 p-2 text-center text-sm text-muted-foreground">
          このブラウザでは動かせないため、静止画で表示しています
        </p>
      ) : null}
    </div>
  );
}
