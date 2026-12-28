import sharp from "sharp";

const MAX_JPEG_BYTES = 8 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_JPEG_BYTES / 3) * 4;
const MAX_SIDE = 192;
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const JPEG_QUALITY = 85;

function decodeJpegBase64(value: string) {
  if (value.length > MAX_BASE64_LENGTH) return null;
  const jpeg = Buffer.from(value, "base64");
  // Buffer は不正な文字や余分な改行を読み飛ばすので、元の文字列に戻るかで標準の Base64 か確かめる
  if (jpeg.toString("base64") !== value || jpeg.byteLength > MAX_JPEG_BYTES) return null;
  // SVG など他の形式を画像ライブラリに読ませないよう、先頭のバイトで断る
  return jpeg.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE) ? jpeg : null;
}

/**
 * 端末が送った Base64 の JPEG を確かめ、公開用の id を付ける。使えない画像なら null。
 * 位置情報などのメタデータは、sharp で書き出し直すと残らない。
 */
export async function createPhoneArtwork({ base64 }: { base64: string }) {
  const input = decodeJpegBase64(base64);
  if (!input) return null;
  try {
    const image = sharp(input, { limitInputPixels: MAX_SIDE * MAX_SIDE, autoOrient: true });
    const { width, height } = await image.metadata();
    if (width > MAX_SIDE || height > MAX_SIDE) return null;
    const jpeg = await image.jpeg({ quality: JPEG_QUALITY }).toBuffer();
    return { artworkId: crypto.randomUUID(), artworkJpeg: jpeg.toString("base64") };
  } catch {
    return null;
  }
}
