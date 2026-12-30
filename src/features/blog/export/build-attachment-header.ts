/** 日本語の題名は filename* に入れ、対応しない相手には ASCII だけの filename を見せる。 */
export function buildAttachmentHeader({
  name,
  asciiName,
  extension,
}: {
  name: string;
  asciiName: string;
  extension: "md" | "json";
}) {
  // 1 文字が UTF-8 で 3〜4 バイトになり、ファイル名の上限（255 バイト）に当たるので短くする
  const safeName = [...name.replace(/[\p{Cc}\\/:*?"<>|]/gu, "-").trim()].slice(0, 60).join("");
  const encoded = encodeURIComponent(`${safeName || asciiName}.${extension}`).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${asciiName}.${extension}"; filename*=UTF-8''${encoded}`;
}
