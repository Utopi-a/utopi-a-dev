import { Fragment } from "react";

/** 大きく組む和文を、渡した文節の切れ目でだけ折り返す。auto-phrase は対応ブラウザが限られ、数字の前でも切れる */
export function Phrases({ phrases }: { phrases: readonly string[] }) {
  return phrases.map((phrase, index) => (
    <Fragment key={phrase}>
      {index > 0 ? <wbr /> : null}
      <span className="whitespace-nowrap">{phrase}</span>
    </Fragment>
  ));
}
