# 音楽の再生記録

Android の [Pano Scrobbler](https://github.com/kawaiiDango/pano-scrobbler) などから再生中の曲と再生履歴を受け取り、ホームの 1 行と `/music` に表示します。受信 API は ListenBrainz 互換の認証と送信に加え、停止通知に対応しています。

再生中の画像に対応するコードの配信前に、DB マイグレーション `0024_music_now_playing_artwork` を適用してください。

## 環境変数

| 変数 | 用途 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL |
| `MUSIC_TOKEN` | 送信元を確かめる秘密の値。空ならすべての受信を 503 で拒否する。`openssl rand -hex 32` などで作る（空白は使えない） |
| `MUSIC_PUBLIC` | `true` のときだけ公開する。それ以外では `/music` と `GET /api/music` が 404 になり、ホームにも出ない |
| `MUSIC_YOUTUBE_COVERS` | 任意。曲ごとに YouTube のサムネイルとリンク先を指定する。書き方は「曲の画像」を参照 |
| `MUSIC_ARTWORK_LOOKUP` | `MUSIC_PUBLIC` と両方が `true` のときだけ、受信した曲の画像を外部で検索する |
| `YOUTUBE_API_KEY` | 任意。YouTube Data API v3 の検索に使うサーバー専用キー |

受信と公開は独立しています。`MUSIC_PUBLIC` を切ったまま、記録だけを先に溜められます。

## スマホなしで試す

本番の DB とは別に、使い捨ての PostgreSQL を用意します。

```bash
export PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH"
initdb -D /tmp/music-trial-pg -U music -A trust
pg_ctl -D /tmp/music-trial-pg -o "-p 55443 -h 127.0.0.1" -l /tmp/music-trial-pg.log -w start
createdb -h 127.0.0.1 -p 55443 -U music music_local

export DATABASE_URL=postgres://music@127.0.0.1:55443/music_local
export MUSIC_TOKEN=local-trial-token MUSIC_PUBLIC=true
# 認証の設定は、音楽を使わないページも含めサイト全体の起動に必要
export BETTER_AUTH_SECRET=$(openssl rand -hex 32) BETTER_AUTH_URL=http://127.0.0.1:3000
pnpm exec drizzle-kit migrate
pnpm exec next dev --turbopack --hostname 127.0.0.1
```

別のターミナルから、再生中の曲と確定した記録を 1 件ずつ送ります。

```bash
API=http://127.0.0.1:3000/api/music/1
AUTH="Authorization: token local-trial-token"

curl -H "$AUTH" "$API/validate-token"

curl -H "$AUTH" "$API/submit-listens?return_msid=true" -d '{
  "listen_type": "playing_now",
  "payload": [{ "track_metadata": {
    "artist_name": "試しのアーティスト", "track_name": "試しの曲",
    "additional_info": { "duration_ms": 60000 } } }] }'

curl -H "$AUTH" "$API/submit-listens" -d '{
  "listen_type": "single",
  "payload": [{ "listened_at": '"$(date +%s)"', "track_metadata": {
    "artist_name": "試しのアーティスト", "track_name": "試しの曲" } }] }'
```

`http://127.0.0.1:3000/` と `/music` を開いておくと、再読み込みしなくても変わります。片付けは `pg_ctl -D /tmp/music-trial-pg stop` のあと、ディレクトリを消します。

自動テストは、起動した PostgreSQL に一時的な DB を作って実行します。

```bash
E2E_DATABASE_URL=postgres://music@127.0.0.1:55443/postgres pnpm test:music-server
```

## Pano Scrobbler の設定

「サービス」で「ListenBrainz系のインスタンス」を選び、次を入れます。

- API の URL: `https://<サイトのドメイン>/api/music/`（末尾の `/` まで。アプリが `1/submit-listens` を続けて付ける）
- トークン: `MUSIC_TOKEN` の値

Pano Scrobbler で通知へのアクセスを許可し、記録対象に Poweramp と YouTube Music Morphe だけを選びます。Pano だけを使う場合は「再生中の状態情報を送信する」をオンにします。

[Pano の送信処理](https://github.com/kawaiiDango/pano-scrobbler/blob/a7b9f5da145da319ea39b3ef0dceaaf77af194c1/composeApp/src/commonMain/kotlin/com/arn/scrobble/api/listenbrainz/ListenBrainz.kt#L80-L119)によると、Google Play 版は再生元のアプリ名を送信しません。曲とアーティストの順位は集計できますが、その記録からアプリ別の内訳は復元できません。

## Android から再生位置と停止を送る

[Android アプリ](../android/) 1.4 の「共有するアプリ」で対象を選びます。「アプリを追加」で端末内の再生アプリを選ぶか、共有中に自動で見つかったアプリのスイッチをオンにします。初期設定では Poweramp と YouTube Music の Morphe 版だけがオンです。以前の設定は更新後も引き継ぎます。

サイトを公開すると、選んだアプリで再生中の曲名や再生位置、曲の長さ、再生速度が誰でも見られます。通常の YouTube も選べますが、動画のタイトルも公開されるため、共有したくない場合はオフのままにしてください。アプリの選択はジャケットと再生履歴の送信にも適用されます。[アプリごとの設定方法](../android/README.md#共有するアプリ)も参照してください。

Pano は独立して送信するため、この設定は反映されません。履歴の送信元は Pano とこのアプリのどちらか一つを選びます。

1. スマホで署名済みの APK を開いて「再生中の曲を共有」をインストールします。サイトの `MUSIC_TOKEN` を貼り付け、「確認して共有を始める」を押します。
2. 「通知へのアクセスを設定」を押し、Android の「通知へのアクセス」を許可します。アプリは [MediaSession](https://developer.android.com/reference/android/media/session/MediaSessionManager) から再生状態を取得します。通知の本文は使いません。許可できない場合は、[Android アプリの初期設定](../android/README.md#初期設定) を確認してください。
3. 引き続き Pano で履歴を記録する場合は、Pano の「再生中の状態情報を送信する」だけをオフにします。Automate で停止を送っていた場合は、そのフローも止めます。
4. 再生すると `/music` に「再生中」が現れます。一時停止して次の画面更新で消え、再開して再び表示されれば設定完了です。

再生、再開、一時停止、停止は Android から直接検知します。曲の切り替え時に一瞬止まることがあるので、約 1 秒待ってから送ります。再生が続いている間も約 30 秒ごとに状態を送ります。サイトは受け取った位置と再生速度から表示を進めます。停止が届かない場合も、最後の受信から 75 秒で「再生中」の表示期限が切れます。通信が途切れたり Android が処理を休止したりすると、再生が続いていても一時的に消えることがあります。

曲名かアーティスト名が空、または 500 文字を超える曲は表示しません。プレイヤーが読み込み中の状態を返し続けた場合も、再生が再開するまで表示が消えます。

### 再生中のジャケット

Android アプリ 1.3 以降で「ジャケットも送る」をオンにすると、検索では見つからない曲も、プレーヤーが画像を渡していればホームと `/music` に表示できます。初期設定はオフです。共有対象に選んだアプリからだけ画像を受け取り、再生履歴の送信がオフでも使えます。

画像は長辺 192 ピクセル以下、7.5 KiB 以下の JPEG に縮小します。Base64 に変換した後の画像部分は 1 回あたり最大 10,240 バイトです。同じ曲の再生が続く間は、送信に成功した画像を定期送信のたびに送り直すことはありません。再生の再開や通信の失敗で再送することがあります。

画像を含まない通信量の目安は次のとおりです。毎日 2 時間、30 日間再生すると、定期送信は約 7,200 回です。本文が 105 バイトなら月約 0.76 MB です。曲の切り替え、停止、認証、通信のヘッダー、暗号化、Pano や音楽配信アプリの通信は別です。

### Android アプリだけで履歴を記録する

「再生履歴も送る」は初期設定ではオフです。アプリの更新だけでは送信元は切り替わりません。既にサイトにある履歴はそのまま集計します。

1. 再生を止め、Pano に未送信の記録があれば同期を済ませます。Pano からこのサイトへの送信を止めます。両方から送ると開始時刻のずれで二重に記録されることがあります。
2. 「再生中の曲を共有」で「再生履歴も送る」をオンにして確認します。
3. 新しい曲を半分まで聴いてから一時停止し、`/music` の「最近聴いた曲」に 1 件だけ増えたことを確認します。

曲の半分と 4 分のうち短い方に達したら 1 回と数えます。長さが不明なら 4 分です。再生開始時刻を使うので、翌日に送信されても開始日の記録になります。早送りで飛ばした時間や一時停止中の時間は含めません。端末の状態を確認するタイミングによっては、記録が届くまでに約 30 秒かかります。

端末で保存した未送信の履歴は、通信が戻れば同じ開始時刻で再送します。再送の間隔は 1 分から最長 15 分、1 回の送信は 25 件までです。共有を止めると再送も止まります。「再生履歴も送る」をオフにすると未送信分を削除するため、送信が終わってから切り替えてください。

### 送信 API

いずれも `Authorization: token <MUSIC_TOKEN>` が必要です。履歴を増やすのは `submit-listens` の `single` と `import` だけです。

- `POST /api/music/1/submit-listens` は履歴を受け取ります。Android アプリは `import` を使います。
- `POST /api/music/1/playback` は JSON で曲名、アーティスト名、曲の長さ、再生位置、再生速度を受け取ります。長さや位置が不明なら該当する値を `null` にします。本文全体の上限は 16 KiB です。
- `playback` の `artworkJpeg` には、長辺 192 ピクセル以下、8 KiB 以下の JPEG を Base64 でエンコードした文字列を指定します。`"keep"` は有効期限内の曲名とアーティスト名が一致する場合だけ端末の画像を引き継ぎます。省略や不正な画像では端末の画像を消し、通常の画像選択に戻ります。
- 画像や `"keep"` を送っても画像が保存されなかった場合、サーバーは再生情報を受け取り、HTTP 200 に `X-Music-Artwork: missing` を付けます。Android アプリは次の定期送信かシーク時に一度だけ画像を送り直します。
- `POST /api/music/1/stop` は本文なしで現在の表示を消します。対象は 1 台です。複数台から送ると、別の端末が再生中の曲を消すことがあります。

```json
{"title":"曲名","artist":"アーティスト名","durationMs":240000,"positionMs":32000,"speed":1}
```

### Pano だけを使う場合と Automate で停止を送る場合

[Pano の再生通知](https://github.com/kawaiiDango/pano-scrobbler/blob/a7b9f5da145da319ea39b3ef0dceaaf77af194c1/composeApp/src/commonMain/kotlin/com/arn/scrobble/media/ScrobbleQueue.kt#L91-L126)は、再生が始まったことを知らせます。停止や一時停止の通知はないため、画面には「直近の再生」と表示します。追加設定なしでは、曲の長さを目安に表示を終了します。

停止後にこの表示を消すには、Android の [Automate](https://llamalab.com/automate/) で次のフローを作ります。Pano の設定はそのまま使います。

1. **Flow beginning** から [Media playing](https://llamalab.com/automate/doc/block/media_playing.html) につなぎ、**Proceed** を **When changed** にします。端末で求められたら通知へのアクセスを許可します。
2. **YES** は同じ **Media playing** に戻します。**NO** は停止か一時停止です。曲の切り替えで一瞬停止する場合に備え、**Delay** で 2 秒待ち、もう一つの **Media playing** で **Immediately** を選んで再確認します。
3. 再確認の **YES** は最初の **Media playing** に戻します。**NO** を [HTTP request](https://llamalab.com/automate/doc/block/http_request.html) につなぎます。下表の設定で送信したら、最初の **Media playing** に戻して待ちます。

| HTTP request の項目 | 設定値 |
| --- | --- |
| Request URL | `https://www.utopi-a.dev/api/music/1/stop` |
| Request method | `POST` |
| Request headers（式） | `{"Authorization": "token ここをMUSIC_TOKENの値に置き換える"}` |
| Request content body | 空欄 |

トークンを入れたフローは共有しないでください。端末が通信できないときやフローが止まっているときは、表示期限が来るまで残ります。停止通知で消えるのは「直近の再生」だけです。ホームには確定した最後の記録が「最近聴いた曲」として残ります。

停止通知は、その時点で表示中の 1 曲に作用します。別の端末から同時に再生する場合や、通知が遅れて届いた場合は、別の曲を消すことがあります。一時停止から再開しても Pano が再通知しない場合は、次の再生通知まで表示は戻りません。

## 受信の決まり

| 種類 | 扱い |
| --- | --- |
| `playing_now` | Android アプリから届いた再生状態の有効期限内は無視し、それ以外は現在の曲を上書きする。履歴や回数には入れない |
| `single` | 1 件を履歴に保存する |
| `import` | 1〜1000 件をまとめて保存する。1 件でも不正なら全件を保存しない |

- `listened_at` は Unix 秒。2002 年 10 月より前と、10 分より先の時刻は拒否する
- 曲名・アーティスト名・アルバム名・アプリ名は各 500 文字、本文は 1 MiB まで
- 同じ時刻の同じ曲は 1 件にまとめるので、再送しても増えない
- 曲とアーティストは、大文字小文字・全角半角・空白の違いをそろえて数える。曲は次の「曲名の整形」をしてから数える。再生アプリが違っても合算し、「(Live)」などの版の表記が違えば別の曲として数える
- 期間は日本時間の 0 時で区切り、7 日・30 日は今日を含む

## 曲名の整形

DB には受信した曲名とアーティスト名を残します。表示・集計・画像検索では、アーティスト名の末尾にある ` - Topic` を 1 回だけ外します。曲名からは次の表記を外します。

- 先頭の `[MV]`・`【MV】`・`[Official Music Video]` などの動画の表示
- 末尾の ` / アーティスト名`。区切りは前後に空白のある `/`・`|`・`-`・ダッシュで、元の名義か ` - Topic` を外した名義と一致するときだけ外す。全角の `／` は前後に空白がなくてもよい
- 末尾のアーティスト名を外せたときに限り、先頭に残った `】` も外す。例として `】曲名／歌手名` は、名義が `歌手名` なら `曲名` になる

「(Live)」「Remix」「cover」「feat.」は残します。外すと曲名が空になる場合も、そのまま残します。

### 既存の履歴への反映

整形の規則を変えたら、新しいコードの配信後に対象 DB の `DATABASE_URL` を設定し、更新件数を確認します。

```sh
pnpm dlx tsx scripts/music/rekey-listens.ts
pnpm dlx tsx scripts/music/rekey-listens.ts --apply
```

`--apply` を付けると、再生記録の `track_key` と `artist_key` を更新し、有効な画像を新しいキーに引き継ぎます。再実行して対象が 0 件なら完了です。同時刻の記録が重なる場合や、変更前の曲のキーを原曲の対応表で使っている場合は、更新せずに中止します。

## 原曲への結び付け

カバーや別表記の録音を原曲に結び付けると、再生回数を原曲ごとに合算できます。対応は、運用者が確かめたものだけを `music_track_work` に登録します。登録用の HTTP API は無く、外部サービスでの自動検索もしません。

登録には、標準入力から JSON の配列（1〜1000 件）を読むスクリプトを使います。接続先は環境変数 `DATABASE_URL` で渡します。次の内容を、リポジトリの外に `links.json` として保存します。

```json
[
  {
    "title": "試しの曲 (cover)",
    "artist": "試しの歌い手",
    "originalTitle": "試しの曲",
    "originalArtist": "試しのアーティスト",
    "isCover": true
  }
]
```

```bash
# 確認だけ。DB には書き込まない
pnpm dlx tsx scripts/music/link-work.ts < /path/to/links.json
# 登録する
pnpm dlx tsx scripts/music/link-work.ts --apply < /path/to/links.json
```

- `title` と `artist` には、送信元が送ってきた曲名とアーティスト名を書く。「受信の決まり」と「曲名の整形」の規則でそろえた値が両方とも一致する録音だけが対象になり、似た名前は対象にならない
- 原曲そのものの登録は要らない。登録しなくても原曲の回数に入る
- 原曲と同じ録音が別の表記で届くときは、`isCover` を `false` にして登録する
- 原曲に指定した曲を、さらに別の原曲へ結び付けることはできない
- 同じ内容は何度実行しても 1 件のまま変わらない。登録済みの内容と違うもの、入力内で矛盾するもの、不正なものが 1 件でもあれば、全件を登録しない

登録を直すときは、`music_track_work` の該当行を `track_key` で確かめて直接消し、登録し直します。`track_key` は、未登録なら確認時の出力に、登録済みの内容と違うときはエラーに出ます。登録しても取り消しても `music_listen` の再生記録は書き換えず、過去の記録も含めて現在の対応で集計します。

登録していない録音は、曲名に `[Cover]` などの表記があっても、それぞれ別の曲として数えます。曲名の表記から分かるのはカバーであることだけで、原曲は推測しません。

`GET /api/music` では、次の 2 つの項目で確認できます。

- `cover`: 曲に付く省略可能な項目。登録済みのカバーなら `{ originalTitle, originalArtist }`、曲名にカバーの表記があるだけなら `null`。どちらでもなければ項目自体が無い
- `topWorks`: 原曲ごとの順位。各項目は、その原曲で最後に聴いた録音の曲情報に、合算した回数 `count` と、聴いた録音の種類数 `recordingCount` を加えたもの

録音ごとの順位 `topTracks` は、`cover` が付くほかは変わりません。

## 曲の画像

再生中は端末が送った画像を優先します。`GET /api/music/artwork/<id>` はサイトが公開中で、指定の画像が現在の曲に属し、再生状態が期限内のときだけ JPEG を返します。画像は `music_now_playing` の現在の 1 行だけに保存し、履歴や順位には使いません。停止時に行を削除します。通信が途切れたときは有効期限を過ぎると画像を取得できなくなりますが、次の更新や停止まで DB に残ることがあります。

端末の画像がないときと、履歴や順位では、次の優先順で画像を選びます。見つからないときや画像の読み込みに失敗したときは、曲ごとに色の違うレコード柄を表示します。

1. `MUSIC_YOUTUBE_COVERS` で指定した YouTube のサムネイル
2. 送信元が付けた `additional_info.release_mbid`（MusicBrainz のリリース ID）に対応する Cover Art Archive の画像
3. 外部検索で見つけて `music_artwork` に保存した画像の URL

検索を有効にすると、受信成功の応答を返した後で、画像のない曲を一度に最大 3 曲まで調べます。表示のたびに外部で検索することはありません。曲名やアーティスト名を検索先に送り、再生時間は候補の照合に使います。再生した日時、端末情報、Pano のトークンは送りません。

Deezer でアルバム画像を探します。検索結果の曲名にだけ `(feat. 客演者名)` が付く場合は、候補が 1 件で、曲名の本体と名義が一致し、別バージョンの表記がなく、長さの差が 1 秒以内なら画像を使います。見つからない場合はニコニコの動画検索と投稿者情報を照合します。キーがあれば YouTube も検索します。

それでも見つからない曲は [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API/Search) で録音を探します。曲の長さが分かるときは、検索用の名義から括弧内のメンバー一覧を外し、長さの差が 3 秒以内の録音に絞ります。画面の表記やランキングの集計は変わりません。

曲名と名義が一致し、ライブ版などを区別して録音を 1 件に絞れた場合に、[Cover Art Archive](https://musicbrainz.org/doc/Cover_Art_Archive/API) でジャケットの有無を確認します。シングル、アルバムの順に最大 2 作品を調べるため、実際に聴いたアルバムと違うジャケットが出ることがあります。

画像が見つかった場合は 30 日、該当なしは 12 時間、通信障害は 10 分間、検索結果を保存します。期限後はその曲を次に受信したときに再検索します。

`MUSIC_YOUTUBE_COVERS` は JSON の配列です。アーティスト名と整形後の曲名が一致する曲に使います。`videoId` は 11 文字の動画 ID だけを受け付け、不正な項目は無視します。

```json
[{ "artist": "試しのアーティスト", "title": "試しの曲", "videoId": "AAAAAAAAAAA" }]
```

UUID でない `release_mbid` は捨て、再生記録は保存します。送られてきた画像の URL は使いません。

## 曲名のリンク先

ホームと `/music` で曲名を押すと、新しいタブで動画か検索結果が開きます。ホームのジャケットと「再生中」などのラベルからは `/music` に移動できます。

- サイト側で選んだ画像が YouTube かニコニコ動画のサムネイルなら、その動画を開きます。再生中に端末のジャケットを表示していても、リンク先は変わりません。
- 動画を特定できない場合は、表示中の曲名とアーティスト名で YouTube Music を検索します。カバー曲なら歌った人の名前を使います。楽曲別の順位では、期間内で最後に聴いた音源が対象です。

動画を特定できた曲にだけ、公開 API は `video` を返します。`provider` は `youtube` または `niconico`、`id` は動画 ID です。リンクを作るための追加の検索は行いません。

## 公開する範囲

`GET /api/music` は曲名、アーティスト名、聴いた日付（日本時間）、回数、再生中の表示期限までの残り時間、曲の画像の URL、[リンク先の動画サービスと動画 ID](#曲名のリンク先)、登録した原曲の曲名とアーティスト名、原曲ごとの録音の種類数を返します。Android アプリから届いた再生状態の有効期限内は、`nowPlaying.playback` に再生位置、長さ、速度も含めます。登録した原曲の情報は、その録音の記録とともに公開されるので、公開してよい内容だけを登録します。Cover Art Archive の URL はリリース ID を含むので、どのアルバムかが分かります。再生アプリ、アルバム名、正確な時刻は受け取った場合だけ DB に保存し、公開しません。ただし、画面や API を見続けている人には、再生中の曲が変わったおおよその時刻が分かります。

ホームは `GET /api/music?view=home` で再生中の曲と直近 1 件、音楽ページは `?view=now` で再生中の曲と直近 20 件を取得します。表示中のタブでは、曲の表示中は 5 秒ごと、停止中は 15 秒ごとに確認します。再生位置の表示は手元で進めます。

音楽ページの順位は `?view=ranking&period=7d` などで個別に取得します。直近の記録に変化があれば順位も更新します。同じ曲を繰り返して直近 20 件の表示が変わらない場合もあるので、5 分ごとにも取得します。どの応答も CDN に保存しません。

## 制約

- Android アプリでは、曲の終わり近くで手動で先頭へ戻すとリピートとして扱う場合がある。曲の長さが分からないとリピートを見分けられないことがある
- 省電力機能などで再生状態を 90 秒を超えて確認できないと、その間の再生時間は加算しない

- Pano 単独では停止や一時停止は送られてこない。「直近の再生」は曲の長さが過ぎるまで残る（長さが不明なら 10 分。最短 30 秒、最長 2 時間）
- 回数は「アプリが聴いたと判定した回数」で、実際に聴いた時間ではない
- 同じ再生を 2 つのアプリが違う時刻で送ると、2 回と数える
- Pano Scrobbler の履歴表示・お気に入り・削除・統計に使う API には対応しない。`recording_msid` は常に `null` を返す
- 記録を直す画面は無い。消すときは `music_listen` の行を直接消す
