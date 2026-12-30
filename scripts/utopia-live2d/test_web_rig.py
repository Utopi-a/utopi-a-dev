"""Web で使う表情と物理演算を、配布したモデルのパラメータに照らして検査する。"""
import json
import unittest
from pathlib import Path

MODEL = Path(__file__).resolve().parents[2] / "public/utopia-live2d"


def read(name):
    return json.loads((MODEL / name).read_text())


class WebRigTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        refs = read("utopia.model3.json")["FileReferences"]
        cls.parameters = {p["Id"] for p in read(refs["DisplayInfo"])["Parameters"]}
        cls.expressions = {
            item["Name"]: {p["Id"]: p["Value"] for p in read(item["File"])["Parameters"]}
            for item in refs["Expressions"]
        }
        cls.physics = read(refs["Physics"])["PhysicsSettings"]

    def test_face_controls_are_exported(self):
        for parameter in ("ParamCheekLift", "ParamMouthRound", "ParamMouthOpenY"):
            self.assertIn(parameter, self.parameters)
        for name, params in self.expressions.items():
            with self.subTest(expression=name):
                self.assertEqual(params.keys() - self.parameters, set())
                self.assertNotIn("ParamMouthRound", params)

    def test_expressions_keep_cheek_shape_independent_of_blush(self):
        smile, grin, pout = (self.expressions[name] for name in ("smile", "grin", "pout"))
        self.assertLess(0, smile["ParamCheekLift"])
        self.assertLess(smile["ParamCheekLift"], grin["ParamCheekLift"])
        self.assertLess(pout["ParamCheekLift"], 0)
        self.assertEqual(pout.get("ParamCheek", 0), 0)

    def test_clothing_follows_torso_more_than_head(self):
        weights = {}
        for group in self.physics:
            for output in group["Output"]:
                weights[output["Destination"]["Id"]] = {
                    item["Source"]["Id"]: item["Weight"] for item in group["Input"]
                }
        for part in ("tiefront", "tieshort", "tielong_1", "tielong_2", "capel", "caper"):
            with self.subTest(part=part):
                inputs = weights["ParamSwing" + part]
                for axis in ("X", "Z"):
                    self.assertGreater(inputs["ParamBodyAngle" + axis], inputs["ParamAngle" + axis])
