import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function createEncryptionKey() {
  return randomBytes(32).toString("base64");
}

/** IV、暗号文、認証タグの順に並べる。object の key を認証に含め、別の画像や幅との差し替えを検出する。 */
export function encryptAsset({
  body,
  encryptionKey,
  objectKey,
}: {
  body: Uint8Array;
  encryptionKey: string;
  objectKey: string;
}) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, Buffer.from(encryptionKey, "base64"), iv);
  cipher.setAAD(Buffer.from(objectKey));
  return Buffer.concat([iv, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
}

/** 鍵・中身・置き場所のどれかが暗号化したときと違えば例外を投げる。 */
export function decryptAsset({
  encrypted,
  encryptionKey,
  objectKey,
}: {
  encrypted: Uint8Array;
  encryptionKey: string;
  objectKey: string;
}) {
  const tagStart = encrypted.length - TAG_BYTES;
  const decipher = createDecipheriv(
    ALGORITHM,
    Buffer.from(encryptionKey, "base64"),
    encrypted.subarray(0, IV_BYTES),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAAD(Buffer.from(objectKey));
  decipher.setAuthTag(encrypted.subarray(tagStart));
  return Buffer.concat([decipher.update(encrypted.subarray(IV_BYTES, tagStart)), decipher.final()]);
}
