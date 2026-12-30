/**
 * 目・首・体は同じ向きを別々の速さで追う。目が先に着き、首、体の順に遅れてついてくる。
 * speed は臨界減衰ばねの角速度（1/秒）で、大きいほど速く着く
 */
const FOLLOW_SPEED = { eye: 20, head: 7, torso: 4 } as const;

/** 向き 1 あたりパラメータに足す量（目は -1〜1、角度は度）。待機モーションと呼吸の揺れに重なるので控えめにする */
const RANGE = {
  eye: 0.9,
  /** 首が向いた分だけ目を中央へ戻す量。目だけ横に張り付いたままにしない */
  eyeRecenter: 0.25,
  headX: 8,
  headY: 6,
  torsoX: 2.5,
  torsoY: 1,
} as const;

/** 誰も見ていないときに目だけが小さく動く範囲と、次に動くまでの秒数 */
const REST_GLANCE = { x: 0.12, y: 0.06, minSeconds: 1.2, maxSeconds: 3.6 } as const;

/** 口が開く・閉じるときの時定数（秒）。閉じるほうを遅くして、音の切れ目で口がばたつかないようにする */
const MOUTH_SECONDS = { open: 0.035, close: 0.09 } as const;

/** 口をすぼめる・戻すときの時定数（秒）。1 音（0.1〜0.15 秒）の中で形が決まり、測定の細かい揺れは残らない長さ */
const ROUND_SECONDS = 0.06;
/** すぼめ具合をそのまま使い始める声の大きさ。これより小さい声は雑音と区別しにくいので、割り引いて使う */
const ROUND_FULL_LEVEL = 0.15;

/**
 * 声の強調。すばやく追う値とゆっくり追う値の差を取るので、張った瞬間だけ動き、同じ大きさで話し続けると戻る。
 * 速さ（1/秒）は 1 音ごとの強弱をならす遅さにし、頭が細かく震えないようにする
 */
const EMPHASIS_SPEED = { voice: 6, average: 1.5 } as const;
/** 強調 1 あたりの量。頭は度で、下向きが負。眉は上げるだけで、声が弱まっても下げない */
const EMPHASIS_RANGE = { headY: -4, brow: 0.45 } as const;

/** 顔から見た向き。各軸 -1〜1 で、x は画面の右、y は上が正 */
export type GazeDirection = { x: number; y: number };

/** モーションが書いた値に足す量。キーはモデルのパラメータ ID */
export type MotionOffsets = {
  ParamEyeBallX: number;
  ParamEyeBallY: number;
  ParamAngleX: number;
  ParamAngleY: number;
  ParamBodyAngleX: number;
  ParamBodyAngleY: number;
  ParamBrowLY: number;
  ParamBrowRY: number;
};

type Follower = { value: number; velocity: number };

/** 臨界減衰ばねを厳密解で進める。フレームレートが変わっても、間が空いても同じ軌道になる */
function follow(
  follower: Follower,
  { target, speed, seconds }: { target: number; speed: number; seconds: number },
) {
  const distance = follower.value - target;
  const drift = (follower.velocity + speed * distance) * seconds;
  const decay = Math.exp(-speed * seconds);
  follower.value = target + (distance + drift) * decay;
  follower.velocity = (follower.velocity - speed * drift) * decay;
}

/** 指数的に近づける。止まったあとに微小な値が残らないよう、0 へ向かうときは最後に 0 で止める */
function approach({
  value,
  target,
  seconds,
  timeConstant,
}: {
  value: number;
  target: number;
  seconds: number;
  timeConstant: number;
}) {
  const next = target + (value - target) * Math.exp(-seconds / timeConstant);
  return target === 0 && next < 0.001 ? 0 : next;
}

function createFollowerPair() {
  const x: Follower = { value: 0, velocity: 0 };
  const y: Follower = { value: 0, velocity: 0 };
  return {
    x,
    y,
    follow({ target, speed, seconds }: { target: GazeDirection; speed: number; seconds: number }) {
      follow(x, { target: target.x, speed, seconds });
      follow(y, { target: target.y, speed, seconds });
    },
  };
}

const FRONT: GazeDirection = { x: 0, y: 0 };

export function createUtopiaMotionController({
  random = Math.random,
}: {
  random?: () => number;
} = {}) {
  const eye = createFollowerPair();
  const head = createFollowerPair();
  const torso = createFollowerPair();
  let gazeTarget: GazeDirection | null = null;
  let secondsUntilRelease = Number.POSITIVE_INFINITY;
  let restGlance = FRONT;
  let secondsUntilGlance: number = REST_GLANCE.minSeconds;
  let mouthOpen = 0;
  let mouthRound = 0;
  const voice: Follower = { value: 0, velocity: 0 };
  const averageVoice: Follower = { value: 0, velocity: 0 };

  function advanceRestGlance(seconds: number) {
    secondsUntilGlance -= seconds;
    if (secondsUntilGlance > 0) {
      return;
    }
    restGlance = {
      x: (random() * 2 - 1) * REST_GLANCE.x,
      y: (random() * 2 - 1) * REST_GLANCE.y,
    };
    secondsUntilGlance =
      REST_GLANCE.minSeconds + random() * (REST_GLANCE.maxSeconds - REST_GLANCE.minSeconds);
  }

  return {
    lookAt(direction: GazeDirection) {
      gazeTarget = direction;
      secondsUntilRelease = Number.POSITIVE_INFINITY;
    },
    /** 見るのをやめて正面へ戻る。holdSeconds の間は見たままにする */
    releaseGaze({ holdSeconds }: { holdSeconds: number }) {
      secondsUntilRelease = holdSeconds;
    },
    advance({
      seconds,
      followsGaze,
      voiceLevel,
      voiceRound,
      reducedMotion,
    }: {
      seconds: number;
      followsGaze: boolean;
      voiceLevel: number;
      /** 声の響きから見積もった口のすぼめ具合 0〜1 */
      voiceRound: number;
      reducedMotion: boolean;
    }): { offsets: MotionOffsets; mouthOpen: number; mouthRound: number } {
      secondsUntilRelease -= seconds;
      if (secondsUntilRelease <= 0) {
        gazeTarget = null;
      }
      const target = followsGaze ? gazeTarget : null;
      if (target || reducedMotion) {
        restGlance = FRONT;
        secondsUntilGlance = REST_GLANCE.minSeconds;
      } else {
        advanceRestGlance(seconds);
      }

      const bodyTarget = reducedMotion ? FRONT : (target ?? FRONT);
      eye.follow({ target: target ?? restGlance, speed: FOLLOW_SPEED.eye, seconds });
      head.follow({ target: bodyTarget, speed: FOLLOW_SPEED.head, seconds });
      torso.follow({ target: bodyTarget, speed: FOLLOW_SPEED.torso, seconds });

      mouthOpen = approach({
        value: mouthOpen,
        target: voiceLevel,
        seconds,
        timeConstant: voiceLevel > mouthOpen ? MOUTH_SECONDS.open : MOUTH_SECONDS.close,
      });
      mouthRound = approach({
        value: mouthRound,
        target: voiceRound * Math.min(1, voiceLevel / ROUND_FULL_LEVEL),
        seconds,
        timeConstant: ROUND_SECONDS,
      });

      const emphasisTarget = reducedMotion ? 0 : voiceLevel;
      follow(voice, { target: emphasisTarget, speed: EMPHASIS_SPEED.voice, seconds });
      follow(averageVoice, { target: emphasisTarget, speed: EMPHASIS_SPEED.average, seconds });
      const emphasis = voice.value - averageVoice.value;
      const browLift = Math.max(0, emphasis) * EMPHASIS_RANGE.brow;

      return {
        offsets: {
          ParamEyeBallX: eye.x.value * RANGE.eye - head.x.value * RANGE.eyeRecenter,
          ParamEyeBallY: eye.y.value * RANGE.eye - head.y.value * RANGE.eyeRecenter,
          ParamAngleX: head.x.value * RANGE.headX,
          ParamAngleY: head.y.value * RANGE.headY + emphasis * EMPHASIS_RANGE.headY,
          ParamBodyAngleX: torso.x.value * RANGE.torsoX,
          ParamBodyAngleY: torso.y.value * RANGE.torsoY,
          ParamBrowLY: browLift,
          ParamBrowRY: browLift,
        },
        mouthOpen,
        mouthRound,
      };
    },
  };
}

type Point = { x: number; y: number };

/**
 * 顔から見た点の向き。離れるほど 1 に近づくので、遠くのカーソルでも首が急に止まらない。
 * reach は向きがおよそ 0.7 になる距離
 */
export function getGazeDirection({
  origin,
  point,
  reach,
}: {
  origin: Point;
  point: Point;
  reach: number;
}): GazeDirection {
  const x = (point.x - origin.x) / reach;
  const y = (origin.y - point.y) / reach;
  const scale = 1 / Math.hypot(1, x, y);
  return { x: x * scale, y: y * scale };
}

/** Live2D のメッシュ（頂点は x, y の並び、indices は 3 つで 1 枚の三角形）の上に点があるか */
export function isPointOnMesh({
  point,
  vertices,
  indices,
}: {
  point: Point;
  vertices: ArrayLike<number>;
  indices: ArrayLike<number>;
}) {
  const sideOf = (from: number, to: number) =>
    (vertices[to * 2] - vertices[from * 2]) * (point.y - vertices[from * 2 + 1]) -
    (vertices[to * 2 + 1] - vertices[from * 2 + 1]) * (point.x - vertices[from * 2]);
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = indices[index];
    const b = indices[index + 1];
    const c = indices[index + 2];
    const sides = [sideOf(a, b), sideOf(b, c), sideOf(c, a)];
    // 面積のない三角形は、延長線上の点まで「上にある」と判定してしまうので除く
    const hasArea = sides[0] + sides[1] + sides[2] !== 0;
    if (hasArea && (sides.every((side) => side >= 0) || sides.every((side) => side <= 0))) {
      return true;
    }
  }
  return false;
}
