/**
 * ページの表情ボタン。会話用の表情に加え、手動で選べる表情をモデルの exp3 名に対応させる。
 */
export const utopiaExpressions = [
  { id: "neutral", label: "通常", modelExpression: null },
  { id: "smile", label: "微笑み", modelExpression: "smile" },
  { id: "grin", label: "にっこり", modelExpression: "grin" },
  { id: "surprised", label: "驚き", modelExpression: "surprised" },
  { id: "shy", label: "照れ", modelExpression: "shy" },
  { id: "pout", label: "むすっ", modelExpression: "pout" },
  { id: "wink", label: "ウインク", modelExpression: "wink" },
  { id: "sleepy", label: "眠そう", modelExpression: "sleepy" },
  { id: "worried", label: "困り顔", modelExpression: "worried" },
] as const;
