import { describe, expect, it } from "vitest";
import { findDeveloperEmbed } from "./developer-embed";

const SKETCHFAB = "7w7pAfrCfjovwykkEeRFLGw5SXS";
const LOTTIE = "4db68bbd-31f6-4cd8-84eb-189de081159a/IGmMCqhzpt";
const SPLINE = "miniroomartcopy-51fb8d8402219e5b621015be7fae806d";

describe("findDeveloperEmbed", () => {
  it.each([
    [
      "JSFiddle",
      "https://jsfiddle.net/chrisvfritz/50wL7mdz/",
      "https://jsfiddle.net/chrisvfritz/50wL7mdz/embedded/result,js,html,css/",
    ],
    [
      "JSFiddle",
      "https://jsfiddle.net/NmudS/3467/",
      "https://jsfiddle.net/NmudS/3467/embedded/result,js,html,css/",
    ],
    [
      "JSFiddle",
      "https://jsfiddle.net/zalun/NmudS/embedded/result/",
      "https://jsfiddle.net/zalun/NmudS/embedded/result,js,html,css/",
    ],
    [".NET Fiddle", "https://dotnetfiddle.net/rEsllH", "https://dotnetfiddle.net/Widget/rEsllH"],
    [
      ".NET Fiddle",
      "https://dotnetfiddle.net/Widget/CsCons",
      "https://dotnetfiddle.net/Widget/CsCons",
    ],
    [
      "StackBlitz",
      "https://stackblitz.com/github/antfu/vitesse?title=Hello",
      "https://stackblitz.com/github/antfu/vitesse?embed=1",
    ],
    [
      "StackBlitz",
      "https://stackblitz.com/github/vitejs/vite/tree/main/packages/create-vite/template-vue",
      "https://stackblitz.com/github/vitejs/vite/tree/main/packages/create-vite/template-vue?embed=1",
    ],
    [
      "Svelte Playground",
      "https://svelte.dev/playground/hello-world?version=5.19.0",
      "https://svelte.dev/playground/hello-world/embed?version=5.19.0",
    ],
    [
      "Svelte Playground",
      "https://svelte.dev/playground/hello-world?version=5%26x%3D1",
      "https://svelte.dev/playground/hello-world/embed",
    ],
    [
      "p5.js Web Editor",
      "https://editor.p5js.org/p5/sketches/3o7u6mgA-",
      "https://editor.p5js.org/p5/full/3o7u6mgA-",
    ],
    [
      "OpenProcessing",
      "https://www.openprocessing.org/sketch/919",
      "https://openprocessing.org/sketch/919/embed/",
    ],
    [
      "Observable",
      "https://observablehq.com/@d3/bar-chart/2?collection=@d3/charts",
      "https://observablehq.com/embed/@d3/bar-chart/2",
    ],
    [
      "Observable",
      "https://observablehq.com/d/c03db5cde95f513e",
      "https://observablehq.com/embed/c03db5cde95f513e",
    ],
    [
      "Observable",
      "https://observablehq.com/embed/@d3/sortable-bar-chart?cell=viewof+order&cell=chart",
      "https://observablehq.com/embed/@d3/sortable-bar-chart?cell=viewof+order&cell=chart",
    ],
    ["marimo", "https://marimo.app/l/83qamt", "https://marimo.app/l/83qamt?mode=read&embed=true"],
    [
      "Hugging Face Spaces",
      "https://nimaboscarino-hotdog-gradio.hf.space/?__theme=dark",
      "https://nimaboscarino-hotdog-gradio.hf.space",
    ],
    ["asciinema", "https://asciinema.org/a/14?t=5", "https://asciinema.org/a/14/iframe"],
    [
      "Sketchfab",
      `https://sketchfab.com/3d-models/bob-${SKETCHFAB}?utm_source=x`,
      `https://sketchfab.com/models/${SKETCHFAB}/embed`,
    ],
    [
      "Sketchfab",
      `https://sketchfab.com/models/${SKETCHFAB}/embed?autostart=1`,
      `https://sketchfab.com/models/${SKETCHFAB}/embed`,
    ],
    ["Spline", `https://my.spline.design/${SPLINE}`, `https://my.spline.design/${SPLINE}/`],
    [
      "LottieFiles",
      `https://lottie.host/${LOTTIE}.lottie`,
      `https://lottie.host/embed/${LOTTIE}.lottie`,
    ],
    [
      "LottieFiles",
      `https://lottie.host/embed/${LOTTIE}.json`,
      `https://lottie.host/embed/${LOTTIE}.json`,
    ],
    [
      "Excalidraw",
      "https://link.excalidraw.com/readonly/MbbnWPSWXgadXdtmzgeO?darkMode=true",
      "https://link.excalidraw.com/readonly/MbbnWPSWXgadXdtmzgeO",
    ],
    [
      "itch.io",
      "https://itch.io/embed-upload/20813454?color=333333",
      "https://itch.io/embed-upload/20813454",
    ],
    ["itch.io", "https://itch.io/embed/3?dark=true", "https://itch.io/embed/3"],
  ])("%s の %s を公式の埋め込みにする", (provider, input, src) => {
    expect(findDeveloperEmbed(new URL(input))).toMatchObject({ provider, src });
  });

  it("表示に使う題名と大きさを返す", () => {
    expect(findDeveloperEmbed(new URL("https://itch.io/embed/3"))).toEqual({
      provider: "itch.io",
      title: "itch.io の作品紹介",
      src: "https://itch.io/embed/3",
      size: 167,
    });
  });

  it("不正なセル名は埋め込み先に渡さない", () => {
    const url = new URL("https://observablehq.com/@d3/bar-chart?cell=chart");
    url.searchParams.append("cell", "x&api_key=secret");
    expect(findDeveloperEmbed(url)?.src).toBe(
      "https://observablehq.com/embed/@d3/bar-chart?cell=chart",
    );
  });

  it.each([
    ["JSFiddle の案内ページ", "https://jsfiddle.net/about/"],
    ["JSFiddle の利用者ページ", "https://jsfiddle.net/user/zalun1/"],
    [".NET Fiddle の案内ページ", "https://dotnetfiddle.net/Search"],
    ["StackBlitz の編集画面", "https://stackblitz.com/edit/angular"],
    ["保存していない Svelte のコード", "https://svelte.dev/playground/hello-world#H4sIAAA"],
    ["空の Svelte Playground", "https://svelte.dev/playground/untitled"],
    ["p5.js の作品一覧", "https://editor.p5js.org/p5/sketches"],
    ["OpenProcessing の利用者ページ", "https://openprocessing.org/user/765"],
    ["Observable の利用者ページ", "https://observablehq.com/@d3"],
    ["Hugging Face の共有ページ", "https://huggingface.co/spaces/NimaBoscarino/hotdog-gradio"],
    ["Hugging Face の内部パス", "https://nimaboscarino-hotdog-gradio.hf.space/file=/etc/passwd"],
    ["Sketchfab の利用者ページ", "https://sketchfab.com/zafio"],
    ["鍵を含む無料版 Excalidraw", "https://excalidraw.com/#json=abc,key"],
    ["ID のない itch.io のページ", "https://leafo.itch.io/x-moon"],
    ["埋め込みを拒む Replit", "https://replit.com/@replit/Python"],
    ["対象外のサイト", "https://example.com/"],
  ])("%s は OG カードに任せる", (_name, input) => {
    expect(findDeveloperEmbed(new URL(input))).toBeNull();
  });

  it.each([
    "https://sketchfab.com.evil.example/models/7w7pAfrCfjovwykkEeRFLGw5SXS",
    "https://evil-sketchfab.com/models/7w7pAfrCfjovwykkEeRFLGw5SXS",
    "https://evil.example/sketchfab.com/models/7w7pAfrCfjovwykkEeRFLGw5SXS",
    "https://a.b.hf.space/",
    "https://demo.hf.space.evil.example/",
    "https://jsfiddleXnet/chrisvfritz/50wL7mdz/",
    "https://asciinema.org/a/14%22onload=",
    "https://itch.io/embed/3/extra",
  ])("信頼できない URL %s を拒む", (input) => {
    expect(findDeveloperEmbed(new URL(input))).toBeNull();
  });
});
