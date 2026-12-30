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
# 振り向きは 1 秒前後で済ませ、行き過ぎから少し戻って止まる。静止中も値をわずかに動かし、固まって見せない
IDLE_ANGLE_X: Keys = [
    (0, 0), (2.1, 0.2), (2.7, -0.5), (3.6, 7.2), (4.5, 6.3), (7.7, 5.9), (8.3, 6.4), (9.4, -4.6), (10.7, -6.4),
    (12.9, -5.9), (14.5, 0.9), (16.9, 1.2), (17.9, -2.2), (21.1, -1.7), (22.2, 5.6), (23.1, 4.9), (25.8, 4.5),
    (27.4, -1.8), (28.9, -1.4), (30.6, 0), (IDLE_SECONDS, 0),
]
# 振り向く途中で顎を引き、着いてから上げる。15〜17 秒は伏せたまま静止する
IDLE_ANGLE_Y: Keys = [
    (0, 0), (2.4, 0.3), (3.15, -2.2), (4.2, 1.6), (7.6, 1.1), (8.85, -2.8), (10.3, 1.3), (12.7, 1.7),
    (13.7, -1.6), (15.5, -3.4), (17.0, -3.0), (18.1, 1.0), (20.8, 0.7), (21.65, -2.0), (23.0, 2.6), (25.6, 2.0),
    (26.7, -1.6), (28.9, -1.0), (30.4, 0), (IDLE_SECONDS, 0),
]
# 傾きは首の向きと連動させない。向きを保ったまま首をかしげる所（7 秒・23 秒）を入れている
IDLE_ANGLE_Z: Keys = [
    (0, 0), (2.9, 0.3), (4.1, -2.4), (6.1, -2.0), (7.2, 2.2), (9.1, 1.8), (11.4, 5.2), (13.1, 4.7),
    (15.0, -1.7), (17.3, -2.6), (18.5, -2.3), (19.8, 1.6), (22.9, 1.9), (23.9, 3.4), (25.5, 2.9), (27.3, -2.0),
    (28.8, -1.7), (30.5, 0), (IDLE_SECONDS, 0),
]
# 首が着いたあとから、首より長い時間をかけて付いていく
IDLE_BODY_X: Keys = [
    (0, 0), (2.9, -0.1), (4.7, 1.9), (8.6, 1.6), (11.1, -2.0), (13.7, -1.7), (15.8, 0.4), (17.8, 0.3),
    (19.4, -0.5), (21.7, -0.4), (23.4, 1.6), (26.3, 1.3), (28.4, -0.5), (30.9, 0), (IDLE_SECONDS, 0),
]
# 重心の移し替えは 4 回だけ。反対側へわずかに溜めてから移り、少し戻った所で落ち着く
IDLE_BODY_Z: Keys = [
    (0, 0), (4.7, 0.15), (6.7, -1.4), (7.9, -1.1), (11.3, -1.3), (13.7, 1.5), (15.1, 1.15), (18.8, 1.3),
    (21.0, -0.6), (24.4, -0.4), (26.5, 1.1), (28.4, 0.9), (31.0, 0), (IDLE_SECONDS, 0),
]
# (吸い始め, 吐き終わり, 深さ)。途中の 1 回だけ深い息にする。次に吸うまでの間も一定にしない
IDLE_BREATHS = [
    (0.4, 3.7, 0.72), (4.3, 7.9, 0.80), (8.6, 11.9, 0.68), (12.6, 15.7, 0.76), (16.5, 21.1, 1.0),
    (22.0, 25.1, 0.66), (25.6, 28.8, 0.78), (29.2, 31.3, 0.5),
]
# (閉じ始め, 開き終わるまでの秒, 閉じたときの開き)。首を振り向ける所に重ね、二連のまばたきと浅いまばたきを混ぜる。
IDLE_BLINKS = [
    (2.75, 0.30, 0), (6.3, 0.24, 0.28), (8.35, 0.33, 0), (12.75, 0.25, 0), (13.12, 0.27, 0),
    (17.05, 0.32, 0), (21.3, 0.29, 0), (23.9, 0.23, 0.35), (26.0, 0.31, 0), (29.35, 0.28, 0),
]

NOD_SECONDS = 2.3
# 予備動作は、待機から切り替わる 0.25 秒のフェードで薄まらないよう、0.2 秒以降に山を置く
NOD: dict[str, Keys] = {
    # 息を吸いながら顎を上げて気づき、深く 1 回。上げきらないうちに浅くゆっくりもう 1 回うなずき、余韻で顎が浮く
    "ParamAngleY": [
        (0, 0), (0.27, 2.4), (0.61, -14.5), (0.71, -13.8), (1.04, -2.4), (1.36, -6.2), (1.72, 0.9),
        (1.90, 0), (NOD_SECONDS, 0),
    ],
    "ParamAngleX": [(0, 0), (0.24, -0.5), (0.70, 1.8), (1.30, 1.2), (1.84, 0), (NOD_SECONDS, 0)],
    "ParamAngleZ": [(0, 0), (0.29, -0.5), (0.80, 2.4), (1.42, 1.6), (1.88, 0), (NOD_SECONDS, 0)],
    "ParamBodyAngleX": [(0, 0), (0.34, -0.1), (0.88, 0.6), (1.90, 0), (NOD_SECONDS, 0)],
    # 肩は首より 0.1 秒ほど遅れて沈み、2 回目は沈んだまま小さく揺れる
    "ParamBodyAngleY": [
        (0, 0), (0.36, 0.5), (0.73, -3.2), (1.18, -1.1), (1.48, -1.7), (1.80, 0.2), (1.92, 0),
        (NOD_SECONDS, 0),
    ],
    "ParamBodyAngleZ": [(0, 0), (0.38, 0.1), (0.96, -0.7), (1.90, 0), (NOD_SECONDS, 0)],
    "ParamBreath": [(0, 0), (0.36, 0.45), (0.92, 0.18), (1.85, 0), (NOD_SECONDS, 0)],
    "ParamEyeOpen": [
        (0, 1), (0.38, 1), (0.51, 0), (0.67, 0), (0.93, 1), (NOD_SECONDS, 1),
    ],
}

SHAKE_SECONDS = 2.8
# モデル側のグループ名は Shake だが、頭を撫でたときの反応に使う。
# 首を横に振ると嫌がって見えるので、手に頭を預けて傾き、小さくすり寄る動きにする
SHAKE: dict[str, Keys] = {
    # 触れた手のほうへ少し顔を上げて気づき、目を閉じながら頭を預ける
    "ParamAngleY": [
        (0, 0), (0.22, 1.5), (0.68, -6.5), (1.04, -5.0), (1.38, -5.7), (1.74, -3.0), (2.10, 1.6), (2.36, 0),
        (SHAKE_SECONDS, 0),
    ],
    # 深く傾いて一拍とどまり、力を抜いてから、浅くもう一度だけすり寄る
    "ParamAngleZ": [
        (0, 0), (0.24, -0.6), (0.78, 7.5), (1.02, 7.0), (1.34, 4.4), (1.66, 5.6), (2.32, 0),
        (SHAKE_SECONDS, 0),
    ],
    "ParamAngleX": [
        (0, 0), (0.23, 0.5), (0.70, -3.8), (1.16, 2.6), (1.64, -1.1), (2.28, 0), (SHAKE_SECONDS, 0),
    ],
    "ParamBodyAngleX": [
        (0, 0), (0.32, 0.2), (0.86, -1.3), (1.34, 0.4), (1.82, -0.3), (2.38, 0), (SHAKE_SECONDS, 0),
    ],
    # 気づいたときに肩が上がり、頭を預けてから下りる
    "ParamBodyAngleY": [
        (0, 0), (0.30, 0.9), (0.84, -2.4), (1.50, -1.7), (2.20, 0.6), (2.40, 0), (SHAKE_SECONDS, 0),
    ],
    "ParamBodyAngleZ": [
        (0, 0), (0.34, -0.2), (0.98, 2.2), (1.46, 1.6), (1.82, 1.8), (2.41, 0), (SHAKE_SECONDS, 0),
    ],
    "ParamBreath": [(0, 0), (0.44, 0.6), (1.10, 0.3), (2.36, 0), (SHAKE_SECONDS, 0)],
    "ParamEyeOpen": [(0, 1), (0.26, 1), (0.48, 0), (1.72, 0), (2.04, 1), (SHAKE_SECONDS, 1)],
}


def breath_keys(*, breaths: list[tuple[float, float, float]], delay: float, scale: float) -> Keys:
    keys: Keys = [(0, 0)]
    for start, end, depth in breaths:
        # 吸うほうを吐くより短くし、吐く息は前半で大きく抜いて、残りをゆっくり吐く
        length = end - start
        keys += [
            (start + delay, 0),
            (start + length * 0.38 + delay, depth * scale),
            (start + length * 0.68 + delay, depth * scale * 0.32),
            (end + delay, 0),
        ]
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
