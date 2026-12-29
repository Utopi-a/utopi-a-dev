import { describe, expect, it } from "vitest";
import {
  createUtopiaMotionController,
  getGazeDirection,
  isPointOnMesh,
} from "@/features/utopia-live2d/utopia-motion-controller";

const RIGHT = { x: 1, y: 0 };

function createMotion({ random = () => 0.5 }: { random?: () => number } = {}) {
  const controller = createUtopiaMotionController({ random });
  return {
    ...controller,
    run({
      seconds,
      fps = 60,
      followsGaze = true,
      voiceLevel = 0,
      reducedMotion = false,
    }: {
      seconds: number;
      fps?: number;
      followsGaze?: boolean;
      voiceLevel?: number;
      reducedMotion?: boolean;
    }) {
      const frames = Math.round(seconds * fps);
      let pose = controller.advance({ seconds: 0, followsGaze, voiceLevel, reducedMotion });
      for (let frame = 0; frame < frames; frame++) {
        pose = controller.advance({ seconds: 1 / fps, followsGaze, voiceLevel, reducedMotion });
      }
      return pose;
    },
  };
}

describe("視線の追従", () => {
  it("目、首、体の順に向く", () => {
    const motion = createMotion();
    motion.lookAt(RIGHT);
    const early = motion.run({ seconds: 0.15 }).offsets;
    const settled = motion.run({ seconds: 4 }).offsets;
    const progress = (id: keyof typeof early) => early[id] / settled[id];

    expect(progress("ParamEyeBallX")).toBeGreaterThan(0.9);
    expect(progress("ParamAngleX")).toBeLessThan(0.4);
    expect(progress("ParamBodyAngleX")).toBeLessThan(progress("ParamAngleX"));
    expect(settled.ParamAngleX).toBeCloseTo(8, 3);
    expect(settled.ParamBodyAngleX).toBeCloseTo(2.5, 3);
  });

  it("フレームレートが変わっても同じ速さで動く", () => {
    const poses = [15, 60, 120].map((fps) => {
      const motion = createMotion();
      motion.lookAt({ x: 0.6, y: -0.4 });
      return motion.run({ seconds: 0.4, fps, voiceLevel: 0.7 });
    });
    for (const pose of poses.slice(1)) {
      expect(pose.mouthOpen).toBeCloseTo(poses[0].mouthOpen, 6);
      expect(pose.offsets.ParamEyeBallX).toBeCloseTo(poses[0].offsets.ParamEyeBallX, 6);
      expect(pose.offsets.ParamAngleY).toBeCloseTo(poses[0].offsets.ParamAngleY, 6);
    }
  });

  it("間が空いたフレームでも行き過ぎない", () => {
    const motion = createMotion();
    motion.lookAt(RIGHT);
    const pose = motion.run({ seconds: 5, fps: 0.2 });
    expect(pose.offsets.ParamAngleX).toBeGreaterThan(7.9);
    expect(pose.offsets.ParamAngleX).toBeLessThanOrEqual(8);
  });

  it("追従が無効の間はカーソルを見ず、有効に戻すと今の位置を見る", () => {
    const motion = createMotion();
    motion.lookAt(RIGHT);
    expect(motion.run({ seconds: 1, followsGaze: false }).offsets.ParamAngleX).toBe(0);
    expect(motion.run({ seconds: 3 }).offsets.ParamAngleX).toBeCloseTo(8, 3);
  });

  it("離したあと少し見続けてから正面へ戻る", () => {
    const motion = createMotion();
    motion.lookAt(RIGHT);
    motion.run({ seconds: 3 });
    motion.releaseGaze({ holdSeconds: 0.8 });
    expect(motion.run({ seconds: 0.7 }).offsets.ParamAngleX).toBeCloseTo(8, 3);
    const returned = motion.run({ seconds: 4 }).offsets;
    expect(returned.ParamAngleX).toBeCloseTo(0, 3);
    expect(returned.ParamEyeBallX).toBeCloseTo(0, 3);
  });

  it("離した直後に触れ直すと、そのまま見続ける", () => {
    const motion = createMotion();
    motion.lookAt(RIGHT);
    motion.releaseGaze({ holdSeconds: 0.1 });
    motion.lookAt(RIGHT);
    expect(motion.run({ seconds: 3 }).offsets.ParamAngleX).toBeCloseTo(8, 3);
  });
});

describe("待機中の目の動き", () => {
  it("目だけが小さく動き、首と体は動かさない", () => {
    const { offsets } = createMotion({ random: () => 1 }).run({ seconds: 2 });
    expect(offsets.ParamEyeBallX).toBeGreaterThan(0.05);
    expect(offsets.ParamEyeBallX).toBeLessThan(0.15);
    expect(offsets.ParamAngleX).toBe(0);
    expect(offsets.ParamBodyAngleX).toBe(0);
  });
});

describe("動きを減らす設定", () => {
  it("カーソルは目だけで追い、首と体と待機中の目は動かさない", () => {
    const motion = createMotion({ random: () => 1 });
    expect(motion.run({ seconds: 3, reducedMotion: true }).offsets.ParamEyeBallX).toBe(0);
    motion.lookAt(RIGHT);
    const { offsets } = motion.run({ seconds: 3, reducedMotion: true });
    expect(offsets.ParamEyeBallX).toBeCloseTo(0.9, 3);
    expect(offsets.ParamAngleX).toBe(0);
    expect(offsets.ParamBodyAngleX).toBe(0);
  });
});

describe("口の開き", () => {
  it("開くほうが閉じるより速く、声が止まると閉じる", () => {
    const motion = createMotion();
    const opened = motion.run({ seconds: 0.05, voiceLevel: 1 }).mouthOpen;
    motion.run({ seconds: 1, voiceLevel: 1 });
    const closed = 1 - motion.run({ seconds: 0.05 }).mouthOpen;
    expect(opened).toBeGreaterThan(closed);
    expect(motion.run({ seconds: 1 }).mouthOpen).toBeCloseTo(0, 3);
  });
});

describe("getGazeDirection", () => {
  const origin = { x: 100, y: 100 };

  it("画面の右と上を正にする", () => {
    const direction = getGazeDirection({ origin, point: { x: 150, y: 50 }, reach: 100 });
    expect(direction.x).toBeGreaterThan(0);
    expect(direction.y).toBeGreaterThan(0);
  });

  it("どれだけ離れても向きの大きさは 1 を超えない", () => {
    const { x, y } = getGazeDirection({ origin, point: { x: 1e5, y: 1e5 }, reach: 100 });
    expect(Math.hypot(x, y)).toBeGreaterThan(0.99);
    expect(Math.hypot(x, y)).toBeLessThanOrEqual(1);
  });
});

describe("isPointOnMesh", () => {
  // 右上が欠けた四角（左下の三角形だけ）と、面積のない三角形
  const mesh = { vertices: [0, 0, 0, 10, 10, 10, 20, 0], indices: [0, 1, 2, 0, 0, 3] };

  it.each([
    { name: "三角形の内側", point: { x: 2, y: 8 }, expected: true },
    { name: "外接矩形の中だがメッシュの外", point: { x: 8, y: 2 }, expected: false },
    { name: "面積のない三角形の線上", point: { x: 15, y: 0 }, expected: false },
  ])("$name は $expected", ({ point, expected }) => {
    expect(isPointOnMesh({ point, ...mesh })).toBe(expected);
    const reversed = { ...mesh, indices: mesh.indices.toReversed() };
    expect(isPointOnMesh({ point, ...reversed })).toBe(expected);
  });
});
