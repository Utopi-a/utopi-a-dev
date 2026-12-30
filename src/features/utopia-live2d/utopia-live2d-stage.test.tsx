import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Live2DStageHandle,
  UtopiaLive2DStage,
} from "@/features/utopia-live2d/utopia-live2d-stage";

// Vitest は Next.js のビルド時に決まる配信パスを持たない。実際の URL は E2E で検証する。
vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_UTOPIA_MODEL_PATH", "/utopia-live2d/test");
});

/** 画面 100x100。顔は (30,30)〜(70,70)、後ろ髪は (20,10)〜(80,70)、胴は (0,70)〜(100,100) */
const drawables = [
  { id: "ArtMeshTopwear", left: 0, top: 70, right: 100, bottom: 100 },
  { id: "ArtMeshBackHair", left: 20, top: 10, right: 80, bottom: 70 },
  { id: "ArtMeshFace2", left: 30, top: 30, right: 70, bottom: 70 },
];
const parameterIds = [
  "ParamEyeBallX",
  "ParamEyeBallY",
  "ParamAngleX",
  "ParamAngleY",
  "ParamBodyAngleX",
  "ParamBodyAngleY",
  "ParamMouthOpenY",
  "ParamMouthRound",
  "ParamMouthO",
  "ParamMouthForm",
  "ParamBrowLY",
  "ParamBrowRY",
  "ParamEyeLOpen",
  "ParamEyeROpen",
];

const engine = vi.hoisted(() => ({
  setup: (): Promise<void> => Promise.resolve(),
  loadsInternalModel: true,
  models: [] as FakeModelState[],
  apps: [] as { destroy: ReturnType<typeof vi.fn> }[],
}));

type FakeModelState = {
  elapsedTime: number;
  blinksAutomatically: boolean;
  values: Map<string, number>;
  automator: { autoUpdate: boolean; destroy: ReturnType<typeof vi.fn> };
  destroy: ReturnType<typeof vi.fn>;
  motion: ReturnType<typeof vi.fn>;
  expression: ReturnType<typeof vi.fn>;
  internalModel?: ReturnType<typeof createInternalModel>;
};

function createInternalModel(values: Map<string, number>) {
  const listeners = new Map<string, () => void>();
  const setValue = (index: number, value: number) => values.set(parameterIds[index], value);
  return {
    width: 100,
    height: 100,
    localTransform: { apply: (point: object) => point },
    emit: (name: string) => listeners.get(name)?.(),
    on: (name: string, listener: () => void) => listeners.set(name, listener),
    motionManager: {},
    getDrawableIDs: () => drawables.map(({ id }) => id),
    getDrawableIndex: (id: string) => drawables.findIndex((drawable) => drawable.id === id),
    getDrawableBounds: (index: number) => {
      const { left, top, right, bottom } = drawables[index];
      return { x: left, y: top, width: right - left, height: bottom - top };
    },
    getDrawableVertices: (index: number) => {
      const { left, top, right, bottom } = drawables[index];
      return [left, top, right, top, right, bottom, left, bottom];
    },
    coreModel: {
      getParameterCount: () => parameterIds.length,
      getParameterId: (index: number) => ({ getString: () => ({ s: parameterIds[index] }) }),
      getParameterValueByIndex: (index: number) => values.get(parameterIds[index]) ?? 0,
      setParameterValueByIndex: setValue,
      getDrawableOpacity: () => 1,
      getDrawableVertexIndices: () => [0, 1, 2, 0, 2, 3],
    },
  };
}

vi.mock("@/features/utopia-live2d/load-cubism-core", () => ({
  loadCubismCore: () => Promise.resolve(),
}));

vi.mock("pixi.js", () => ({
  extensions: { add: () => {} },
  Point: class {
    constructor(
      public x: number,
      public y: number,
    ) {}
  },
  Application: class {
    canvas = document.createElement("canvas");
    screen = { width: 100, height: 100 };
    stage = { addChild: () => {} };
    renderer = { on: () => {} };
    destroy = vi.fn(() => this.canvas.remove());
    constructor() {
      this.canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
      engine.apps.push(this);
    }
    init() {
      return Promise.resolve();
    }
  },
}));

vi.mock("untitled-pixi-live2d-engine/cubism", () => ({
  Live2DPlugin: {},
  Live2DModel: class {
    elapsedTime = 0;
    blinksAutomatically = true;
    values = new Map<string, number>();
    automator = { autoUpdate: false, destroy: vi.fn() };
    destroy = vi.fn();
    motion = vi.fn(() => Promise.resolve(true));
    expression = vi.fn(() => Promise.resolve(true));
    anchor = { set: () => {} };
    scale = { set: () => {} };
    position = { set: () => {} };
    toGlobal = (point: object) => point;
    toModelPosition = (point: object) => point;
    constructor() {
      engine.models.push(this);
    }
  },
  Live2DFactory: {
    setupLive2DModel: async (
      model: FakeModelState,
      _source: string,
      options: { eyeBlink?: boolean },
    ) => {
      model.blinksAutomatically = options.eyeBlink !== false;
      if (engine.loadsInternalModel) {
        model.internalModel = createInternalModel(model.values);
      }
      await engine.setup();
    },
  },
}));

function renderStage({
  followsCursor = true,
  voiceLevel = 0,
  voiceRound = 0,
}: {
  followsCursor?: boolean;
  voiceLevel?: number;
  voiceRound?: number;
} = {}) {
  const handleRef = { current: null as Live2DStageHandle | null };
  const speechLevelRef = { current: 0 };
  const speechRoundRef = { current: 0 };
  const voiceLevelRef = { current: voiceLevel };
  const view = render(
    <UtopiaLive2DStage
      handleRef={handleRef}
      speechLevelRef={speechLevelRef}
      speechRoundRef={speechRoundRef}
      voiceLevelRef={voiceLevelRef}
      voiceRoundRef={{ current: voiceRound }}
      followCursorRef={{ current: followsCursor }}
      reactionExpression="shy"
    />,
  );
  return { ...view, handleRef, voiceLevelRef, speechLevelRef, speechRoundRef };
}

async function renderReadyStage(options?: Parameters<typeof renderStage>[0]) {
  const view = renderStage(options);
  const canvas = await screen.findByRole("img", { name: "ゆーとぴあちゃん" });
  return { ...view, canvas, model: engine.models[0] };
}

function firePointer(
  target: EventTarget,
  type: string,
  init: { clientX?: number; clientY?: number; pointerType?: string } = {},
) {
  const event = new MouseEvent(type, { bubbles: true, ...init });
  Object.assign(event, { isPrimary: true, pointerType: init.pointerType ?? "mouse" });
  act(() => {
    target.dispatchEvent(event);
  });
}

/** エンジンの 1 フレーム。保存した値を次のフレームへ引き継ぐ所まで、実物の順序に合わせる */
function runFrames(
  model: FakeModelState,
  {
    seconds,
    writeMotion,
    writeExpression = () => {},
  }: { seconds: number; writeMotion?: () => void; writeExpression?: () => void },
) {
  let drawn = new Map<string, number>();
  for (let frame = 0; frame < seconds * 60; frame++) {
    model.elapsedTime += 1000 / 60;
    model.internalModel?.emit("beforeMotionUpdate");
    writeMotion?.();
    model.internalModel?.emit("afterMotionUpdate");
    const saved = new Map(model.values);
    writeExpression();
    // 実物の自動まばたきは、モーションが値を書かなかったフレームだけ、表情のあとに両目を上書きする
    if (!writeMotion && model.blinksAutomatically) {
      model.values.set("ParamEyeLOpen", 1);
      model.values.set("ParamEyeROpen", 1);
    }
    model.internalModel?.emit("beforeModelUpdate");
    drawn = new Map(model.values);
    for (const id of parameterIds) {
      model.values.set(id, saved.get(id) ?? 0);
    }
  }
  return drawn;
}

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches }));
}

beforeEach(() => {
  engine.setup = () => Promise.resolve();
  engine.loadsInternalModel = true;
  engine.models.length = 0;
  engine.apps.length = 0;
  stubReducedMotion(false);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as unknown as ReturnType<HTMLCanvasElement["getContext"]>,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("触れたときの反応", () => {
  it.each([
    { name: "髪", clientX: 50, clientY: 15, motion: "Shake", expression: "shy" },
    { name: "前髪のかかる額", clientX: 50, clientY: 35, motion: "Shake", expression: "shy" },
    { name: "顔", clientX: 50, clientY: 60, motion: "Nod", expression: null },
  ])("$name に触れると $motion で返す", async ({ clientX, clientY, motion, expression }) => {
    const { canvas, model } = await renderReadyStage();
    firePointer(canvas, "pointerdown", { clientX, clientY });
    expect(model.motion.mock.calls).toEqual([[motion]]);
    expect(model.expression.mock.calls).toEqual(expression ? [[expression]] : []);
  });

  it.each([
    { name: "頭の横の余白", clientX: 5, clientY: 15 },
    { name: "胴", clientX: 50, clientY: 90 },
  ])("$name に触れても反応しない", async ({ clientX, clientY }) => {
    const { canvas, model } = await renderReadyStage();
    firePointer(canvas, "pointerdown", { clientX, clientY });
    expect(model.motion).not.toHaveBeenCalled();
    expect(model.expression).not.toHaveBeenCalled();
  });

  it("動きを減らす設定では表情だけで返す", async () => {
    stubReducedMotion(true);
    const { canvas, model } = await renderReadyStage();
    firePointer(canvas, "pointerdown", { clientX: 50, clientY: 15 });
    expect(model.expression).toHaveBeenCalledWith("shy");
    expect(model.motion).not.toHaveBeenCalled();
  });
});

describe("視線", () => {
  it("読み上げの句間は正面を保ち、話し終えてから追従する", async () => {
    const { model, speechLevelRef } = await renderReadyStage();
    speechLevelRef.current = 0.7;
    firePointer(window, "pointermove", { clientX: 900, clientY: 52 });
    runFrames(model, { seconds: 0.3 });
    speechLevelRef.current = 0;
    const pause = runFrames(model, { seconds: 0.35 });
    expect(pause.get("ParamAngleX")).toBe(0);
    expect(pause.get("ParamMouthOpenY")).toBeLessThan(0.05);
    expect(runFrames(model, { seconds: 2 }).get("ParamAngleX")).toBeGreaterThan(7);
  });

  it("カーソルの方を向き、ページの外へ出ると正面へ戻る", async () => {
    const { model } = await renderReadyStage();
    firePointer(window, "pointermove", { clientX: 900, clientY: 52 });
    expect(runFrames(model, { seconds: 3 }).get("ParamAngleX")).toBeGreaterThan(7);
    firePointer(document.documentElement, "pointerleave");
    expect(runFrames(model, { seconds: 3 }).get("ParamAngleX")).toBeCloseTo(0, 2);
  });

  it("ウィンドウがフォーカスを失うと正面へ戻る", async () => {
    const { model } = await renderReadyStage();
    firePointer(window, "pointermove", { clientX: 900, clientY: 52 });
    runFrames(model, { seconds: 3 });
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(runFrames(model, { seconds: 3 }).get("ParamAngleX")).toBeCloseTo(0, 2);
  });

  it("指を離しても少しの間は見続けてから戻る", async () => {
    const { model } = await renderReadyStage();
    const touch = { clientX: 900, clientY: 52, pointerType: "touch" };
    firePointer(window, "pointerdown", touch);
    runFrames(model, { seconds: 3 });
    firePointer(window, "pointerup", touch);
    firePointer(document.documentElement, "pointerleave", touch);
    expect(runFrames(model, { seconds: 0.5 }).get("ParamAngleX")).toBeGreaterThan(7);
    expect(runFrames(model, { seconds: 4 }).get("ParamAngleX")).toBeCloseTo(0, 2);
  });

  it("追従が無効なら首を動かさない", async () => {
    const { model } = await renderReadyStage({ followsCursor: false });
    firePointer(window, "pointermove", { clientX: 900, clientY: 52 });
    expect(runFrames(model, { seconds: 3 }).get("ParamAngleX")).toBe(0);
  });

  it("モーションが書かない間も足した値が積み重ならず、モーションには元の値を渡す", async () => {
    const { model } = await renderReadyStage();
    firePointer(window, "pointermove", { clientX: 900, clientY: 52 });
    runFrames(model, { seconds: 1, writeMotion: () => model.values.set("ParamAngleX", 5) });
    const seenByMotion: (number | undefined)[] = [];
    const drawn = runFrames(model, {
      seconds: 5,
      writeMotion: () => seenByMotion.push(model.values.get("ParamAngleX")),
    });
    expect(new Set(seenByMotion)).toEqual(new Set([5]));
    expect(drawn.get("ParamAngleX")).toBeGreaterThan(12);
    expect(drawn.get("ParamAngleX")).toBeLessThanOrEqual(13);
  });
});

describe("まぶた", () => {
  function writeEyes(
    model: FakeModelState,
    { left, right, gazeY }: { left: number; right: number; gazeY: number },
  ) {
    model.values.set("ParamEyeLOpen", left);
    model.values.set("ParamEyeROpen", right);
    model.values.set("ParamEyeBallY", gazeY);
  }

  it.each([
    { name: "ウインク", left: 0, right: 1 },
    { name: "にっこり", left: 0, right: 0 },
  ])("モーションの継ぎ目でも$nameの目を開かない", async ({ left, right }) => {
    const { model } = await renderReadyStage({ followsCursor: false });
    const drawn = runFrames(model, {
      seconds: 1 / 60,
      writeExpression: () => writeEyes(model, { left, right, gazeY: 0 }),
    });
    expect(drawn.get("ParamEyeLOpen")).toBe(left);
    expect(drawn.get("ParamEyeROpen")).toBe(right);
  });

  it.each([
    { name: "正面では変えない", gazeY: 0, left: 1, right: 1, expected: [1, 1] },
    { name: "上向きでは変えない", gazeY: 1, left: 1, right: 0.5, expected: [1, 0.5] },
    {
      name: "下向きの深さに合わせて狭める",
      gazeY: -0.5,
      left: 1,
      right: 0.5,
      expected: [0.92, 0.46],
    },
    { name: "狭める量は 16% まで", gazeY: -2, left: 1, right: 1, expected: [0.84, 0.84] },
    { name: "ウインクの閉じた目は閉じたまま", gazeY: -1, left: 0, right: 1, expected: [0, 0.84] },
  ])("$name", async ({ gazeY, left, right, expected }) => {
    const { model } = await renderReadyStage({ followsCursor: false });
    const drawn = runFrames(model, {
      seconds: 1 / 60,
      writeExpression: () => writeEyes(model, { left, right, gazeY }),
    });
    expect(drawn.get("ParamEyeLOpen")).toBeCloseTo(expected[0], 5);
    expect(drawn.get("ParamEyeROpen")).toBeCloseTo(expected[1], 5);
  });

  it("下を見続けても狭める量が積み重ならない", async () => {
    const { model } = await renderReadyStage();
    writeEyes(model, { left: 1, right: 1, gazeY: 0 });
    firePointer(window, "pointermove", { clientX: 50, clientY: 900 });
    const drawn = runFrames(model, { seconds: 5 });
    expect(drawn.get("ParamEyeLOpen")).toBeLessThan(0.95);
    expect(drawn.get("ParamEyeLOpen")).toBeGreaterThanOrEqual(0.84);
    expect(drawn.get("ParamEyeROpen")).toBe(drawn.get("ParamEyeLOpen"));
  });

  it("動きを減らす設定では下を見てもまぶたを連動させない", async () => {
    stubReducedMotion(true);
    const { model } = await renderReadyStage();
    writeEyes(model, { left: 1, right: 1, gazeY: 0 });
    firePointer(window, "pointermove", { clientX: 50, clientY: 900 });
    const drawn = runFrames(model, { seconds: 3 });
    expect(drawn.get("ParamEyeBallY")).toBeLessThan(-0.5);
    expect(drawn.get("ParamEyeLOpen")).toBe(1);
    expect(drawn.get("ParamEyeROpen")).toBe(1);
  });
});

describe("口", () => {
  it("声の大きさまで開く", async () => {
    const { model } = await renderReadyStage({ voiceLevel: 0.6 });
    expect(runFrames(model, { seconds: 1 }).get("ParamMouthOpenY")).toBeCloseTo(0.6, 3);
  });

  it("にっこりしたまま小声で話しても唇が動き、声が止まると笑顔に戻る", async () => {
    const { model, voiceLevelRef } = await renderReadyStage({ voiceLevel: 0.3 });
    const grin = () => model.values.set("ParamMouthOpenY", 0.62);
    const opening = () =>
      runFrames(model, { seconds: 1, writeExpression: grin }).get("ParamMouthOpenY");
    expect(opening()).toBeGreaterThan(0.62);
    expect(opening()).toBeLessThan(1);
    voiceLevelRef.current = 0;
    expect(opening()).toBeCloseTo(0.62, 3);
  });

  it("表情が大きく開けた口は、小さい声で閉じない", async () => {
    const { model } = await renderReadyStage({ voiceLevel: 0.3 });
    const drawn = runFrames(model, {
      seconds: 1,
      writeExpression: () => model.values.set("ParamMouthOpenY", 1),
    });
    expect(drawn.get("ParamMouthOpenY")).toBe(1);
  });
});

describe("口のすぼめ", () => {
  it("マイクの響きに合わせてすぼめ、積み重ならず、声が止まると 0 に戻る", async () => {
    const { model, voiceLevelRef } = await renderReadyStage({ voiceLevel: 0.6, voiceRound: 0.7 });
    expect(runFrames(model, { seconds: 1 }).get("ParamMouthRound")).toBeCloseTo(0.7, 3);
    expect(runFrames(model, { seconds: 5 }).get("ParamMouthRound")).toBeCloseTo(0.7, 3);
    voiceLevelRef.current = 0;
    expect(runFrames(model, { seconds: 1 }).get("ParamMouthRound")).toBe(0);
  });

  it("マイクと読み上げが重なったら、大きいほうの響きに合わせる", async () => {
    const { model, speechLevelRef, speechRoundRef } = await renderReadyStage({
      voiceLevel: 0.4,
      voiceRound: 1,
    });
    speechLevelRef.current = 0.8;
    speechRoundRef.current = 0.2;
    expect(runFrames(model, { seconds: 1 }).get("ParamMouthRound")).toBeCloseTo(0.2, 3);
    speechLevelRef.current = 0.3;
    expect(runFrames(model, { seconds: 1 }).get("ParamMouthRound")).toBeCloseTo(1, 3);
  });

  it.each([
    { name: "驚きの丸い口が出ている間はすぼめない", surprise: 1, form: 0, expected: 0 },
    { name: "驚きへの切り替え中は残りの分だけすぼめる", surprise: 0.25, form: 0, expected: 0.75 },
    { name: "笑顔では控えめにすぼめる", surprise: 0, form: 1, expected: 0.6 },
    { name: "むすっとした口ではそのまますぼめる", surprise: 0, form: -1, expected: 1 },
  ])("$name", async ({ surprise, form, expected }) => {
    const { model } = await renderReadyStage({ voiceLevel: 0.8, voiceRound: 1 });
    const drawn = runFrames(model, {
      seconds: 1,
      writeExpression: () => {
        model.values.set("ParamMouthO", surprise);
        model.values.set("ParamMouthForm", form);
      },
    });
    expect(drawn.get("ParamMouthRound")).toBeCloseTo(expected, 3);
    expect(drawn.get("ParamMouthO")).toBe(surprise);
  });
});

describe("声の強弱への反応", () => {
  it("眉と頭に足した値が積み重ならず、話し続けると元の姿勢に戻る", async () => {
    const { model } = await renderReadyStage({ voiceLevel: 0.8 });
    const accent = runFrames(model, { seconds: 0.5 });
    expect(accent.get("ParamBrowLY")).toBeGreaterThan(0.1);
    expect(accent.get("ParamAngleY")).toBeLessThan(-1);
    const steady = runFrames(model, { seconds: 6 });
    expect(steady.get("ParamBrowLY")).toBeCloseTo(0, 2);
    expect(steady.get("ParamAngleY")).toBeCloseTo(0, 2);
  });
});

describe("破棄", () => {
  it("アンマウントでモデルと描画先を破棄し、操作を受け付けなくする", async () => {
    const { model, handleRef, unmount } = await renderReadyStage();
    expect(model.automator.autoUpdate).toBe(true);
    expect(handleRef.current).not.toBeNull();
    unmount();
    expect(model.destroy).toHaveBeenCalledTimes(1);
    expect(engine.apps[0].destroy).toHaveBeenCalledTimes(1);
    expect(handleRef.current).toBeNull();
  });

  it("読み込み中にアンマウントしても、読み込み後にすべて破棄する", async () => {
    let finishLoading = () => {};
    engine.setup = () =>
      new Promise((resolve) => {
        finishLoading = resolve;
      });
    const { unmount } = renderStage();
    await waitFor(() => expect(engine.models[0]?.internalModel).toBeDefined());
    unmount();
    finishLoading();
    await waitFor(() => expect(engine.apps[0].destroy).toHaveBeenCalledTimes(1));
    expect(engine.models[0].destroy).toHaveBeenCalledTimes(1);
    expect(engine.models[0].automator.autoUpdate).toBe(false);
    expect(document.querySelector("canvas")).toBeNull();
  });

  it.each([
    { name: "中身ができる前", loadsInternalModel: false },
    { name: "中身ができた後", loadsInternalModel: true },
  ])("$name に読み込みが失敗したら破棄して静止画を出す", async ({ loadsInternalModel }) => {
    engine.loadsInternalModel = loadsInternalModel;
    engine.setup = () => Promise.reject(new Error("読み込み失敗"));
    renderStage();
    expect(await screen.findByText(/静止画で表示しています/)).toBeInTheDocument();
    const [model] = engine.models;
    expect(model.destroy).toHaveBeenCalledTimes(loadsInternalModel ? 1 : 0);
    expect(model.automator.destroy).toHaveBeenCalledTimes(loadsInternalModel ? 0 : 1);
    expect(engine.apps[0].destroy).toHaveBeenCalledTimes(1);
  });
});
