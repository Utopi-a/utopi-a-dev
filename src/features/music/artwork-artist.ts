import { normalizeName } from "@/features/music/track-identity";

const TOPIC_SUFFIX = /\s+- Topic$/;
const TRAILING_LIST = /^([^()（）]+)[(（]([^()（）]+)[)）]$/;
// 「・」や「/」は 1 人の名前の中にも現れるので、区切りとみなさない
const LIST_DELIMITER = /[,，、]/;
const MIN_MEMBERS = 3;
const NOT_A_MEMBER =
  /[:：]|\b(?:feat|ft|featuring|with|prod|cv|aka|a\.k\.a|formerly|covers?|covered|karaoke|live|(?:re)?mix|ver|version|edit|remaster(?:ed)?|instrumental|acoustic)\b|カバー|カヴァー|歌ってみた|カラオケ|ライブ|ライヴ|リミックス|バージョン|リマスター|インスト|アコースティック|別名|名義|^旧/;

function isMemberList(list: string) {
  const members = list.split(LIST_DELIMITER).map(normalizeName);
  return (
    new Set(members).size === members.length &&
    members.length >= MIN_MEMBERS &&
    members.every((member) => /\p{L}/u.test(member) && !NOT_A_MEMBER.test(member))
  );
}

/**
 * 外部のジャケット検索に使うアーティスト名を返す。末尾の「 - Topic」と、3 人以上のメンバー一覧だけを外す。
 * 括弧の中が本当にメンバーかは文字列だけで確かめられないので、一覧を外した名前は再生時間が分かる曲にだけ使う。
 */
export function artworkArtistName(artist: string): string {
  const name = artist.trim().replace(TOPIC_SUFFIX, "");
  const [, group, list] = TRAILING_LIST.exec(name) ?? [];
  return group && list && isMemberList(list) ? group.trim() : name;
}
