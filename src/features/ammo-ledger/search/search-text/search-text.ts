const katakanaToHiraganaOffset = 0x60;

/** 全角・半角、大文字・小文字、カタカナ・ひらがな、空白の有無の違いをなくす。 */
function normalizeSearchText({ text }: { text: string }): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[ァ-ヶ]/g, (character) =>
      String.fromCharCode(character.charCodeAt(0) - katakanaToHiraganaOffset),
    );
}

/** 検索対象の項目を、matcher に渡す1つの文字列にまとめる。項目をまたいだ一致はさせない。 */
export function buildSearchText({
  fields,
}: {
  fields: readonly (string | null | undefined)[];
}): string {
  return fields
    .filter((field): field is string => Boolean(field))
    .map((text) => normalizeSearchText({ text }))
    .join("\n");
}

/** 空白で区切った語をすべて含むかを判定する関数を返す。検索語がなければ null。 */
export function buildSearchMatcher({
  query,
}: {
  query: string;
}): ((searchText: string) => boolean) | null {
  const terms = query
    .split(/\s+/)
    .map((term) => normalizeSearchText({ text: term }))
    .filter(Boolean);
  return terms.length > 0 ? (searchText) => terms.every((term) => searchText.includes(term)) : null;
}
