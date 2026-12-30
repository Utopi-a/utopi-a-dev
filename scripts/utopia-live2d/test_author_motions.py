"""author_motions.py が書き出すファイルの検証。

    python3 scripts/utopia-live2d/test_author_motions.py
"""
import itertools
import json
import math
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("author_motions.py")
MODEL_DIR = Path(__file__).resolve().parents[2] / "public/utopia-live2d"
NAMES = ("idle", "nod", "shake")
FRAME = 1 / 60

# utopia.moc3 から読んだ範囲
RANGES = {
    "ParamAngleX": (-45, 45), "ParamAngleY": (-30, 30), "ParamAngleZ": (-30, 30),
    "ParamBodyAngleX": (-10, 10), "ParamBodyAngleY": (-10, 10), "ParamBodyAngleZ": (-10, 10),
    "ParamBreath": (0, 1), "ParamEyeLOpen": (0, 1), "ParamEyeROpen": (0, 1),
}
# 視線追従の最大値に加え、自動の揺れを有効にした外部プレイヤーでも範囲内に収める
RUNTIME_OFFSETS = {"ParamAngleX": 7.5 + 8, "ParamAngleY": 4 + 6, "ParamAngleZ": 5, "ParamBodyAngleX": 2.5, "ParamBodyAngleY": 1}
# 差し替え前のモーションで使っていた首の振れ幅。絵が破綻しないと分かっている範囲
PROVEN_HEAD_TURN = {"ParamAngleX": 20, "ParamAngleY": 18}
EYES = ("ParamEyeLOpen", "ParamEyeROpen")


def export(directory: str) -> dict[str, bytes]:
    subprocess.run([sys.executable, str(SCRIPT), directory], check=True, capture_output=True)
    return {path.name: path.read_bytes() for path in Path(directory).iterdir()}


def read_segments(curve: dict) -> list[list[tuple[float, float]]]:
    numbers = curve["Segments"]
    start, position, segments = (numbers[0], numbers[1]), 2, []
    while position < len(numbers):
        assert numbers[position] == 1, "ベジェ以外の区間"
        a, b, c = (tuple(numbers[position + k:position + k + 2]) for k in (1, 3, 5))
        segments.append([start, a, b, c])
        start, position = c, position + 7
    return segments


def evaluate(segments: list, time: float) -> float:
    """Cubism の AreBeziersRestricted と同じく、時刻の割合をそのまま媒介変数にする。"""
    segment = next((s for s in segments if s[3][0] > time), None)
    if segment is None:
        return segments[-1][3][1]
    t = (time - segment[0][0]) / (segment[3][0] - segment[0][0])
    p0, p1, p2, p3 = (value for _, value in segment)
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3


def correlation(a: list[float], b: list[float]) -> float:
    mean_a, mean_b = sum(a) / len(a), sum(b) / len(b)
    cross = sum((x - mean_a) * (y - mean_b) for x, y in zip(a, b))
    return cross / math.sqrt(sum((x - mean_a) ** 2 for x in a) * sum((y - mean_b) ** 2 for y in b))


class AuthorMotionsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as first, tempfile.TemporaryDirectory() as second:
            cls.files, cls.files_again = export(first), export(second)
        cls.motions = {name: json.loads(cls.files[f"utopia.{name}.motion3.json"]) for name in NAMES}
        cls.curves = {
            name: {curve["Id"]: read_segments(curve) for curve in motion["Curves"]}
            for name, motion in cls.motions.items()
        }
        cls.samples = {
            name: {
                parameter: [
                    evaluate(segments, frame * FRAME)
                    for frame in range(round(cls.motions[name]["Meta"]["Duration"] / FRAME) + 1)
                ]
                for parameter, segments in curves.items()
            }
            for name, curves in cls.curves.items()
        }

    def test_same_files_every_run(self):
        self.assertEqual(set(self.files), {f"utopia.{name}.motion3.json" for name in NAMES})
        self.assertEqual(self.files, self.files_again)

    def test_published_motions_match_authored_curves(self):
        model = json.loads((MODEL_DIR / "utopia.model3.json").read_text())
        for group in ("Idle", "Nod", "Shake"):
            with self.subTest(group):
                [entry] = model["FileReferences"]["Motions"][group]
                motion = json.loads((MODEL_DIR / entry["File"]).read_text())
                self.assertEqual(motion, self.motions[group.lower()])

    def test_metadata_matches_curves(self):
        for name, motion in self.motions.items():
            with self.subTest(name):
                meta, curves = motion["Meta"], self.curves[name]
                segments = sum(len(curve) for curve in curves.values())
                self.assertEqual(meta["CurveCount"], len(curves))
                self.assertEqual(meta["TotalSegmentCount"], segments)
                self.assertEqual(meta["TotalPointCount"], segments * 3 + len(curves))
                self.assertEqual(meta["Loop"], name == "idle")

    def test_times_are_ordered_and_bezier_handles_are_restricted(self):
        for name, curves in self.curves.items():
            for parameter, segments in curves.items():
                with self.subTest(f"{name} {parameter}"):
                    self.assertEqual(segments[0][0][0], 0)
                    self.assertEqual(segments[-1][3][0], self.motions[name]["Meta"]["Duration"])
                    for start, a, b, end in segments:
                        self.assertLess(start[0], end[0])
                        third = (end[0] - start[0]) / 3
                        self.assertAlmostEqual(a[0], start[0] + third, places=4)
                        self.assertAlmostEqual(b[0], end[0] - third, places=4)

    def test_drives_only_existing_body_head_breath_and_eyelid_parameters(self):
        display = json.loads((MODEL_DIR / "utopia.cdi3.json").read_text())
        self.assertLessEqual(set(RANGES), {parameter["Id"] for parameter in display["Parameters"]})
        for name, curves in self.curves.items():
            with self.subTest(name):
                self.assertEqual(set(curves), set(RANGES))

    def test_stays_in_range_with_runtime_offsets(self):
        for name, samples in self.samples.items():
            for parameter, values in samples.items():
                with self.subTest(f"{name} {parameter}"):
                    low, high = RANGES[parameter]
                    offset = RUNTIME_OFFSETS.get(parameter, 0)
                    self.assertGreaterEqual(min(values) - offset, low - 1e-4)
                    self.assertLessEqual(max(values) + offset, high + 1e-4)
                    proven = PROVEN_HEAD_TURN.get(parameter, high)
                    self.assertLessEqual(max(abs(value) for value in values), proven + 1e-4)

    def test_every_motion_starts_and_settles_in_neutral(self):
        # 端のフェード中は動きが遅れるので、その間はほぼ止まっていること
        for name, samples in self.samples.items():
            tail = round(self.motions[name]["Meta"]["FadeOutTime"] / FRAME)
            for parameter, values in samples.items():
                neutral = 1 if parameter in EYES else 0
                with self.subTest(f"{name} {parameter}"):
                    self.assertEqual(values[0], neutral)
                    for value in values[-tail:]:
                        self.assertAlmostEqual(value, neutral, delta=0.05)

    def test_idle_seam_is_nearly_still(self):
        fade = round(self.motions["idle"]["Meta"]["FadeInTime"] / FRAME)
        for parameter in ("ParamAngleX", "ParamAngleY", "ParamAngleZ", "ParamBodyAngleX", "ParamBodyAngleZ"):
            with self.subTest(parameter):
                self.assertLess(max(abs(value) for value in self.samples["idle"][parameter][:fade]), 0.3)

    def test_idle_axes_do_not_move_together(self):
        axes = [parameter for parameter in RANGES if "Angle" in parameter]
        for index, first in enumerate(axes):
            for second in axes[index + 1:]:
                if (first, second) == ("ParamAngleX", "ParamBodyAngleX"):
                    continue  # 体は首の向きに遅れて付いていく
                with self.subTest(f"{first} {second}"):
                    pair = (self.samples["idle"][first], self.samples["idle"][second])
                    self.assertLess(abs(correlation(*pair)), 0.8)

    def test_idle_blinks_are_complete_and_irregular(self):
        eye = self.samples["idle"]["ParamEyeLOpen"]
        self.assertEqual(eye, self.samples["idle"]["ParamEyeROpen"])
        closings = [i * FRAME for i in range(1, len(eye)) if eye[i] < 0.02 <= eye[i - 1]]
        gaps = [later - earlier for earlier, later in zip(closings, closings[1:])]
        self.assertGreaterEqual(len(closings), 8)
        self.assertLess(min(gaps), 0.6)
        self.assertGreater(max(gaps), 3.5)
        self.assertLess(max(gaps), 6)

    def test_idle_includes_a_shallow_blink_without_holding_the_eye_half_closed(self):
        eye = self.samples["idle"]["ParamEyeLOpen"]
        blinks = [list(group) for moving, group in itertools.groupby(eye, lambda v: v < 0.99) if moving]
        shallow = [blink for blink in blinks if 0.1 < min(blink) < 0.5]
        self.assertGreaterEqual(len(shallow), 1)
        for blink in shallow:
            self.assertLess(len(blink) * FRAME, 0.35)

    def test_expressions_allow_the_eyelids_to_close_during_a_blink(self):
        model = json.loads((MODEL_DIR / "utopia.model3.json").read_text())
        for entry in model["FileReferences"]["Expressions"]:
            expression = json.loads((MODEL_DIR / entry["File"]).read_text())
            for param in expression["Parameters"]:
                if param["Id"] in EYES:
                    with self.subTest(entry["Name"], eye=param["Id"]):
                        self.assertEqual(param["Blend"], "Multiply")
                        self.assertLessEqual(0, param["Value"])
                        self.assertLessEqual(param["Value"], 1)

    def test_nod_is_vertical_and_head_pat_is_a_tilt_not_a_refusal(self):
        def reach(name: str, parameter: str) -> float:
            return max(abs(value) for value in self.samples[name][parameter])

        self.assertGreater(reach("nod", "ParamAngleY"), 4 * reach("nod", "ParamAngleX"))
        self.assertLess(min(self.samples["nod"]["ParamAngleY"]), -10)
        self.assertGreater(reach("shake", "ParamAngleZ"), 1.5 * reach("shake", "ParamAngleX"))


if __name__ == "__main__":
    unittest.main()
