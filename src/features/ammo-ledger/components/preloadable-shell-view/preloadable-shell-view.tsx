"use client";

import { type ComponentType, useState } from "react";

export type PreloadableShellView = {
  View: ComponentType;
  /** 読み込めたかを返す。読み込めなくても例外にはしない */
  preload: () => Promise<boolean>;
};

/**
 * 先に読み込んでおけるシェルの画面を作る。
 * next/dynamic は読み込み済みでも初回の表示で一度ローダーを出し、React はローダーを出すと約 300ms 差し替えを待つ。
 * 切り替えを待たせないよう、読み込みが済んでいればそのまま描画する。
 *
 * LazyView は呼び出し側で dynamic(() => import(...)) と直接書く。Next.js はその形だけを見つけて、
 * 画面を直接開いたときの HTML に必要なスクリプトの先読みを入れる。
 */
export function createPreloadableShellView({
  LazyView,
  load,
}: {
  LazyView: ComponentType;
  load: () => Promise<ComponentType>;
}): PreloadableShellView {
  let LoadedView: ComponentType | null = null;

  return {
    View: function ShellView() {
      // 表示中に読み込みが終わっても差し替えない。差し替えると入力中のフォームが作り直される。
      const [CurrentView] = useState<ComponentType>(() => LoadedView ?? LazyView);
      return <CurrentView />;
    },
    preload: () =>
      load().then(
        (View) => {
          LoadedView = View;
          return true;
        },
        () => false,
      ),
  };
}
