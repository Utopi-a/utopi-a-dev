# ブログの画面操作テスト

本番 build を、専用のローカル DB と手元の偽 S3 につないで操作する。PC（1280px）とスマホ（390px）の Chromium で同じ流れを動かす。

```sh
pnpm test:blog-e2e
```

- DB は `127.0.0.1:55442` の `blog_e2e` だけを使う。**実行のたびに削除して作り直す**ので、`E2E_DATABASE_URL` がほかの DB を指していると起動しない。
- port 4310（アプリ）と 4311（偽 S3）を使う。どちらかが使用中なら失敗する。
- 外部のサイトには接続しない。Zenn と note は架空の記事を DB に入れ、リンク先はブラウザの中で応答を返す。
- 利用者はテストごとに登録 API で作り、メール確認済みの状態だけを DB で付け、ログインは画面で行う。利用者を消すと原稿と画像の記録も消える。

| ファイル | 確かめること |
| --- | --- |
| `mcp.spec.ts` | ChatGPT と Claude の認可、取り消し、権限別のツールと原稿の公開・削除 |
| `agent-workflow.spec.ts` | CLI の接続、下書き、メモ、改稿案、反映、公開 |
| `quick-post.spec.ts` | 写真付きの短文、取り消し、一覧・記事・feed・sitemap からの消去、応答が届かなかった後の再送、別の端末の更新後の取り消し、持ち主ごとの書きかけ |
| `install.spec.ts` | ホーム画面に置くアプリの登録情報、実包帳簿との区別、起動からログインを経て短文の入力まで |
| `publication.spec.ts` | 更新の公開、過去の版の復元、取り下げ |
| `delete.spec.ts` | 下書きの削除、公開中の原稿の取り下げから削除まで、確認中に別の端末で直された原稿や公開された原稿を消さないこと |
| `edit-conflict.spec.ts` | 2 つの端末、2 つのタブでの編集 |
| `confidentiality.spec.ts` | 匿名と持ち主でない利用者に下書きが漏れないこと |
| `service-worker.spec.ts` | CacheStorage にブログの応答が残らないこと |
| `markdown.spec.ts` | 記法の表示、コードのコピー、横のはみ出し |
| `writing.spec.ts` | 脚注の挿入・再利用と往復、書式と表、短文の誤送信防止、タグ候補 |
| `image-optimizer.spec.ts` | 記事の画像が画像変換の cache に入らないこと、既存の画像の縮小 |
| `products.spec.ts` | 商品のクリック数、広告リンクの非表示 |
| `embeds.spec.ts` | 記事と短文の埋め込み、表示前の外部通信の抑止、商品登録なしのカード、広告を出さない設定と RSS |
| `insert-card.spec.ts` | 選択した URL や共有文からのカード挿入、取り消し、自動保存、写真の公開範囲 |
| `share-post.spec.ts` | 記事の URL と Markdown のコピー、端末の共有機能 |
