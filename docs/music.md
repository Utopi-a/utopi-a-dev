# 音楽の再生記録

Android の [Pano Scrobbler](https://github.com/kawaiiDango/pano-scrobbler) などから再生中の曲と再生履歴を受け取り、ホームの 1 行と `/music` に表示します。受信 API は ListenBrainz の送信 API のうち、必要な 2 本だけに対応しています。

## 環境変数

| 変数 | 用途 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL |
| `MUSIC_TOKEN` | 送信元を確かめる秘密の値。空ならすべての受信を 503 で拒否する。`openssl rand -hex 32` などで作る（空白は使えない） |
| `MUSIC_PUBLIC` | `true` のときだけ公開する。それ以外では `/music` と `GET /api/music` が 404 になり、ホームにも出ない |
| `MUSIC_YOUTUBE_COVERS` | 任意。曲ごとに使う YouTube のサムネイル。書き方は「曲の画像」を参照 |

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

アカウントの追加で「ListenBrainz（カスタム）」にあたる項目を選び、次を入れます。

- API の URL: `https://<サイトのドメイン>/api/music/`（末尾の `/` まで。アプリが `1/submit-listens` を続けて付ける）
- トークン: `MUSIC_TOKEN` の値

Pano Scrobbler で通知へのアクセスを許可し、記録対象に Poweramp と YouTube Music Morphe だけを選びます。実機での送信は未確認です。

[Pano の送信処理](https://github.com/kawaiiDango/pano-scrobbler/blob/a7b9f5da145da319ea39b3ef0dceaaf77af194c1/composeApp/src/commonMain/kotlin/com/arn/scrobble/api/listenbrainz/ListenBrainz.kt#L80-L119)によると、Google Play 版は再生元のアプリ名を送信しません。曲とアーティストの順位は集計できますが、その記録からアプリ別の内訳は復元できません。

## 受信の決まり

| 種類 | 扱い |
| --- | --- |
| `playing_now` | 1 行だけの再生中を上書きする。履歴や回数には入れない |
| `single` | 1 件を履歴に保存する |
| `import` | 1〜1000 件をまとめて保存する。1 件でも不正なら全件を保存しない |

- `listened_at` は Unix 秒。2002 年 10 月より前と、10 分より先の時刻は拒否する
- 曲名・アーティスト名・アルバム名・アプリ名は各 500 文字、本文は 1 MiB まで
- 同じ時刻の同じ曲は 1 件にまとめるので、再送しても増えない
- 曲とアーティストは、大文字小文字・全角半角・空白の違いをそろえて数える。曲は次の「曲名の整形」をしてから数える。再生アプリが違っても合算し、「(Live)」などの版の表記が違えば別の曲として数える
- 期間は日本時間の 0 時で区切り、7 日・30 日は今日を含む

## 曲名の整形

DB には送られてきた曲名をそのまま残し、表示と集計では次の 2 つだけを外します。アーティスト名は変えません。

- 先頭の `[MV]`・`【MV】`・`[Official Music Video]` などの動画の表示
- 末尾の ` / アーティスト名`。区切りは前後に空白のある `/`・`|`・`-`・ダッシュで、アーティスト名が完全に一致するときだけ外す

「(Live)」「Remix」「cover」「feat.」は残します。外すと曲名が空になる場合も、そのまま残します。整形の規則を変えたときは、保存済みの `track_key` も計算し直す必要があります。

## 曲の画像

次の順に探し、どちらも無ければ画像の URL を返しません。受信時も表示時も、サーバーから外部へは問い合わせません。

1. `MUSIC_YOUTUBE_COVERS` で指定した YouTube のサムネイル
2. 送信元が付けた `additional_info.release_mbid`（MusicBrainz のリリース ID）に対応する Cover Art Archive の画像

`MUSIC_YOUTUBE_COVERS` は JSON の配列です。アーティスト名と整形後の曲名が一致する曲に使います。`videoId` は 11 文字の動画 ID だけを受け付け、不正な項目は無視します。

```json
[{ "artist": "試しのアーティスト", "title": "試しの曲", "videoId": "AAAAAAAAAAA" }]
```

UUID でない `release_mbid` は捨て、再生記録は保存します。送られてきた画像の URL は使いません。

## 公開する範囲

`GET /api/music` は曲名、アーティスト名、聴いた日付（日本時間）、回数、再生中の表示期限までの残り時間、曲の画像の URL だけを返します。Cover Art Archive の URL はリリース ID を含むので、どのアルバムかが分かります。再生アプリ、アルバム名、曲の長さ、正確な時刻は受け取った場合だけ DB に保存し、公開しません。ただし、画面や API を見続けている人には、再生中の曲が変わったおおよその時刻が分かります。

`GET /api/music?view=now` は再生中と最近の記録だけを返し、集計をしません。画面は表示中のタブからこれを 5 秒ごと、順位を 60 秒ごとに取得します。再生中の期限が延びて見えないよう CDN には残さないので、見ている人の数だけ DB への問い合わせが増えます。

## 制約

- 停止や一時停止は送られてこない。再生中は、曲の長さが過ぎるまで残る（長さが不明なら 10 分。最短 30 秒、最長 2 時間）
- 回数は「アプリが聴いたと判定した回数」で、実際に聴いた時間ではない
- 同じ再生を 2 つのアプリが違う時刻で送ると、2 回と数える
- Pano Scrobbler の履歴表示・お気に入り・削除・統計に使う API には対応しない。`recording_msid` は常に `null` を返す
- 記録を直す画面は無い。消すときは `music_listen` の行を直接消す
