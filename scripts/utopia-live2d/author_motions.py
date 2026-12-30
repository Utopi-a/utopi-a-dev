"""待機・うなずき・頭を撫でられた反応のモーションを、手付けのキーから書き出す。

    python3 author_motions.py <出力先ディレクトリ>

キーは (秒, 値)。間は行き過ぎのない滑らかな曲線でつなぐ。
目線・眉・口・頬は、カーソル追従・表情・口パクが使うので動かさない。
"""
import json
import sys
from pathlib import Path

FPS = 30.0
Keys = list[tuple[float, float]]

IDLE_SECONDS = 32.0
# エンジンはループのたびにフェードインをやり直し、その間は動きが遅れる。
# 継ぎ目の前後を静止に近い中立の姿勢にして、遅れても見た目が変わらないようにしている
IDLE_ANGLE_X: Keys = [
    (0, 0), (2.3, 0.5), (3.5, 7.2), (4.6, 6.2), (7.5, 5.4), (9.0, -3.8), (10.1, -6.4), (13.2, -5.2),
    (14.5, 0.8), (17.0, 1.6), (18.3, -2.2), (20.7, -1.4), (22.0, 5.6), (24.9, 4.4), (26.4, -1.8),
    (28.6, -1.1), (30.4, 0), (IDLE_SECONDS, 0),
]
IDLE_ANGLE_Y: Keys = [
    (0, 0), (1.7, -0.3), (2.9, -2.2), (3.8, 1.8), (6.4, 0.9), (8.4, -2.8), (10.4, 1.4), (12.4, 2.0),
    (14.0, -2.4), (16.1, -3.4), (17.4, 1.2), (20.1, 0.5), (21.4, -2.0), (22.8, 2.6), (25.2, 1.5),
    (26.9, -1.8), (29.7, 0), (IDLE_SECONDS, 0),
]
# 傾きは首の向きと連動させない。向きを保ったまま首をかしげる所（7 秒・23 秒）を入れている
IDLE_ANGLE_Z: Keys = [
    (0, 0), (2.8, 0.3), (4.3, -2.4), (6.0, -0.8), (7.2, 2.2), (9.3, 1.6), (11.2, 5.2), (12.9, 4.2),
    (15.1, -1.8), (17.7, -2.6), (19.6, 1.6), (21.6, 2.3), (23.3, 3.4), (24.7, -1.4), (27.0, -2.0),
    (30.1, 0), (IDLE_SECONDS, 0),
]
IDLE_BODY_X: Keys = [
    (0, 0), (2.7, 0.1), (4.2, 1.9), (7.9, 1.5), (10.7, -2.0), (13.7, -1.5), (15.4, 0.4), (18.9, -0.5),
    (21.1, -0.2), (22.8, 1.6), (25.4, 1.2), (27.3, -0.5), (30.6, 0), (IDLE_SECONDS, 0),
]
# 重心の移し替え。首より回数を少なくし、首と同じ拍で揺れないようにする
IDLE_BODY_Z: Keys = [
    (0, 0), (1.9, -0.1), (5.6, -1.4), (8.2, -1.2), (12.0, 1.5), (16.6, 1.1), (20.4, -0.6), (22.4, -0.3),
    (25.6, 1.1), (28.3, 0.8), (30.8, 0), (IDLE_SECONDS, 0),
]
# (吸い始め, 吐き終わり, 深さ)。途中の 1 回だけ深い息にする
IDLE_BREATHS = [
    (0.4, 4.0, 0.72), (4.2, 8.1, 0.80), (8.4, 11.9, 0.68), (12.3, 16.0, 0.76), (16.3, 21.2, 1.0),
    (21.9, 25.4, 0.66), (25.6, 29.0, 0.78), (29.1, 31.3, 0.5),
]
# (閉じ始め, 開き終わるまでの秒, 閉じたときの開き)。首を振り向ける所に重ね、二連のまばたきと浅いまばたきを混ぜる。
IDLE_BLINKS = [
    (2.75, 0.30, 0), (6.3, 0.24, 0.28), (8.35, 0.33, 0), (12.75, 0.25, 0), (13.12, 0.27, 0),
    (17.05, 0.32, 0), (21.3, 0.29, 0), (23.9, 0.23, 0.35), (26.0, 0.31, 0), (29.35, 0.28, 0),
]

NOD_SECONDS = 2.3
NOD: dict[str, Keys] = {
    # 軽く顎を上げてから深く 1 回、小さくもう 1 回の「うんうん」
    "ParamAngleY": [
        (0, 0), (0.18, 2.4), (0.50, -14.5), (0.58, -14.0), (0.88, 1.6), (1.14, -6.5), (1.48, 1.0),
        (1.82, 0), (NOD_SECONDS, 0),
    ],
    "ParamAngleX": [(0, 0), (0.54, 1.8), (1.20, 1.2), (1.78, 0), (NOD_SECONDS, 0)],
    "ParamAngleZ": [(0, 0), (0.24, -0.5), (0.68, 2.4), (1.30, 1.7), (1.85, 0), (NOD_SECONDS, 0)],
    "ParamBodyAngleX": [(0, 0), (0.70, 0.6), (1.86, 0), (NOD_SECONDS, 0)],
    "ParamBodyAngleY": [
        (0, 0), (0.24, 0.5), (0.62, -3.2), (1.02, 0.4), (1.27, -1.4), (1.62, 0.2), (1.90, 0),
        (NOD_SECONDS, 0),
    ],
    "ParamBodyAngleZ": [(0, 0), (0.80, -0.7), (1.88, 0), (NOD_SECONDS, 0)],
    "ParamBreath": [(0, 0), (0.42, 0.45), (1.75, 0), (NOD_SECONDS, 0)],
    "ParamEyeOpen": [
        (0, 1), (0.28, 1), (0.40, 0), (0.54, 0), (0.76, 1), (NOD_SECONDS, 1),
    ],
}

SHAKE_SECONDS = 2.8
# モデル側のグループ名は Shake だが、頭を撫でたときの反応に使う。
# 首を横に振ると嫌がって見えるので、手に頭を預けて傾き、小さくすり寄る動きにする
SHAKE: dict[str, Keys] = {
    "ParamAngleY": [
        (0, 0), (0.34, -6.5), (0.72, -4.6), (1.06, -6.0), (1.55, -3.6), (1.98, 2.2), (2.34, 0),
        (SHAKE_SECONDS, 0),
    ],
    "ParamAngleZ": [
        (0, 0), (0.12, -0.6), (0.56, 7.5), (0.94, 3.8), (1.32, 6.8), (1.86, 2.4), (2.38, 0),
        (SHAKE_SECONDS, 0),
    ],
    "ParamAngleX": [
        (0, 0), (0.44, -3.8), (0.80, 2.6), (1.18, -2.8), (1.66, 1.2), (2.30, 0), (SHAKE_SECONDS, 0),
    ],
    "ParamBodyAngleX": [(0, 0), (0.62, -1.3), (1.02, 0.4), (1.44, -0.8), (2.36, 0), (SHAKE_SECONDS, 0)],
    "ParamBodyAngleY": [(0, 0), (0.46, -2.4), (1.24, -1.6), (2.08, 0.9), (2.42, 0), (SHAKE_SECONDS, 0)],
    "ParamBodyAngleZ": [(0, 0), (0.76, 2.2), (1.52, 1.6), (2.40, 0), (SHAKE_SECONDS, 0)],
    "ParamBreath": [(0, 0), (0.60, 0.6), (1.40, 0.4), (2.32, 0), (SHAKE_SECONDS, 0)],
    "ParamEyeOpen": [(0, 1), (0.16, 1), (0.34, 0), (1.58, 0), (1.84, 1), (SHAKE_SECONDS, 1)],
}


def breath_keys(*, breaths: list[tuple[float, float, float]], delay: float, scale: float) -> Keys:
    keys: Keys = [(0, 0)]
    for start, end, depth in breaths:
        # 吸うほうを吐くより短くする
        peak = start + (end - start) * 0.4
        keys += [(start + delay, 0), (peak + delay, depth * scale), (end + delay, 0)]
    return keys + [(IDLE_SECONDS, 0)]


def blink_keys(*, blinks: list[tuple[float, float, float]]) -> Keys:
    keys: Keys = [(0, 1)]
    for start, length, opening in blinks:
        bottom = start + length * 0.32
        keys += [(start, 1), (bottom, opening)]
        # まぶたが触れたときだけ閉じたまま一拍置く。
        if opening == 0:
            keys.append((bottom + 0.035, 0))
        keys.append((start + length, 1))
    return keys + [(IDLE_SECONDS, 1)]


def idle_curves() -> dict[str, Keys]:
    return {
        "ParamAngleX": IDLE_ANGLE_X,
        "ParamAngleY": IDLE_ANGLE_Y,
        "ParamAngleZ": IDLE_ANGLE_Z,
        "ParamBodyAngleX": IDLE_BODY_X,
        "ParamBodyAngleY": breath_keys(breaths=IDLE_BREATHS, delay=0.14, scale=1.5),
        "ParamBodyAngleZ": IDLE_BODY_Z,
        "ParamBreath": breath_keys(breaths=IDLE_BREATHS, delay=0, scale=1),
        "ParamEyeOpen": blink_keys(blinks=IDLE_BLINKS),
    }


def key_slopes(*, keys: Keys) -> list[float]:
    """各キーでの傾き。山・谷と両端は 0、途中は前後の傾きの調和平均（キーの値を行き過ぎない）。"""
    rates = [(v1 - v0) / (t1 - t0) for (t0, v0), (t1, v1) in zip(keys, keys[1:])]
    inner = [2 * a * b / (a + b) if a * b > 0 else 0.0 for a, b in zip(rates, rates[1:])]
    return [0.0, *inner, 0.0]


def bezier_segments(*, keys: Keys) -> list[float]:
    slopes = key_slopes(keys=keys)
    segments = [float(keys[0][0]), float(keys[0][1])]
    for (t0, v0), (t1, v1), s0, s1 in zip(keys, keys[1:], slopes, slopes[1:]):
        # AreBeziersRestricted のモーションは、制御点の時刻が区間の 3 等分にある前提で再生される
        third = (t1 - t0) / 3
        segments += [1, t0 + third, v0 + s0 * third, t1 - third, v1 - s1 * third, t1, v1]
    return [round(number, 5) for number in segments]


def motion_json(*, curves: dict[str, Keys], seconds: float, loop: bool, fade_in: float, fade_out: float) -> dict:
    by_parameter: dict[str, Keys] = {}
    for parameter, keys in curves.items():
        if parameter == "ParamEyeOpen":
            by_parameter |= {"ParamEyeLOpen": keys, "ParamEyeROpen": keys}
        else:
            by_parameter[parameter] = keys
    segment_count = sum(len(keys) - 1 for keys in by_parameter.values())
    return {
        "Version": 3,
        "Meta": {
            "Duration": seconds,
            "Fps": FPS,
            "FadeInTime": fade_in,
            "FadeOutTime": fade_out,
            "Loop": loop,
            "AreBeziersRestricted": True,
            "CurveCount": len(by_parameter),
            "TotalSegmentCount": segment_count,
            "TotalPointCount": segment_count * 3 + len(by_parameter),
            "UserDataCount": 0,
            "TotalUserDataSize": 0,
        },
        "Curves": [
            {"Target": "Parameter", "Id": parameter, "Segments": bezier_segments(keys=keys)}
            for parameter, keys in by_parameter.items()
        ],
    }


def build_motions() -> dict[str, dict]:
    # 途中で割り込まれた側の軸はその値のまま残るので、3 本とも同じ軸を持たせて必ず中立へ戻す
    return {
        "idle": motion_json(curves=idle_curves(), seconds=IDLE_SECONDS, loop=True, fade_in=0.8, fade_out=0.4),
        "nod": motion_json(curves=NOD, seconds=NOD_SECONDS, loop=False, fade_in=0.25, fade_out=0.4),
        "shake": motion_json(curves=SHAKE, seconds=SHAKE_SECONDS, loop=False, fade_in=0.25, fade_out=0.4),
    }


def main(output_dir: str):
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    for name, motion in build_motions().items():
        path = output / f"utopia.{name}.motion3.json"
        path.write_text(json.dumps(motion, indent=2) + "\n", encoding="utf-8")
        print(path)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("使い方: python3 author_motions.py <出力先ディレクトリ>")
    main(sys.argv[1])
