"""パーツの PSD から PSD2Live（MCP）で Live2D モデルを組み、Web 用に書き出す。

PSD2Live をヘッドレスの MCP サーバーとして起動しておき（README 参照）、
    python build_live2d.py <PSD の絶対パス> <書き出し先の絶対パス>
で実行する。自動リギングに加えて、揺れもの・頬染め・通常以外の表情 8 種をここで足す。
"""
import json
import shutil
import sys
import uuid
from pathlib import Path

import cv2
import numpy as np
from author_motions import main as write_motions

REPO = Path(__file__).resolve().parents[2]
# PSD2Live に同梱の MCP クライアント（README の手順で clone しておく）
sys.path.insert(0, str(REPO / "tmp/live2d-work/psd2live"))
from mcp_proxy import Client  # noqa: E402

# 揺れを付けるレイヤー名と揺れ方
SWINGS = [
    # アホ毛は右下の端（頭頂の分け目）から生えて左へ弧を描き、先が垂れる。既定ではレイヤーの下端（＝垂れた先）が
    # 固定されて付け根が動いていたので、右の端を固定して先を上下に揺らす
    {"id": "ahoge", "layer": "front hair 4", "preset": "hair", "kind": "vertical", "magnitude": 0.2, "fulcrum": "right"},
    {"id": "ribbon", "layer": "headwear", "preset": "accessory", "kind": "lateral", "magnitude": 0.13},
    {"id": "earring", "layer": "earwear 2-l", "preset": "accessory", "kind": "lateral", "magnitude": 0.41},
    # 前髪・横髪は毛束ごとに付け根（上端）を固定して揺らす。揺れは 2 段（付け根側と毛先側）に分け、
    # 束が一枚板のように回らず途中でしなるようにする（split_hair.py で分けた束）。細い束・短い束は小さく、
    # 外側の長い束は大きく。右へ払う前髪の短い束（F5）は左の付け根を固定して先を上下に揺らす
    {"id": "bangs_f1", "layer": "front hair 8", "preset": "hair", "kind": "lateral", "magnitude": 0.14, "segments": 2},
    {"id": "bangs_f2", "layer": "front hair 9", "preset": "hair", "kind": "lateral", "magnitude": 0.14, "segments": 2},
    {"id": "bangs_f3", "layer": "front hair", "preset": "hair", "kind": "lateral", "magnitude": 0.08, "segments": 2},
    {"id": "bangs_f4", "layer": "front hair 10", "preset": "hair", "kind": "lateral", "magnitude": 0.14, "segments": 2},
    {"id": "bangs_f5", "layer": "front hair 7", "preset": "hair", "kind": "vertical", "magnitude": 0.1, "fulcrum": "left"},
    {"id": "side_hair_r", "layer": "front hair 2", "preset": "hair", "kind": "lateral", "magnitude": 0.16, "segments": 2},
    {"id": "side_hair_l1", "layer": "back hair 2", "preset": "hair", "kind": "lateral", "magnitude": 0.1, "segments": 2},
    {"id": "side_hair_l2", "layer": "back hair 3", "preset": "hair", "kind": "lateral", "magnitude": 0.16, "segments": 2},
    # 結び目と耳の金具は固定する。布の長さと厚みが違うので振れ幅を変える。
    {"id": "tie_front", "layer": "neckwear 4", "preset": "accessory", "kind": "lateral", "magnitude": 0.075},
    {"id": "tie_short", "layer": "neckwear 2", "preset": "accessory", "kind": "lateral", "magnitude": 0.11, "softness": 0.14},
    {"id": "tie_long", "layer": "neckwear 3", "preset": "accessory", "kind": "lateral", "magnitude": 0.17, "softness": 0.28, "segments": 2},
    {"id": "ribbon_tail", "layer": "headwear 4", "preset": "accessory", "kind": "lateral", "magnitude": 0.24},
    {"id": "bob_r", "layer": "back hair", "preset": "hair", "kind": "lateral", "magnitude": 0.075, "segments": 2},
    {"id": "bob_l", "layer": "back hair 4", "preset": "hair", "kind": "lateral", "magnitude": 0.09, "segments": 2},
    {"id": "cape_r", "layer": "topwear 2", "preset": "cloth", "kind": "lateral", "magnitude": 0.045},
    {"id": "cape_l", "layer": "topwear 3", "preset": "cloth", "kind": "lateral", "magnitude": 0.045},
]

# 設定資料の表情にウインク・眠気・困り顔を追加。ID はページの表情ボタン（utopia-expressions.ts）と揃える
EXPRESSIONS = {
    "smile": [("ParamEyeLOpen", "MULTIPLY", 0.94), ("ParamEyeROpen", "MULTIPLY", 0.94), ("ParamEyeLSmile", "ADD", 0.22),
              ("ParamEyeRSmile", "ADD", 0.22), ("ParamMouthForm", "ADD", 0.82),
              ("ParamBrowLY", "ADD", 0.08), ("ParamBrowRY", "ADD", 0.08), ("ParamCheek", "ADD", 0.2), ("ParamCheekLift", "ADD", 0.55)],
    "grin": [("ParamEyeLOpen", "MULTIPLY", 0.0), ("ParamEyeROpen", "MULTIPLY", 0.0), ("ParamEyeLSmile", "ADD", 1.0),
             ("ParamEyeRSmile", "ADD", 1.0), ("ParamMouthForm", "ADD", 1.0), ("ParamMouthOpenY", "ADD", 0.62),
             ("ParamBrowLY", "ADD", 0.35), ("ParamBrowRY", "ADD", 0.35), ("ParamCheek", "ADD", 0.35), ("ParamCheekLift", "ADD", 1.0)],
    # 目の開きを上書きするとまばたきが止まるので、見開きは Wide だけで出す
    "surprised": [("ParamEyeLWide", "OVERWRITE", 1.0), ("ParamEyeRWide", "OVERWRITE", 1.0),
                  ("ParamBrowLY", "ADD", 1.0), ("ParamBrowRY", "ADD", 1.0), ("ParamMouthO", "OVERWRITE", 1.0),
                  ("ParamMouthOpenY", "ADD", 0.48)],
    "shy": [("ParamCheek", "OVERWRITE", 0.55), ("ParamEyeLOpen", "MULTIPLY", 0.8), ("ParamEyeROpen", "MULTIPLY", 0.8),
            ("ParamEyeBallX", "ADD", -0.35), ("ParamEyeBallY", "ADD", -0.45), ("ParamMouthForm", "ADD", 0.35), ("ParamCheekLift", "ADD", 0.32)],
    # むすっは眉頭を下げて不満を出す（照れと半目の形が似ていて、口だけでは見分けにくかった）。頬染めは付けない
    "pout": [("ParamBrowLY", "ADD", -0.6), ("ParamBrowRY", "ADD", -0.6), ("ParamBrowLAngle", "ADD", -1.0),
             ("ParamBrowRAngle", "ADD", -1.0), ("ParamEyeLOpen", "MULTIPLY", 0.8), ("ParamEyeROpen", "MULTIPLY", 0.8),
             ("ParamMouthForm", "ADD", -1.0), ("ParamCheekLift", "ADD", -0.95)],
    "wink": [("ParamEyeLOpen", "MULTIPLY", 0), ("ParamEyeLSmile", "ADD", 1),
             ("ParamBrowLY", "ADD", 0.35), ("ParamMouthForm", "ADD", 0.95), ("ParamCheek", "ADD", 0.25),
             ("ParamAngleZ", "ADD", -5), ("ParamCheekLift", "ADD", 0.68)],
    "sleepy": [("ParamEyeLOpen", "MULTIPLY", 0.38), ("ParamEyeROpen", "MULTIPLY", 0.38),
               ("ParamBrowLY", "ADD", -0.45), ("ParamBrowRY", "ADD", -0.45), ("ParamAngleY", "ADD", -4)],
    "worried": [("ParamBrowLAngle", "ADD", 1), ("ParamBrowRAngle", "ADD", 1),
                ("ParamEyeBallY", "ADD", -0.3), ("ParamMouthForm", "ADD", -0.8), ("ParamAngleZ", "ADD", 4), ("ParamCheekLift", "ADD", -0.12)],
}


def request_id():
    return f"build-{uuid.uuid4().hex}"


def edit(client: Client, operation: str, **request):
    request.setdefault("state", client.state())
    request.setdefault("request_id", request_id())
    return client.call(operation, request)[0]


def meshes_by_layer(client: Client):
    targets = {}
    offset = 0
    while True:
        data, _ = client.call("workspace_inspect", {"scope": "objects", "limit": 64, "offset": offset})
        for item in data.get("items", []):
            if item.get("target", "").startswith("mesh:") and item.get("name") not in targets:
                targets[item["name"]] = item["target"].removeprefix("mesh:")
        if not data.get("next"):
            return targets
        offset += 64


def layer_ids(client: Client):
    data, _ = client.call("workspace_inspect", {"scope": "layers", "limit": 64})
    return {item["name"]: item["id"] for item in data.get("items", [])}


def mesh_outline(client: Client, mesh: str):
    """メッシュの休止位置の頂点と、外周を一周たどった頂点の順番"""
    vertices = np.array([v[1:] for v in client.call("mesh_get_topology", {"target": mesh, "section": "vertices", "limit": 4096})[0]["items"]])
    edges = client.call("mesh_get_topology", {"target": mesh, "section": "outline", "limit": 4096})[0]["items"]
    neighbors = {}
    for a, b in edges:
        neighbors.setdefault(a, []).append(b)
        neighbors.setdefault(b, []).append(a)
    loop = [edges[0][0]]
    while True:
        following = [n for n in neighbors[loop[-1]] if len(loop) < 2 or n != loop[-2]]
        if not following or following[0] == loop[0]:
            break
        loop.append(following[0])
    return vertices, vertices[loop]


def column_bottom(polygon: np.ndarray, xs: np.ndarray, resolution: int = 4000):
    """多角形の各列の下端。目のデフォーマ内の 0〜1 の座標を細かい格子に描いて読む"""
    mask = np.zeros((resolution, resolution), np.uint8)
    cv2.fillPoly(mask, [np.round(polygon * resolution).astype(np.int32)], 1)
    bottoms = []
    for x in xs:
        rows = np.nonzero(mask[:, int(np.clip(round(x * resolution), 0, resolution - 1))])[0]
        bottoms.append(rows.max() / resolution if len(rows) else np.nan)
    return np.array(bottoms)


def write_key(client: Client, mesh: str, key: dict, rest: np.ndarray, shape: np.ndarray):
    """メッシュのキーの各頂点の位置をそのまま書く。変形パスの点を全頂点に重ねると、各頂点は指定した位置へ動く"""
    # 点は三角形に結び付ける決まりなので、その頂点を含む三角形に重み 1 で結ぶ
    triangles = client.call("mesh_get_topology", {"target": mesh, "section": "triangles", "limit": 4096})[0]["items"]
    owner = {}
    for _, a, b, c in triangles:
        for v in (a, b, c):
            owner.setdefault(v, (a, b, c))
    points = []
    for i in range(len(rest)):
        a, b, c = owner[i]
        points.append({"a": a, "b": b, "c": c, "wa": float(i == a), "wb": float(i == b), "wc": float(i == c), "corner": True})
    path_id = f"vertices_{mesh.split(':')[1]}"
    edit(client, "path_put", target=mesh, id=path_id, points=points, closed=False)
    edit(client, "path_deform", target=mesh, path_id=path_id, key=key, moved_points=shape.tolist())


def eye_shapes(client: Client, meshes: dict, side: str):
    """片目の閉じ目と笑い目の形を、まつ毛と白目のメッシュから作る。

    まつ毛・白目・下まつ毛は同じ目のデフォーマの中にあり、座標（0〜1）がそろっているので、メッシュだけで計算できる。
    上まつ毛の根元はまつ毛メッシュの下端、下まつ毛の根元は白目メッシュの下端（fit_parts.py で下まつ毛の線までに揃えてある）。
    """
    lash_mesh, white_mesh, lower_mesh = (f"mesh:{meshes[f'{name}-{side.lower()}']}" for name in ("eyelash", "eyewhite", "eyelash 2"))
    lash, lash_outline = mesh_outline(client, lash_mesh)
    white, white_outline = mesh_outline(client, white_mesh)
    lower, _ = mesh_outline(client, lower_mesh)
    grid = np.linspace(lash_outline[:, 0].min(), lash_outline[:, 0].max(), 300)
    upper_root = column_bottom(lash_outline, grid)
    lower_root = column_bottom(white_outline, grid)
    has_lash = ~np.isnan(upper_root)
    grid, upper_root, lower_root = grid[has_lash], upper_root[has_lash], lower_root[has_lash]
    on_white = ~np.isnan(lower_root)
    white_x = grid[on_white]
    # 白目の幅の外は端の高さで埋める（補間で値なしが混ざらないように）
    lower_fill = np.interp(grid, white_x, lower_root[on_white])
    # 根元どうしの距離。下まぶたは閉じるときこれの 1 割だけ上がる
    gap = np.clip(np.nan_to_num(lower_root - upper_root), 0, None)
    rise = 0.1
    # 上まつ毛は下まつ毛の根元より少し下まで下ろし、下まつ毛の根元を不透明な帯の裏に潜らせる（隙間を残さない）
    overlap = 0.008
    # 閉じた根元の線。白目の幅では下まつ毛の根元をなめらかな曲線に当てはめ、目尻・目頭で折れないようにする
    inner = on_white & (grid > white_x.min() + 0.03 * np.ptp(white_x)) & (grid < white_x.max() - 0.03 * np.ptp(white_x))
    curve = np.poly1d(np.polyfit(grid[inner], (lower_root - gap * rise)[inner], 3))
    closed_root = curve(np.clip(grid, white_x.min(), white_x.max())) + overlap
    # 笑い目の閉じた線: 目頭と目尻を結ぶ線から、中央が持ち上がる「^」の弧。目尻の上がった目のまま結ぶと
    # 目尻が吊り上がって見えるので、両端の高さの差は 4 割に縮める
    nx = np.clip((grid - white_x.min()) / np.ptp(white_x) * 2 - 1, -1, 1)
    end_y = np.array([curve(white_x.min()), curve(white_x.max())])
    end_y = end_y.mean() + (end_y - end_y.mean()) * 0.4
    ends = np.interp(grid, [white_x.min(), white_x.max()], end_y)
    smile_root = ends - 0.3 * gap.max() * (1 - nx * nx) + overlap
    # 上まつ毛の目尻側の端は、動かない目尻のパーツ（fit_parts.py で下まつ毛側に移したもの）とつながっているので
    # 端では動かさず、中央へ向かってなめらかに動きを大きくする。目頭側は分けていないので下まつ毛まで下ろす
    span = np.ptp(grid)
    # 画面上で右目は左端、左目は右端が目尻
    from_outer = grid - grid.min() if side == "R" else grid.max() - grid
    taper = np.clip(from_outer / (0.18 * span), 0, 1)
    taper = taper * taper * (3 - 2 * taper)
    squash = 0.88

    def shorten_wing(points):
        # 白目の幅より外（目尻側）の跳ねを半分の長さに縮める。閉じた笑い目で跳ねが長く残ると吊り目に見える
        edge = white_x.min() if side == "R" else white_x.max()
        outside = (points[:, 0] < edge) if side == "R" else (points[:, 0] > edge)
        shortened = points.copy()
        shortened[outside, 0] = edge + (points[outside, 0] - edge) * 0.5
        return shortened

    def lash_to(root, fixed_outer=True):
        # 閉じ目では目尻側の端を動かさない。笑い目は目尻も弧に沿って下げる（固定すると目尻が吊り上がる）
        ease = taper if fixed_outer else np.ones_like(taper)
        shift = cv2.GaussianBlur((root - upper_root).astype(np.float32).reshape(1, -1), (0, 0), 4).ravel() * ease
        lash_root = np.interp(lash[:, 0], grid, upper_root)
        weight = np.interp(lash[:, 0], grid, ease)
        moved = lash.copy()
        # 根元を新しい線へ下ろし、毛先側は自動リグと同じく 0.88 倍の厚みで根元の上に載せる
        moved[:, 1] = lash_root + np.interp(lash[:, 0], grid, shift) + (lash[:, 1] - lash_root) * (1 - (1 - squash) * weight)
        return moved

    def hide_under(points, root):
        # 根元の境界ではなく、閉じたまつ毛の帯の内側（根元より少し上）へ細くつぶして隠す
        line = np.interp(points[:, 0], grid, root)
        own = np.interp(points[:, 0], grid, lower_fill)
        hidden = points.copy()
        hidden[:, 1] = line - overlap - 0.025 + (points[:, 1] - own) * 0.03
        return hidden

    lift = np.interp(lower[:, 0], grid, gap)
    closed_lower = lower.copy()
    closed_lower[:, 1] -= lift * rise
    # 開いたままの笑い目: 下まぶた（下まつ毛と白目の下側）を押し上げる。頬に押された下まぶたは中央ほど上がり、
    # 「⌒」寄りの曲線になる（一様に上げると下まぶたが一直線になり、瞳を水平に切ったように見える）
    lid_nx = np.clip((lower[:, 0] - white_x.min()) / np.ptp(white_x) * 2 - 1, -1, 1)
    happy_lower = lower.copy()
    happy_lower[:, 1] -= np.minimum(lift * 0.12 + gap.max() * 0.2 * (1 - lid_nx ** 2), lift * 0.6)
    white_top = np.interp(white[:, 0], grid, upper_root)
    white_bottom = np.interp(white[:, 0], grid, lower_fill)
    share = np.clip((white[:, 1] - white_top) / np.maximum(white_bottom - white_top, 1e-6), 0, 1)
    happy_white = white.copy()
    white_nx = np.clip((white[:, 0] - white_x.min()) / np.ptp(white_x) * 2 - 1, -1, 1)
    white_gap = np.interp(white[:, 0], grid, gap)
    happy_white[:, 1] -= np.minimum(white_gap * 0.12 + gap.max() * 0.2 * (1 - white_nx ** 2), white_gap * 0.6) * share
    # 見開いた目: 上まつ毛を根元どうしの距離の 22% だけ持ち上げ（目尻側は少なく）、下まぶたも 6% 下げる。
    # 白目はそれに合わせて上下に広げる
    wide_lash = lash.copy()
    wide_lash[:, 1] -= np.interp(lash[:, 0], grid, gap * taper) * 0.22
    wide_white = white.copy()
    wide_white[:, 1] += -np.interp(white[:, 0], grid, gap * taper) * 0.22 * (1 - share) + white_gap * 0.06 * share
    wide_lower = lower.copy()
    wide_lower[:, 1] += lift * 0.06
    return {
        "meshes": {"lash": lash_mesh, "white": white_mesh, "lower": lower_mesh},
        "wide": {"lash": wide_lash, "white": wide_white, "lower": wide_lower},
        "rest": {"lash": lash, "white": white, "lower": lower},
        "closed": {"lash": lash_to(closed_root), "white": hide_under(white, closed_root), "lower": closed_lower},
        "smile_closed": {"lash": shorten_wing(lash_to(smile_root, fixed_outer=False)), "white": hide_under(white, smile_root), "lower": hide_under(lower, smile_root)},
        "smile_open": {"lash": lash, "white": happy_white, "lower": happy_lower},
        "max_gap": float(gap.max()),
    }


def rig_eyes(client: Client):
    """閉じ目と笑い目を作る。

    閉じ目（開閉 0）: 上まつ毛の根元の線を下まつ毛の根元の線に重ねる。自動リグの閉じ目は白目の範囲から作る
    左右対称の放物線で、目尻の上がった左目に合わず隙間が残るため書き直す。Live2D の基本どおり上まつ毛を
    下まつ毛の位置まで下ろし、下まぶたもわずかに上げる。目尻で上下のまつ毛がつながる部分は下まつ毛側の
    パーツにしてあるので、上まつ毛の目尻側の端は動かさない。白目は帯の裏に隠す（瞳は白目でクリッピングされる）。
    笑い目（ParamEyeLSmile / ParamEyeRSmile）: 閉じたときは上まつ毛が「^」の弧になり、開いたままのときは
    下まぶたが押し上がる。にっこり・微笑みの表情で使う。
    """
    meshes = meshes_by_layer(client)
    for side, side_name in (("R", "右"), ("L", "左")):
        open_parameter, smile_parameter = f"ParamEye{side}Open", f"ParamEye{side}Smile"
        shapes = eye_shapes(client, meshes, side)
        targets = shapes["meshes"]
        for part, mesh in targets.items():
            write_key(client, mesh, {open_parameter: 0}, shapes["rest"][part], shapes["closed"][part])
        # 笑い目の軸を足す。いったん形を変えずにキーを作り、そのあと頂点の位置を書く
        edit(client, "author_axis", summary=f"{side_name}目の笑い目", parameter={"id": smile_parameter, "name": f"{side_name}目 笑顔", "min": 0, "max": 1, "default": 0},
             shapes=[{"target": mesh, "value": 1, "key": {open_parameter: openness}, "operations": [{"type": "translate", "delta": [0, 0]}]}
                     for mesh in targets.values() for openness in (0, 1)])
        for part, mesh in targets.items():
            write_key(client, mesh, {open_parameter: 0, smile_parameter: 1}, shapes["rest"][part], shapes["smile_closed"][part])
            write_key(client, mesh, {open_parameter: 1, smile_parameter: 1}, shapes["rest"][part], shapes["smile_open"][part])
        # 見開き（ParamEyeLWide / ParamEyeRWide）: 開いた目（開閉 1）のときだけ形を持つ
        wide_parameter = f"ParamEye{side}Wide"
        edit(client, "author_axis", summary=f"{side_name}目の見開き", parameter={"id": wide_parameter, "name": f"{side_name}目 見開き", "min": 0, "max": 1, "default": 0},
             shapes=[{"target": mesh, "value": 1, "key": {open_parameter: 1, smile_parameter: 0}, "operations": [{"type": "translate", "delta": [0, 0]}]}
                     for mesh in targets.values()])
        for part, mesh in targets.items():
            write_key(client, mesh, {open_parameter: 1, smile_parameter: 0, wide_parameter: 1}, shapes["rest"][part], shapes["wide"][part])
        print("eye", side, "max gap", round(shapes["max_gap"], 4))


def rig_closed_mouth(client: Client):
    """閉じた口に口の形（ParamMouthForm）の変形を付ける。PSD2Live は閉じた口のレイヤーを変形させないため、
    微笑み（+1 で口角が上がる）とむすっ（-1 で口角が下がる）が出なかった"""
    meshes = meshes_by_layer(client)
    mesh = f"mesh:{meshes['mouth close']}"
    rest, outline = mesh_outline(client, mesh)
    layers, _ = client.call("workspace_inspect", {"scope": "layers", "limit": 64})
    bounds = next(item["bounds"] for item in layers["items"] if item["name"] == "mouth close")
    # メッシュの座標は口のデフォーマ内の値なので、PSD の座標での縦横比に直して形を決める
    to_y = (np.ptp(outline[:, 1]) / max(bounds[3] - bounds[1], 1)) * ((bounds[2] - bounds[0]) / max(np.ptp(outline[:, 0]), 1e-6))
    center = (outline[:, 0].min() + outline[:, 0].max()) / 2
    nx = np.clip((rest[:, 0] - center) / (np.ptp(outline[:, 0]) / 2), -1, 1)
    width = np.ptp(outline[:, 0])
    smile, frown = rest.copy(), rest.copy()
    # 口角を口の幅の 13% 上げ、中央をわずかに下げる（むすっは逆に口角を 7% 下げ、中央をわずかに上げる）
    smile[:, 1] += (-0.13 * nx * nx + 0.02) * width * to_y
    frown[:, 1] += (0.07 * nx * nx - 0.015) * width * to_y
    edit(client, "author_axis", summary="閉じた口の口角", parameter={"id": "ParamMouthForm"},
         shapes=[{"target": mesh, "value": v, "operations": [{"type": "translate", "delta": [0, 0]}]} for v in (1, -1)])
    write_key(client, mesh, {"ParamMouthForm": 1}, rest, smile)
    write_key(client, mesh, {"ParamMouthForm": -1}, rest, frown)
    # 口を開けたとき（喋ったとき・驚きの「お」の口）は閉じた口の線を消す。残すと、開いた口のまわりに閉じた口や
    # 笑った口の線が重なって見える。少し開いた（0.15）だけで消え、閉じれば戻る
    edit(client, "keyform_apply", changes=[
        {"op": "set", "target": mesh, "key": {"ParamMouthO": o, "ParamMouthOpenY": y},
         "channels": {"opacity": 1 if (o == 0 and y == 0) else 0}}
        for o in (0, 1) for y in (0, 0.15)
    ])
    # 丸い口を出す間は声が入っても「あ」の口を重ねない。唇が離れたらすぐ口内を見せる。
    edit(client, "keyform_apply", changes=[
        {"op": "set", "target": f"mesh:{meshes['mouth open']}", "key": {"ParamMouthO": o, "ParamMouthOpenY": y},
         "channels": {"opacity": 1 if o == 0 and y > 0 else 0}}
        for o in (0, 1) for y in (0, 0.15, 1)
    ])
    print("closed mouth form")


def rig_brow_angle(client: Client):
    """眉の角度（ParamBrowLAngle / ParamBrowRAngle）。-1 で眉頭（顔の中心側）を下げる。

    眉のメッシュは眉の上下（ParamBrow*Y）にも結び付いているので、上下の各キーで、その形からの相対移動として書く。
    """
    meshes = meshes_by_layer(client)
    for side, side_name in (("R", "右"), ("L", "左")):
        mesh = f"mesh:{meshes[f'eyebrow-{side.lower()}']}"
        parameter, height_parameter = f"ParamBrow{side}Angle", f"ParamBrow{side}Y"
        heights = (-1, 0, 1)
        edit(client, "author_axis", summary=f"{side_name}眉の角度",
             parameter={"id": parameter, "name": f"{side_name}眉 角度", "min": -1, "max": 1, "default": 0},
             shapes=[{"target": mesh, "value": direction, "key": {height_parameter: h}, "operations": [{"type": "translate", "delta": [0, 0]}]}
                     for h in heights for direction in (-1, 1)])
        # 画面上で右眉は右側、左眉は左側が眉頭。眉頭側の半分を下げ、眉尻側を少し上げる（範囲は 0〜1 の正規化座標）
        inner, outer = ([0.55, -0.2, 1.2, 1.2], [-0.2, -0.2, 0.35, 1.2]) if side == "R" else ([-0.2, -0.2, 0.45, 1.2], [0.65, -0.2, 1.2, 1.2])
        edit(client, "rig_deform", changes=[
            {"target": mesh, "key": {parameter: direction, height_parameter: h}, "operations": [
                {"type": "translate", "delta": [0, -0.42 * direction], "selection": {"rect": inner, "feather": 0.35}},
                {"type": "translate", "delta": [0, 0.12 * direction], "selection": {"rect": outer, "feather": 0.35}},
            ]} for h in heights for direction in (-1, 1)])
    print("brow angle")


def cheek_moves(lift):
    # 原画では画面右の目が約 45 px 高い。左右別の頬骨を中心にして、鼻と目頭の手前で動きを止める。
    moves = []
    for side, x, y in ((-1, 0.19, 0.76), (1, 0.78, 0.71)):
        upper = [0.014 * side, -0.024] if lift > 0 else [0.008 * side, 0]
        lower = [-0.008 * side, -0.004] if lift > 0 else [0.026 * side, 0.006]
        moves.extend([
            {"type": "translate", "delta": upper, "selection": {"center": [x, y], "radius": 0.21}},
            {"type": "translate", "delta": lower, "selection": {"center": [x, y + 0.1], "radius": 0.23}},
        ])
    return moves


def rig_face(client: Client):
    meshes = meshes_by_layer(client)
    face, blush = (f"mesh:{meshes[name]}" for name in ("face", "腮红"))
    # 赤みのレイヤーは顔の高さの約 1/5。頬骨に合わせて上げ、色の濃さは ParamCheek に任せる。
    edit(client, "author_axis", summary="笑った頬と膨らませた頬",
         parameter={"id": "ParamCheekLift", "name": "頬の持ち上げ", "min": -1, "max": 1, "default": 0},
         shapes=[{"target": face, "value": v, "operations": cheek_moves(v)} for v in (-1, 1)] + [
             {"target": blush, "value": 1, "operations": [
                 {"type": "scale", "factors": [1.035, 0.94]}, {"type": "translate", "delta": [0, -0.102]}]},
             {"target": blush, "value": -1, "operations": [{"type": "scale", "factors": [1.06, 1]}]},
         ])
    edit(client, "author_axis", summary="開口に伴うあごの動き", parameter={"id": "ParamMouthOpenY"},
         shapes=[{"target": face, "value": 1, "key": {"ParamCheekLift": v}, "operations": [
             {"type": "translate", "delta": [0, 0.024], "selection": {"center": [0.5, 1], "radius": 0.32}},
         ]} for v in (-1, 0, 1)])
    print("cheek and jaw")

    # 口角と開きの組み合わせごとに元の形を保ったまま幅を絞る。驚きの丸い口は別パーツ。
    edit(client, "author_axis", summary="発声時の唇のすぼめ",
         parameter={"id": "ParamMouthRound", "name": "唇のすぼめ", "min": 0, "max": 1, "default": 0},
         shapes=[{"target": f"mesh:{meshes['mouth open']}", "value": 1,
                  "key": {"ParamMouthForm": form, "ParamMouthOpenY": opening},
                  "operations": [{"type": "scale", "factors": [0.66, 1.04], "pivot": [0.5, 0.5]}]}
                 for form in (-1, 0, 1) for opening in (0, 0.5, 1)])
    # 自動生成の閉位置では口内の三角形が裏返り、開き始めにも残る。非表示になる口内に厚みを残す。
    edit(client, "keyform_apply", changes=[
        {"op": "paste", "target": f"mesh:{meshes['mouth open']}",
         "key": {"ParamMouthForm": form, "ParamMouthOpenY": 0, "ParamMouthRound": rounding},
         "from": {"ParamMouthForm": form, "ParamMouthOpenY": 0.5, "ParamMouthRound": rounding},
         "ratio": 0.32}
        for form in (-1, 0, 1) for rounding in (0, 1)
    ])
    # 口内の原画の中心は閉じた線より約 31 px 下。唇が離れるときに口が二つに見えないよう、
    # 閉位置で線に合わせ、開くにつれて下あご側に伸ばす。移動量の単位は各キーの高さ。
    changes = []
    for form, closed_shift, half_shift in ((-1, 3.55, 0.62), (0, 2.24, 0.57), (1, 1.61, 0.45)):
        for rounding in (0, 1):
            for opening, shift in ((0, closed_shift), (0.5, half_shift)):
                changes.append({
                    "target": f"mesh:{meshes['mouth open']}",
                    "key": {"ParamMouthForm": form, "ParamMouthOpenY": opening, "ParamMouthRound": rounding},
                    "operations": [
                        {"type": "scale", "factors": [0.72, 0.75] if opening == 0 else [0.92, 1]},
                        {"type": "translate", "delta": [0, -shift / (1 + 0.04 * rounding)]},
                    ],
                })
    edit(client, "rig_deform", changes=changes)
    print("round mouth")
    for side in ("L", "R"):
        edit(client, "author_axis", summary="見開いたときの瞳", parameter={"id": f"ParamEye{side}Wide"},
             shapes=[{"target": f"mesh:{meshes[f'irides-{side.lower()}']}", "value": 1, "key": {"ParamEyeBallForm": v},
                      "operations": [{"type": "scale", "factors": [0.92, 0.92], "pivot": [0.5, 0.5]}]}
                     for v in (-1, 0, 1)])
    print("iris")


def rig_shoulders(client: Client):
    meshes = meshes_by_layer(client)
    # 袖とケープの継ぎ目には追加の変形を掛けず、両方とも親の呼吸に従わせる。
    shapes = []
    for side, cape in ((-1, "topwear 2"), (1, "topwear 3")):
        shapes.append({"target": f"mesh:{meshes[cape]}", "value": 1, "operations": [
            {"type": "translate", "delta": [side * 0.009, -0.009],
             "selection": {"center": [0.5, 0.18], "radius": 0.55}},
        ]})
    edit(client, "author_axis", summary="吸気で上がる肩", parameter={"id": "ParamBreath"}, shapes=shapes)


def tune_swing(client: Client):
    # タイとケープは胴に付いている。首だけを振ったときは布に伝わる力を小さくする。
    cloth_inputs = [
        {"parameter": f"Param{stem}Angle{axis}", "weight": weight, "type": kind}
        for stem, weight in (("", 12), ("Body", 88)) for axis, kind in (("X", "x"), ("Z", "angle"))
    ]
    for part in ("tie_front", "tie_short", "tie_long", "cape_r", "cape_l"):
        edit(client, "physics_put", id=f"PhysicsSwing_{part}", inputs=cloth_inputs)
    # Cubism の Delay は時間刻みの倍率。短い束を早く戻すには大きく、長い束を遅らせるには小さくする。
    for part, delay in {
        "bangs_f1": 1.02, "bangs_f3": 1.12, "bangs_f5": 1.2, "side_hair_l1": 1.06,
        "bob_l": 0.8, "bob_r": 0.76, "earring": 0.8, "ribbon_tail": 0.51,
        "tie_front": 0.83, "tie_long": 0.57,
    }.items():
        edit(client, "physics_put", id=f"PhysicsSwing_{part}", delay=delay)


def main(psd: str, output: str):
    Path(output).mkdir(parents=True, exist_ok=True)
    poster = Path(psd).with_name("poster.png")
    if poster.parent.resolve() != Path(output).resolve():
        shutil.copyfile(poster, Path(output) / "poster.png")
    with Client(timeout=900) as client:
        edit(client, "project_import_psd", path=psd, discard_unsaved=True)
        # 開いた口の口角も、笑ったのが分かるよう少し強く上げる（mouthSmile の既定 10.5。上げすぎると上唇が波打つ）
        # 体を回したとき、胴が平たい板を横にずらしたように見えないよう、胴の厚み（既定 70）を増やし、
        # 見る距離（既定 3）を近づけて手前の肩を大きく、奥の肩を小さく見せる
        # 眉は前髪越しに見えるので、表情で上下したのが分かるよう動く量を大きくする（既定 12）
        edit(client, "settings_update", changes={"atlasSize": 2048, "mouthOutlineEnabled": False, "rigTuning": {
            "browLift": 30, "mouthSmile": 13, "torsoDepth": 90, "turnCameraDistance": 2.2,
            "faceTurn": 14.5, "faceContour": 2.6, "eyeFarShrink": 11, "faceTilt": 7.5,
        }})

        # 照れの頬染めは ParamCheek で出し入れする
        edit(client, "parameter_create", parameter_id="ParamCheek", name="照れ", min=0, max=1, default=0)
        layers = layer_ids(client)
        edit(client, "layer_set_variant", layer_id=layers["腮红"], variant="toggle", parameter="ParamCheek")
        # 驚きの丸い口だけを切り替え、通常の口内には開閉の変形を残す。
        edit(client, "parameter_create", parameter_id="ParamMouthO", name="驚きの口", min=0, max=1, default=0)
        edit(client, "layer_set_variant", layer_id=layers["face 2"], variant="toggle", parameter="ParamMouthO")
        # レイヤーの分類や差分の変更は、リグを生成し直したときに反映される
        edit(client, "rig_generate")

        for preset in ["front_hair", "back_hair"]:
            edit(client, "model_apply_preset", preset=preset)
            print("preset", preset)

        meshes = meshes_by_layer(client)
        for swing in SWINGS:
            options = {key: swing[key] for key in ("softness", "fulcrum", "segments") if key in swing}
            # PSD2Live のメッシュは自動生成で毎回少し変わり、揺れの幅によっては三角形がつぶれて安全チェックで
            # 弾かれることがある。そのときは揺れの幅を 2 割ずつ小さくして付け直す
            magnitude = swing["magnitude"]
            for _ in range(4):
                try:
                    edit(client, "swing_put", id=swing["id"], name=swing["id"], targets=[meshes[swing["layer"]]],
                         kind=swing["kind"], preset=swing["preset"], magnitude=magnitude, **options)
                    break
                except Exception as error:
                    if "GEOMETRY_NEW_DEGENERATE" not in str(error):
                        raise
                    magnitude = round(magnitude * 0.8, 4)
                    print("swing", swing["id"], "retry with magnitude", magnitude)
            else:
                raise RuntimeError(f"swing {swing['id']} keeps degenerating")
            print("swing", swing["id"])

        rig_eyes(client)
        rig_closed_mouth(client)
        rig_brow_angle(client)
        rig_face(client)
        rig_shoulders(client)
        tune_swing(client)

        # 自動生成の標準表情（笑顔・悲しみなど）は消し、このキャラクター用の表情に置き換える
        existing, _ = client.call("expression_list", {})
        for item in existing.get("expressions", []):
            if item["id"] not in EXPRESSIONS:
                edit(client, "expression_delete", id=item["id"])
        for expression_id, entries in EXPRESSIONS.items():
            edit(client, "expression_put", expression={
                "id": expression_id, "name": expression_id, "fade_in": 0.4, "fade_out": 0.4,
                "entries": [{"parameter": p, "blend": b, "value": v} for p, b, v in entries],
            })
            print("expression", expression_id)

        result = edit(client, "project_export_model", output_directory=output)
        print(json.dumps(result, ensure_ascii=False)[:600])
        write_motions(output)
        edit(client, "project_save_as", path=str(Path(output) / "utopia.psd2live"))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
