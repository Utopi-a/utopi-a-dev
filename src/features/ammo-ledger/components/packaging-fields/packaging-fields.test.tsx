import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { PackagingFields } from "./packaging-fields";

function Harness({ initial = {} }: { initial?: { outer?: string; box?: string; loose?: string } }) {
  const [outer, setOuter] = useState(initial.outer ?? "0");
  const [box, setBox] = useState(initial.box ?? "0");
  const [loose, setLoose] = useState(initial.loose ?? "0");
  return (
    <PackagingFields
      outerBoxCount={outer}
      boxCount={box}
      looseRounds={loose}
      onOuterBoxCountChange={setOuter}
      onBoxCountChange={setBox}
      onLooseRoundsChange={setLoose}
      looseLabel="バラ（±）"
    />
  );
}

/** bulk の行と同じく、3つの数量を1つの状態で持つフォーム */
function SingleStateHarness() {
  const [row, setRow] = useState({ outer: "1", box: "2", loose: "3" });
  return (
    <PackagingFields
      outerBoxCount={row.outer}
      boxCount={row.box}
      looseRounds={row.loose}
      onOuterBoxCountChange={(outer) => setRow({ ...row, outer })}
      onBoxCountChange={(box) => setRow({ ...row, box })}
      onLooseRoundsChange={(loose) => setRow({ ...row, loose })}
      onReset={() => setRow({ outer: "0", box: "0", loose: "0" })}
    />
  );
}

const field = (label: string) => screen.getByLabelText(label);
const button = (name: string) => screen.getByRole("button", { name });

describe("PackagingFields の増減ボタン", () => {
  it("小箱とバラを、キーボードを使わずに足し引きできる", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(button("小箱 +1"));
    await user.click(button("小箱 +2"));
    await user.click(button("小箱 +4"));
    await user.click(button("小箱 -1"));
    expect(field("小箱")).toHaveValue(6);

    await user.click(button("バラ +5"));
    await user.click(button("バラ +1"));
    await user.click(button("バラ -5"));
    await user.click(button("バラ -5"));
    await user.click(button("バラ -1"));
    expect(field("バラ（±）")).toHaveValue(-5);
  });

  it("小箱は 0 より減らせない", () => {
    render(<Harness />);

    expect(button("小箱 -1")).toBeDisabled();
    expect(button("バラ -1")).toBeEnabled();
  });

  it("手で入力した数や空欄からも増減できる", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.clear(field("小箱"));
    await user.click(button("小箱 +2"));
    expect(field("小箱")).toHaveValue(2);
    await user.clear(field("小箱"));
    await user.type(field("小箱"), "12");
    await user.click(button("小箱 -1"));
    expect(field("小箱")).toHaveValue(11);
  });

  it("数量があるときだけリセットを出し、押すと3つとも 0 に戻す", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ outer: "1", box: "2", loose: "-3" }} />);

    await user.click(button("リセット"));

    for (const label of ["大箱", "小箱", "バラ（±）"]) expect(field(label)).toHaveValue(0);
    expect(screen.queryByRole("button", { name: "リセット" })).toBeNull();
  });

  it("数量を1つの状態で持つフォームでも、リセットで3つとも 0 に戻す", async () => {
    const user = userEvent.setup();
    render(<SingleStateHarness />);

    await user.click(button("リセット"));

    for (const label of ["大箱", "小箱", "バラ"]) expect(field(label)).toHaveValue(0);
  });
});
