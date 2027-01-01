# ブログ

ChatGPT、Claude、CLI から下書きと改稿案を作成できます。公開・取り下げ・削除は、持ち主と、持ち主が接続時にその権限を付けたエージェントに限ります。

| 場所 | 用途 |
| --- | --- |
| `/blog`、`/blog/<slug>` | 公開中の記事と短文。一覧には Zenn と note の記事へのリンクも並ぶ |
| `/blog/feed.xml` | 自分の公開記事の RSS |
| `/lab/blog/manage` | 原稿の一覧。`?compose=1` で短文の入力を開く |
| `/lab/blog/manage/<id>` | 原稿の確認、修正メモ、改稿案、編集、公開 |
| `/lab/blog/products` | 商品、クリック、確定した成果 |
| `/lab/blog/connections` | エージェントの接続の許可と取り消し |

`/lab/blog` を使えるのは、メール確認済みで `OWNER_EMAILS` に一致するアカウントだけです。`OWNER_EMAILS` が空なら誰も使えません。

## ChatGPT と Claude の接続

ChatGPT の「Add custom MCP server」または Claude の「カスタムコネクタを追加」で、サーバー URL に `https://www.utopi-a.dev/api/blog/mcp` を指定し、OAuth を選びます。ブログにログインし、接続先と権限を確認して「接続を許可」を押します。Amazon の認証情報は入力しません。

通常の接続で原稿や修正メモ、商品を読み取れます。下書きの保存、点検、改稿案の提出もできます。「公開・取り下げ・削除も許可する」を選んだ接続には `publish_post`、`withdraw_post`、`delete_post` が加わります。接続の有効期間は90日です。権限を変えるには `/lab/blog/connections` で接続を取り消し、接続し直します。

### 画像のアップロード

すべての接続で `upload_asset` を使えます。エージェントが手元の JPEG・PNG・WebP を送ると、画像は非公開で保存されます。返ってきた `asset.url` は、本文に `![説明](/blog/media/<id>)` の形で書きます。公開中の記事で使うまで、画像は持ち主にしか見えません。同じ画像を再送すると、前に保存した画像が返ります。

| 引数 | 内容 |
| --- | --- |
| `fileName` | ファイル名。1〜200 文字 |
| `dataBase64` | padding 付きの標準 Base64。改行と `data:` の接頭辞は付けない。最大 1,048,576 文字 |

MCP のリクエストは JSON 全体で 1MiB までです。Base64 にすると大きさが約 4/3 倍になるため、元のファイルは 750KiB 以下を目安にし、超える画像は先に縮小します。上限を超えたリクエストには 413 が返ります。

Base64 は、Codex などのエージェントがファイルを読むプログラムで作り、そのまま引数に渡します。

```js
const dataBase64 = (await readFile(path)).toString("base64");
```

文字列を手で書き写す必要も、画像を外部に公開する必要もありません。URL を渡しても画像は取得しません。

## CLI の接続

```bash
pnpm blog login --name "Claude"
```

端末に出た URL を、ログイン中のブラウザで開きます。確認コードが端末と同じなら「許可する」を押します。秘密の値は端末の `~/.config/utopi-blog/credentials.json` にだけ保存され、画面や端末の出力には出ません。サーバーに残るのは SHA-256 だけです。接続は 90 日で切れ、`/lab/blog/connections` でいつでも取り消せます。

手元のサーバーにつなぐときは `--origin http://localhost:3000` を付けます。

## 公開・取り下げ・削除

編集画面の「原稿を削除」から削除できます。公開中の原稿は、最初に取り下げます。次の確認で「完全に削除」を押すと本文、履歴、修正メモ、改稿案は戻せません。再送による復活を防ぐため、削除した原稿の ID を残します。画像と登録商品は別に管理しています。

CLI の接続時にも「公開・取り下げ・削除も許可する」を選べます。次の API はその接続の Bearer トークンを使います。本文は JSON で、`expectedRevision` に読み取った版番号を指定します。別の画面で編集が進んでいたら、原稿を読み直してください。

| 操作 | API | 追加の指定 |
| --- | --- | --- |
| 公開 | `POST /api/blog/agent/posts/:id/publish` | 公開前の点検に通ること |
| 取り下げ | `POST /api/blog/agent/posts/:id/withdraw` | なし |
| 削除 | `DELETE /api/blog/agent/posts/:id` | 非公開の原稿に `"confirmDelete": true` |

## 記事を書いて公開する

1. エージェントが下書きを作る。

   ```bash
   pnpm blog create draft.md          # 短文は --short
   pnpm blog check <id>
   pnpm blog preview <id>             # 持ち主が開く URL
   ```

2. 持ち主が確認画面で読み、直したい段落に修正メモを付ける。「AI への依頼文を作る」で、記事の id と手順をまとめた文をコピーできる。
3. エージェントが読み直して改稿案を出す。

   ```bash
   pnpm blog read <id> --out draft-2.md
   pnpm blog comments <id>
   pnpm blog revise <id> draft-2.md --note "直した点" --comments <メモの id>
   ```

4. 持ち主が差分を見て「下書きに反映」か「見送る」を選び、公開する。改稿案の後に下書きを直していたときは、ボタンが「今の下書きと置き換える」に変わる。置き換えると、その間の変更は下書きから消える（履歴からは戻せる）。

`pnpm blog draft` は下書きを直接書き換えます。使えるのは、持ち主がまだ編集も公開もしていない原稿だけです。それ以外では改稿案を出します。

原稿の版が手元より進んでいると、CLI は書き込まずに失敗します。`read` で読み直し、変更を入れ直してください。

### 短文

一覧の「短文を書く」から、題名もタグも付けずに投稿します。写真は選ぶだけで添えられ、4MB を超える写真と HEIC は送信前に縮小・変換します。

投稿の直後に「取り消す」を押すと、公開をやめて、本文と写真を入力欄に戻します。別の画面で更新を公開した後なら、新しい内容を下げないよう取り消しません。通信が切れて結果が分からないときは、同じ画面からもう一度公開すれば二重になりません。その間に別の画面で直したり取り下げたりしていた場合は、先の短文には触れず、別の短文として公開するかを確かめます。

公開した短文の「記事に広げる」は、同じ本文で記事の下書きを作り、エージェントへの依頼を修正メモとして残します。元の短文はそのままです。

### スマホのホーム画面に置く

`/lab/blog/manage` を開いて追加すると、「ブログ投稿」のアイコンから短文の入力を直接開けます。実包帳簿とは別のアプリとして並びます。ログインが切れているときは、ログインした後に入力へ進みます。

- iOS: Safari の共有メニューから「ホーム画面に追加」
- Android: Chrome のメニューから「ホーム画面に追加」、続けて「インストール」

### 原稿ファイル

Markdown の先頭に front matter を付けます。値は JSON で書きます。

```markdown
---
title: "題名"
excerpt: "一覧と検索結果に出す説明"
tags: ["充電", "OPPO"]
---

本文
```

確認画面の「Markdown を書き出す」と `read` は、同じ形に `id`、`revision`、`kind` を足して出力します。`/api/blog/export` を開くと、全原稿を 1 つの JSON で保存できます。

## Markdown

CommonMark と GitHub Flavored Markdown（表、タスクリスト、打ち消し線、自動リンク、脚注）に、数式（`$…$`、`$$…$$`）、商品、リンクカードと埋め込みを加えています。公開ページとプレビューは同じ処理で描画します。

| 書き方 | 動作 |
| --- | --- |
| 改行 | 記事では CommonMark のとおり、行末の空白 2 つか `\` で改行。短文では改行がそのまま残る |
| `~~文字~~` | 打ち消し線。「10~20」を崩さないよう、`~` 1 つでは反応しない |
| `![説明](/blog/media/<id> "見出し")` | アップロードした画像。`"見出し"` は画像の下に出る |
| `::product[<id>]` | 商品のカード。前後を空行で区切り、1 段落に 1 つ書く |
| `<div>` などの HTML | 実行せず、書いた文字のまま表示 |

題名が空の記事、登録の無い画像や商品、使えないリンクがあると公開できません。

### 本文とタグの入力

記事の編集画面と短文の投稿欄では、本文を選んで「書式」から見出しや引用、コード、数式などを挿入できます。表計算ソフトからコピーしたタブ区切りの文字を選んで「表」を押すと、先頭行が見出しになります。

- **脚注**を付けるには、文を選んで「脚注」を押し、補足や出典を書きます。選択した文の直後に `[^1]`、本文の末尾に `[^1]: 補足や出典` が入ります。同じ出典をもう一度使うときは「既存の脚注を使う」から選びます。定義の抜け、重複、未使用は公開前の点検で行番号とともに知らせます。
- **箇条書き、番号リスト、チェックリスト**の行末で Enter を押すと次の項目を作ります。空の項目で Enter を押すとリストを終えます。
- **ショートカット**は ⌘ または Ctrl と組み合わせます。太字は B、斜体は I、リンクは K、コードは E、打ち消し線は Shift + X です。
- **記事のタグ**は自分の原稿でよく使うものから候補が出ます。ひらがなで「かめ」と入力すると「カメラ」も見つかります。タップか、上下の矢印キーと Enter で選べます。

### URL からカードを作る

商品登録は不要です。記事では HTTPS の URL を前後に空行を入れて貼ります。短文なら、感想の次の行に URL を置けます。文中のリンクやコード例はそのまま残ります。

編集画面では、本文の文字や URL を選んで「カード」を押すと、選択した部分が題名か URL の欄に入ります。AI に原稿を頼むときも、次の例と同じ Markdown が使えます。

```markdown
https://zenn.dev/utopi_a

::card[ほかの記事を読む](https://note.com/utopia_biol)

::ad[愛用の折りたたみ傘](https://shop.example.com/umbrella?ref=demo)
```

URL だけなら、対応する動画や音楽はプレーヤー、SNS の投稿は埋め込み、その他のページはリンクカードになります。`::card` なら動画もカードにでき、角括弧に書いた題名が優先されます。判別できない広告は「広告リンク」にチェックするか、`::ad` を使ってください。読者が押すリンクには、原稿の URL を使います。Amazon の公式 API で商品情報を取得できた場合だけ、同じ商品とタグを指す公式リンクに切り替えます。

| 種類 | 主な対応先と条件 |
| --- | --- |
| 動画・配信 | YouTube（ショート、開始位置、再生リストを含む）、Vimeo、ニコニコ動画、ニコニコ生放送、TikTok、Twitch、Kick、ツイキャスの配信、bilibili、Streamable、Loom、TED、Internet Archive、Dailymotion のプレーヤー用 URL |
| 音楽 | Spotify、Apple Music、Amazon Music、SoundCloud、Mixcloud、Deezer、TIDAL、Audiomack、Bandcamp のプレーヤー用 URL |
| ラジオ・ポッドキャスト | Apple Podcasts、stand.fm、Voicy、Radiotalk、LISTEN、Acast、Audioboom、Podbean、Spreaker、Transistor |
| 投稿・画像 | X（Twitter）、Instagram、Threads、Facebook、Reddit、note、Bluesky、LinkedIn、Telegram、Pinterest、GIPHY、一部の Mastodon と Misskey |
| 資料 | Speaker Deck、SlideShare、ドクセル、Canva の閲覧用 URL、Google ドライブのファイル、Google ドキュメント・スライド・スプレッドシートのウェブ公開用 URL |
| 共同作業・予約 | Miro、Notion、Padlet、Airtable、Google フォーム、Google カレンダー、Calendly、Tally、Typeform |
| グラフ | Datawrapper、Flourish、Our World in Data、Tableau Public、Power BI、Looker Studio |
| 地図・ルート | 地理院地図、OpenStreetMap、Google マイマップ、Google マップの埋め込み用 URL、Strava、komoot、Ride with GPS |
| 開発 | CodePen、CodeSandbox、StackBlitz、JSFiddle、.NET Fiddle、Svelte Playground、Observable、marimo、asciinema、Hugging Face Spaces |
| デザイン・作品 | Figma、Excalidraw の閲覧用 URL、Sketchfab、Spline、LottieFiles、OpenProcessing、p5.js Web Editor、Scratch、itch.io |

対応するのは各サービスが埋め込みに使える公開 URL の一部です。共有リンクに編集権限や閲覧用の鍵が含まれていないか、投稿前に確かめてください。通常の共有 URL から埋め込み先を特定できない場合はカードになります。提供元が表示を制限しているときも元のページを開けます。

下書きの URL を外部へ送らないよう、プレビューでは外部の題名や画像を取得しません。プレーヤーや投稿は表示ボタンを押したときだけ読み込みます。共有 URL から提供元への問い合わせが必要な Speaker Deck、SlideShare、Bluesky の投稿は公開後に埋め込みに変わります。公開後はリンク先の題名や説明、画像を取得できる場合に表示します。初回の取得を待たずに本文が読めるよう、まず URL から作ったカードを出します。通常のリンク先から取得するのは記事ごとに最大 8 件、短文ごとに最大 2 件です。Amazon の Creators API には別の上限があり、記事ごとに最大 40 商品、短文ごとに最大 2 商品を照会します。

公開記事の末尾では、記事の URL または Markdown のリンクをコピーできます。端末の共有機能が使える場合は「共有」も表示します。

## 公開と非公開の境界

- 公開側が読むのは、`blog_post.published_revision_id` が指す `blog_revision` だけです。公開後に下書きを直しても、もう一度公開するまで表示は変わりません。
- 画像は、公開中の記事か、その記事が使う商品が参照しているものだけを配信します。保存先の R2 は公開ドメイン付きなので、画像ごとの鍵で暗号化して置き、鍵は DB に持ちます。
- `/blog`、`/lab/blog`、`/api/blog` は Service Worker に保存しません。
- 記事の画像は `next/image` で変換しません。変換後の画像が別のキャッシュに残るためです。サイト内のほかの画像を `next/image` で出すときは、`next.config.ts` の `localPatterns` に場所を足します。
- 書きかけは、保存できるまで開いたブラウザの localStorage に残ります。共用の端末では使わないでください。
- 取り下げた記事は、記事のページと一覧からは次の表示で消えます。画像、RSS、OGP 画像は CDN に最大 5 分、画像はブラウザにも最大 1 分残ることがあります。

## Zenn と note

`https://zenn.dev/utopi_a/feed` と `https://note.com/utopia_biol/rss` から、題名、URL、公開日だけを取り込みます。更新は 1 日 1 回の cron（`CRON_SECRET` が必要）と、前回から 6 時間たった後の `/blog` の表示です。取得に失敗したときは、前回の一覧を残します。

## 商品と広告

「カード」の URL 欄には、商品名と URL を含む共有文も貼れます。自分で撮った写真を使うときは「写真を添える」を押します。商品登録は不要です。AI で書く場合も、アップロード済みの画像を次のように指定できます。

```markdown
::card[![折りたたみ傘](/blog/media/00000000-0000-0000-0000-000000000000)](https://shop.example.com/umbrella)
```

画像の ID は自分の画像のものに置き換えます。広告なら `::card` を `::ad` に変えます。写真を指定すると、そのカードには外部から情報を取得しません。

Amazon、楽天市場、Yahoo!ショッピング、メルカリ、ユニクロ、無印良品、サウンドハウス、紀伊國屋書店、Steam、App Store、Google Play などの商品ページは、URL を貼るだけで販売先を表示します。短縮 URL の転送先は確認しません。`amzn.to`、`amzn.asia`、`a.co` は広告として扱います。商品名が分からない場合は `::card[折りたたみ傘](https://…)` で名前を付けられます。

Yahoo!ショッピングの短縮広告リンクに画像を付けるには、原稿で短縮 URL の後に半角スペースを入れ、元の商品ページの URL を二重引用符で囲みます。

```md
::ad[商品名](https://yahoo.jp/abc123 "https://store.shopping.yahoo.co.jp/shop/item.html")
```

読者がクリックすると短縮 URL が開きます。ブログは画像の取得に元の商品ページだけを使います。検索結果やクエリ付きの URL は指定できません。

[Amazon の利用条件](https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/introduction)を満たしたら、[管理画面](https://affiliate.amazon.co.jp/creatorsapi/)でアプリを作成し、日本向けの認証情報を発行します。Amazon.co.jp の商品名と画像を自動取得する場合は、[Creators API](https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/get-started/using-curl) の日本向け認証情報を `AMAZON_CREATORS_CLIENT_ID`、`AMAZON_CREATORS_CLIENT_SECRET`、`AMAZON_CREATORS_PARTNER_TAG` に設定します。対象は ASIN を含み、`tag` が設定値と一致する直接の商品 URL です。Amazon の商品ページを直接読み取って画像を集めることはしません。未設定でもカードは使えます。Amazon アソシエイトに参加したら、API を使う前でも `AMAZON_CREATORS_PARTNER_TAG` を設定してください。Amazon の広告がある記事に参加表記を追加します。

本文に直接貼った広告にも下記の表示設定と記事冒頭の広告表記が適用されます。商品ごとのクリック集計や複数の記事での一括修正には商品登録を使います。

`/lab/blog/products` で登録した商品は、複数の記事で使い回せます。リンクを直すと、使っている記事すべてに反映されます。広告として登録したリンクを公開側に出すかは、`BLOG_AFFILIATE_ENABLED` で決まります。

- 変数が無いとき: Vercel の本番（`VERCEL_ENV` が `production`）だけで出ます。プレビューと手元では出ません。
- `true`: どの環境でも出ます。
- `false`、空文字、そのほかの値: どの環境でも出ません。

Vercel の Hobby プランは商用利用できません。Hobby の本番で動かす間は `false` を設定してください。

クリックはサイトが数えた値です。確定した成果は、提携先の管理画面で確かめた値を月ごとに入力します。クリックから成果は推定しません。取り扱いを終えた商品やリンクの無い商品を使っている記事と、商品を使っていて最後の公開から 180 日を過ぎた記事は、「見直しの候補」に出ます。

## 本番へ出すとき

- migration は追加だけです。`main` への push で migration と Vercel の build が同時に始まるため、build は DB を読みません。migration が当たる前の `/blog` は、外部の記事だけを表示します。
- 新しく必須になる環境変数はありません。画像の保存には、ギャラリーと同じ `GALLERY_STORAGE_*` を使います。

## 手元で確かめる

```bash
E2E_DATABASE_URL=postgresql://postgres:example@127.0.0.1:55442/blog_local pnpm test:blog-server
pnpm test:blog-e2e
```

`test:blog-server` は接続先に一時的な DB を作り、終わると消します。`127.0.0.1` と `localhost` 以外の DB では動きません。`test:blog-e2e` は本番 build を PC とスマホの画面幅で操作します。準備は [e2e/blog/README.md](../e2e/blog/README.md) を参照してください。
