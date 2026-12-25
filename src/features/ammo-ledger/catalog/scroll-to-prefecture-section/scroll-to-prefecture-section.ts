const settleFrameCount = 3;

/**
 * 都道府県の見出しを一覧の先頭に出す。画面外の都道府県は高さが見積もりのままで、移動して描画されると
 * 位置がずれるため、アニメーションせずに移動してから数フレーム位置を合わせ直す。
 */
export function scrollToPrefectureSection({
  container,
  prefecture,
}: {
  container: HTMLElement | null;
  prefecture: string;
}) {
  const section = container?.querySelector(`[data-prefecture="${prefecture}"]`);
  if (!container || !section) {
    return;
  }

  function align({ remainingFrames }: { remainingFrames: number }) {
    if (!container || !section?.isConnected) {
      return;
    }
    container.scrollTop +=
      section.getBoundingClientRect().top - container.getBoundingClientRect().top;
    if (remainingFrames > 0) {
      requestAnimationFrame(() => align({ remainingFrames: remainingFrames - 1 }));
    }
  }
  align({ remainingFrames: settleFrameCount });
}
