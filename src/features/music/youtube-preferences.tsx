"use client";

import { SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useState } from "react";

export function YoutubePreferences({ available }: { available: boolean }) {
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setEnabled(document.cookie.split("; ").includes("music-youtube=1"));
  }, []);

  // キーを外した後も、以前に同意した人は保存済みの設定を取り消せる。
  if (!available && !enabled) return null;

  function toggle() {
    // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API がないブラウザでも表示の選択を保存する。
    document.cookie = `music-youtube=1; Path=/; Max-Age=${enabled ? 0 : 15552000}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    if (document.cookie.split("; ").includes("music-youtube=1") === enabled) {
      setFailed(true);
      return;
    }
    // ホームと音楽ページで共有している取得済みのデータも破棄する。
    location.reload();
  }

  return (
    <details className="music-preferences" id="youtube">
      <summary>
        <SlidersHorizontalIcon aria-hidden="true" />
        YouTube サムネイルの設定{enabled ? "（オン）" : "（オフ）"}
      </summary>
      <p>
        このサイトでは YouTube API Services
        を使い、サイト運営者が聴いた曲の曲名とアーティスト名から動画を探します。検索結果の画像 URL
        は 27 日後に失効し、定期処理で削除または更新します。
      </p>
      <p>
        手動で指定した動画はこの設定にかかわらず表示されます。オンにすると、検索で見つかった動画についても、ホームと音楽ページに動画へのリンクとサムネイルが表示され、画像の読み込み時に
        IP アドレスなどの通信情報が Google に届きます。閲覧者の Google
        アカウントや再生履歴にはアクセスしません。表示の選択はこのブラウザの Cookie に 180
        日間保存し、ここでオフにすると削除します。
      </p>
      <p>
        利用には<a href="https://www.youtube.com/t/terms">YouTube 利用規約</a>が適用されます。
        <a href="https://policies.google.com/privacy">Google プライバシーポリシー</a>
        もご確認ください。お問い合わせは<a href="https://twitter.com/ITF_biol21">運営者</a>まで。
      </p>
      <button type="button" onClick={toggle}>
        {enabled ? "サムネイルをオフにする" : "上記の規約とプライバシー方針に同意して表示する"}
      </button>
      {failed && <p role="alert">このブラウザで Cookie の設定を変更できませんでした。</p>}
    </details>
  );
}
