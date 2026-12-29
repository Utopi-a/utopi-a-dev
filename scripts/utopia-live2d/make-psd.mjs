// パーツ画像（4 倍キャンバス）を、PSD2Live が部位を読み取れるレイヤー名で 2 倍キャンバスの PSD にまとめる。
// 閉じ目は入れない（PSD2Live がまぶたを下ろして閉じる方が、差し替えより自然に動くため）。
//   node scripts/utopia-live2d/make-psd.mjs <出力 PSD のパス>
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { writePsdBuffer } from "ag-psd";
import sharp from "sharp";

// 中間生成物の作業フォルダ（git 対象外）
const layersDir = path.resolve(import.meta.dirname, "../../tmp/utopia-puppet-work/layers4x");
const out = process.argv[2];
const scale = 0.5;
const canvas = { width: 2048, height: 3072 };

// 奥から手前の順。[ファイル名, PSD2Live のレイヤー名]
const order = [
  ["hair_back", "back hair", "leftLocks"],
  ["hair_back", "back hair 4", "rightLocks"],
  ["arm_R", "handwear-r"],
  ["arm_L", "handwear-l"],
  ["torso", "topwear"],
  // 肩から二本線の裾までのケープ襟。胴の服として胴と一緒に動かし、袖（腕）より手前に描く（fit_parts.py）
  ["cape_side_R", "topwear 2"],
  ["cape_side_L", "topwear 3"],
  ["tie", "neckwear 2", "shortTail"],
  ["tie", "neckwear 3", "longTail"],
  ["tie", "neckwear", "knot"],
  ["tie", "neckwear 4", "frontTail"],
  // ブローチは布と一緒に揺らさない（金具なので変形させない）
  ["brooch", "objects"],
  // 横髪（画面右・顔より奥）は 2 束。顔に近い L1 を手前に（split_hair.py）
  ["hair_side_L_L2", "back hair 3"],
  ["hair_side_L_L1", "back hair 2"],
  ["face", "face"],
  ["cheek", "腮红"],
  ["mouth_closed", "mouth close"],
  ["mouth_open_a", "mouth open"],
  // 驚きの「お」の口（ParamMouthO で出す）。mouth open 系の名前にすると口の開きが 0 のとき自動で消えるので、顔の 2 枚目にする
  ["mouth_open_o", "face 2"],
  ["eye_white_R", "eyewhite-r"],
  ["iris_R", "irides-r"],
  // 下まつ毛は顔ではなく目のレイヤーにする（顔に結合すると、頭の向きで目と顔の動きがずれて離れる）
  ["eyelash_lower_R", "eyelash 2-r"],
  ["eyelash_upper_R", "eyelash-r"],
  ["eye_white_L", "eyewhite-l"],
  ["iris_L", "irides-l"],
  ["eyelash_lower_L", "eyelash 2-l"],
  ["eyelash_upper_L", "eyelash-l"],
  ["brow_R", "eyebrow-r"],
  ["brow_L", "eyebrow-l"],
  ["ear_L", "ear-l"],
  ["earring_L", "earwear-l", "hoop"],
  ["earring_L", "earwear 2-l", "jewel"],
  // 横髪（画面左・手前）は分けない（split_hair.py）
  ["hair_side_R_R1", "front hair 2"],
  // 編み込みは揺らさず頭と一緒に動かす（髪として扱うと前髪の揺れが付く）
  ["braid_L", "headwear 2"],
  ["ribbon_L", "headwear 4", "ribbonTail"],
  ["ribbon_L", "headwear", "ribbonLoop"],
  // アホ毛は前髪の後ろに描き、付け根を頭頂の分け目の毛の下に潜らせる（手前だと付け根の尖った端が見えて二股に見える）
  ["ahoge", "front hair 4"],
  // 前髪は 5 束。奥から F5（右へ払う短い束）・F1・F2・F4・F3（中央の細い束）の順（split_hair.py）
  ["hair_front_F5", "front hair 7"],
  ["hair_front_F1", "front hair 8"],
  ["hair_front_F2", "front hair 9"],
  ["hair_front_F4", "front hair 10"],
  ["hair_front_F3", "front hair"],
  // 髪飾りは前髪の毛先より手前に見える
  ["hairpin", "headwear 3"],
];

// 分割線は 2048×3072 の PSD 座標。後ろ髪は首の裏、タイは結び目の裏で重ね、
// 左右の揺れが逆になっても地が見えないようにする。耳飾りは丸カンを支点にする。
const masks = {
  leftLocks: "M0 0 H1060 V3072 H0 Z",
  rightLocks: "M1000 0 H2048 V3072 H1000 Z",
  hoop: "M0 0 H2048 V1434 H0 Z",
  jewel: "M0 1429 H2048 V3072 H0 Z",
  ribbonLoop: "M1460 990 H1650 V1156 H1564 Q1506 1114 1460 1040 Z",
  ribbonTail: "M1460 1020 L1570 1133 H1650 V1400 H1460 Z",
};

// 胴が回っても袖の内側が途切れないよう、ケープの下から袖の裏へ布を折り返す。
// 元の袖口よりも奥に置くため、肩の二本線と表側のしわは動かさない。
function extendSleeve(data, side) {
  const direction = side === "arm_L" ? 1 : -1;
  const seam = direction === 1 ? 1535 : 537;
  const pixel = (x, y) => 4 * (y * canvas.width + x);
  for (let y = 2670; y < canvas.height; y++) {
    for (let dx = -104; dx < 100; dx++) {
      const target = pixel(seam + dx * direction, y);
      if (data[target + 3] >= 245) continue;
      const source = pixel(seam + (24 + Math.abs(dx)) * direction, Math.max(2762, y));
      data.copy(data, target, source, source + 4);
    }
  }
}

// 前垂れの根元と左右の布の上端は、金具と結び目の下に潜らせる。
// [素材上の切り出し矩形, PSD 上の配置矩形]。余白には隣の布を含めない。
const tiePieces = {
  knot: [[315, 32, 395, 268], [830, 1811, 441, 300]],
  frontTail: [[430, 345, 201, 484], [965, 1874, 209, 532]],
  shortTail: [[100, 337, 245, 616], [796, 1902, 255, 740]],
  longTail: [[682, 335, 241, 675], [1040, 1900, 262, 886]],
};

async function tiePart(name) {
  const [[left, top, width, height], [x, y, w, h]] = tiePieces[name];
  const data = await sharp(path.join(import.meta.dirname, "source/tie-parts.png"))
    .extract({ left, top, width, height }).ensureAlpha().raw().toBuffer();
  // 布は紫。境界の緑の混色を抜いてから拡縮し、明るい背景でも縁を残さない。
  for (let i = 0; i < data.length; i += 4) {
    const spill = Math.max(0, data[i + 1] - (data[i] + data[i + 2]) / 2);
    if (!spill) continue;
    const alpha = Math.max(0, 1 - spill / 244);
    data[i + 3] = Math.round(255 * alpha);
    if (alpha < 0.05) continue;
    data[i] = Math.min(110, data[i] / alpha);
    data[i + 2] = Math.min(130, data[i + 2] / alpha);
    data[i + 1] = Math.max(0, (data[i] + data[i + 2]) / 2 - 10);
  }
  const pixels = await sharp(data, { raw: { width, height, channels: 4 } })
    .resize(w, h, { fit: "fill" }).raw().toBuffer();
  return { left: x, top: y, imageData: { width: w, height: h, data: new Uint8ClampedArray(pixels) } };
}

async function loadLayer(file, mask) {
  if (file === "tie") return tiePart(mask);
  const layer = sharp(path.join(layersDir, `${file}.png`)).resize(canvas.width, canvas.height);
  if (mask) {
    const pathData = masks[mask];
    if (!pathData) throw new Error(`Unknown layer mask: ${mask}`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="3072"><path d="${pathData}"/></svg>`;
    layer.composite([{ input: Buffer.from(svg), blend: "dest-in" }]);
  }
  const { data, info } = await layer.raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  if (file === "arm_L" || file === "arm_R") extendSleeve(data, file);
  let minX = info.width, minY = info.height, maxX = -1, maxY = -1;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[(y * info.width + x) * 4 + 3] > 2) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) throw new Error(`Empty layer: ${file} ${mask ?? ""}`);
  const left = Math.max(0, minX - 4), top = Math.max(0, minY - 4);
  const width = Math.min(info.width, maxX + 5) - left, height = Math.min(info.height, maxY + 5) - top;
  const pixels = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left, top, width, height }).raw().toBuffer();
  return { left, top, imageData: { width, height, data: new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength) } };
}

const children = [];
const neutral = [];
for (const [file, name, mask] of order) {
  const part = await loadLayer(file, mask);
  children.push({ name, ...part });
  // 静止画は口の差分や照れの差分を外す。自動リグの仮の唇まで写さない。
  if (!["mouth_open_a", "mouth_open_o", "cheek"].includes(file)) {
    const { width, height, data } = part.imageData;
    neutral.push({ input: Buffer.from(data), raw: { width, height, channels: 4 }, left: part.left, top: part.top });
  }
  console.log("layer", name);
}
await writeFile(out, writePsdBuffer({ ...canvas, children }, { generateThumbnail: false, noBackground: true }));
const still = await sharp({ create: { ...canvas, channels: 4, background: "#00000000" } })
  .composite(neutral).png().toBuffer();
await sharp(still).resize(900, 1350).png().toFile(path.join(path.dirname(out), "poster.png"));
console.log("psd", out);
