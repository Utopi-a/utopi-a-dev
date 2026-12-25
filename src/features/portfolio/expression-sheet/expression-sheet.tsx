import Image, { type StaticImageData } from "next/image";
import { utopiaExpressions } from "@/features/utopia-live2d/utopia-expressions";
import grin from "./grin.webp";
import neutral from "./neutral.webp";
import pout from "./pout.webp";
import shy from "./shy.webp";
import smile from "./smile.webp";
import surprised from "./surprised.webp";
import "./expression-sheet.css";

/** /lab/utopia の Live2D を表情ごとに撮った静止画。モデルを作り直したら撮り直す */
const images: Record<(typeof utopiaExpressions)[number]["id"], StaticImageData> = {
  neutral,
  smile,
  grin,
  surprised,
  shy,
  pout,
};

export function ExpressionSheet() {
  return (
    <ul className="expressions">
      {utopiaExpressions.map(({ id, label }) => (
        <li key={id}>
          <Image src={images[id]} alt="" sizes="(min-width: 48rem) 17vw, 34vw" />
          <span>{label}</span>
        </li>
      ))}
    </ul>
  );
}
