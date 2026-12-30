import type { ExternalPost } from "@/features/blog/model";

export type ExternalFeed = {
  source: ExternalPost["source"];
  feedUrl: string;
  /** 配信元の XML が書き換えられても、自分の記事以外へのリンクを載せないための条件 */
  postUrlPattern: RegExp;
};

export const externalFeeds: readonly ExternalFeed[] = [
  {
    source: "zenn",
    feedUrl: "https://zenn.dev/utopi_a/feed",
    postUrlPattern: /^https:\/\/zenn\.dev\/utopi_a\/articles\/[A-Za-z0-9_-]+$/,
  },
  {
    source: "note",
    feedUrl: "https://note.com/utopia_biol/rss",
    postUrlPattern: /^https:\/\/note\.com\/utopia_biol\/n\/[A-Za-z0-9_-]+$/,
  },
];
