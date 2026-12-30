import type { Embed } from "./embed-card";

type DeveloperRule = Omit<Embed, "src"> & {
  /** `ホスト名 + パス` の全体に一致させる */
  location: RegExp;
  /** 埋め込んでも同じ内容を表示できない URL では null を返す。 */
  buildSrc: (match: { ids: string[]; url: URL }) => string | null;
};

const DEVELOPER_RULES: DeveloperRule[] = [
  {
    provider: "JSFiddle",
    title: "JSFiddle のデモ",
    size: 450,
    // 小文字だけの 1 語は /about のような案内ページと見分けられないので扱わない
    location:
      /^jsfiddle\.net\/((?:(?!user\/|api\/)[\w-]+\/)?(?=[a-z]*[A-Z\d])[A-Za-z\d]{5,10}(?:\/\d+)?)(?:\/embedded(?:\/[\w,]+)?)?\/?$/,
    buildSrc: ({ ids: [fiddle] }) => `https://jsfiddle.net/${fiddle}/embedded/result,js,html,css/`,
  },
  {
    provider: ".NET Fiddle",
    title: ".NET Fiddle のデモ",
    size: 475,
    // /Search のような案内ページは、先頭だけが大文字の 1 語になる
    location: /^dotnetfiddle\.net\/(?:Widget\/)?(?![A-Z][a-z]{5}\/?$)([A-Za-z\d]{6})\/?$/,
    buildSrc: ({ ids: [id] }) => `https://dotnetfiddle.net/Widget/${id}`,
  },
  {
    provider: "StackBlitz",
    title: "StackBlitz のデモ",
    size: 500,
    location: /^stackblitz\.com\/github\/([\w-]+\/[\w.-]+(?:\/tree(?:\/[\w.@-]+)+)?)\/?$/,
    buildSrc: ({ ids: [repository] }) => `https://stackblitz.com/github/${repository}?embed=1`,
  },
  {
    provider: "Svelte Playground",
    title: "Svelte Playground のデモ",
    size: 500,
    location: /^svelte\.dev\/playground\/(?!untitled(?:\/|$))([\w-]+)(?:\/embed)?\/?$/,
    buildSrc: ({ ids: [id], url }) => {
      // 保存していない変更は # 以降にだけ入り、ID だけでは別の内容が表示される
      if (url.hash) return null;
      const version = url.searchParams.get("version") ?? "";
      const query = /^\d+(?:\.\d+){0,2}$/.test(version) ? `?version=${version}` : "";
      return `https://svelte.dev/playground/${id}/embed${query}`;
    },
  },
  {
    provider: "p5.js Web Editor",
    title: "p5.js の作品",
    size: 450,
    location: /^editor\.p5js\.org\/([\w.-]+)\/(?:full|sketches)\/([\w-]{5,36})\/?$/,
    buildSrc: ({ ids: [user, id] }) => `https://editor.p5js.org/${user}/full/${id}`,
  },
  {
    provider: "OpenProcessing",
    title: "OpenProcessing の作品",
    size: 500,
    location: /^(?:www\.)?openprocessing\.org\/sketch\/(\d+)(?:\/embed)?\/?$/,
    buildSrc: ({ ids: [id] }) => `https://openprocessing.org/sketch/${id}/embed/`,
  },
  {
    provider: "Observable",
    title: "Observable のノートブック",
    size: 600,
    location:
      /^observablehq\.com\/(?:embed\/)?(?:d\/)?(@[\w-]+\/[\w-]+(?:\/\d+)?|[\da-f]{16})(?:@\d+)?\/?$/,
    buildSrc: ({ ids: [notebook], url }) => {
      const cells = new URLSearchParams();
      for (const name of ["cell", "cells"]) {
        for (const value of url.searchParams.getAll(name)) {
          if (/^[\p{L}\p{N}_$ ,*]+$/u.test(value)) cells.append(name, value);
        }
      }
      return `https://observablehq.com/embed/${notebook}${cells.size > 0 ? `?${cells}` : ""}`;
    },
  },
  {
    provider: "marimo",
    title: "marimo のノートブック",
    size: 600,
    location: /^marimo\.app\/l\/([a-z\d]+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://marimo.app/l/${id}?mode=read&embed=true`,
  },
  {
    // 共有ページの URL からは、改名や SDK の違いで埋め込み先のサブドメインを確定できない
    provider: "Hugging Face Spaces",
    title: "Hugging Face Spaces のデモ",
    size: 600,
    location: /^([a-z\d][a-z\d-]*)\.hf\.space\/$/,
    buildSrc: ({ ids: [subdomain] }) => `https://${subdomain}.hf.space`,
  },
  {
    provider: "asciinema",
    title: "asciinema のターミナル録画",
    size: 450,
    location: /^asciinema\.org\/a\/([A-Za-z\d]+)(?:\/iframe)?\/?$/,
    buildSrc: ({ ids: [id] }) => `https://asciinema.org/a/${id}/iframe`,
  },
  {
    provider: "Sketchfab",
    title: "Sketchfab の 3D モデル",
    size: "landscape",
    location:
      /^(?:www\.)?sketchfab\.com\/(?:3d-models\/(?:[^/]+-)?|models\/)([A-Za-z\d]{20,40})(?:\/embed)?\/?$/,
    buildSrc: ({ ids: [id] }) => `https://sketchfab.com/models/${id}/embed`,
  },
  {
    provider: "Spline",
    title: "Spline の 3D シーン",
    size: 500,
    location: /^my\.spline\.design\/([\w-]+-[\da-f]{32})\/?$/,
    buildSrc: ({ ids: [scene] }) => `https://my.spline.design/${scene}/`,
  },
  {
    provider: "LottieFiles",
    title: "LottieFiles のアニメーション",
    size: 400,
    location:
      /^lottie\.host\/(?:embed\/)?([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/\w+\.(?:lottie|json))$/,
    buildSrc: ({ ids: [file] }) => `https://lottie.host/embed/${file}`,
  },
  {
    // 無料版の共有 URL は # 以降に復号鍵を含み、公式の埋め込みもないので扱わない
    provider: "Excalidraw",
    title: "Excalidraw の図",
    size: 500,
    location: /^link\.excalidraw\.com\/((?:p\/)?readonly\/[\w-]+)\/?$/,
    buildSrc: ({ ids: [scene] }) => `https://link.excalidraw.com/${scene}`,
  },
  {
    // ゲームのページの URL には ID が含まれないため、埋め込みコードの URL だけを扱う
    provider: "itch.io",
    title: "itch.io のゲーム",
    size: 600,
    location: /^itch\.io\/embed-upload\/(\d+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://itch.io/embed-upload/${id}`,
  },
  {
    provider: "itch.io",
    title: "itch.io の作品紹介",
    size: 167,
    location: /^itch\.io\/embed\/(\d+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://itch.io/embed/${id}`,
  },
];

/** 開発者向けデモとデザイン作品の公開 URL を、公式の埋め込み URL に変換する。対応しない URL は null。 */
export function findDeveloperEmbed(url: URL): Embed | null {
  for (const { location, buildSrc, ...embed } of DEVELOPER_RULES) {
    const match = location.exec(url.hostname + url.pathname);
    if (!match) continue;
    const src = buildSrc({ ids: match.slice(1), url });
    return src ? { ...embed, src } : null;
  }
  return null;
}
