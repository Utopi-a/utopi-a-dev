import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { unauthenticatedMutationResult } from "@/features/ammo-ledger/auth/unauthenticated-mutation-result/unauthenticated-mutation-result";
import { ensureCounterpartyFromCatalog } from "@/features/ammo-ledger/catalog/ensure-counterparty-from-catalog/ensure-counterparty-from-catalog";
import type { MasterPickerData } from "@/features/ammo-ledger/catalog/schema/catalog-entry";
import { MasterPicker } from "./master-picker";

const useMasterPickerData = vi.fn();

vi.mock("@/features/ammo-ledger/catalog/use-master-picker-data/use-master-picker-data", () => ({
  useMasterPickerData: (args: unknown) => useMasterPickerData(args),
  useInvalidateMasterPickerData: () => vi.fn(),
}));

vi.mock(
  "@/features/ammo-ledger/catalog/ensure-counterparty-from-catalog/ensure-counterparty-from-catalog",
  () => ({ ensureCounterpartyFromCatalog: vi.fn() }),
);

vi.mock(
  "@/features/ammo-ledger/catalog/ensure-range-from-catalog/ensure-range-from-catalog",
  () => ({ ensureRangeFromCatalog: vi.fn() }),
);

vi.mock(
  "@/features/ammo-ledger/catalog/toggle-catalog-favorite/toggle-catalog-favorite-action",
  () => ({ toggleCatalogFavoriteAction: vi.fn() }),
);

const pickerData: MasterPickerData = {
  favorites: [],
  recent: [],
  registered: [
    {
      id: "range-original",
      name: "元の射撃場",
      address: "東京都",
      catalogId: null,
    },
  ],
  catalogByPrefecture: [],
  favoriteCatalogIds: [],
  registeredCatalogIds: [],
};

describe("MasterPicker", () => {
  it("pickerData未指定でも非空valueならデータを読み込み選択ラベルを表示する", () => {
    useMasterPickerData.mockReturnValue({
      pickerData,
      isLoading: false,
    });

    render(
      <MasterPicker
        id="range"
        label="場所"
        value="range-original"
        onChange={vi.fn()}
        catalogKind="range"
        sheetTitle="射撃場を選ぶ"
      />,
    );

    expect(useMasterPickerData).toHaveBeenCalledWith({
      catalogKind: "range",
      includeRangeCatalog: false,
      enabled: true,
    });
    expect(screen.getByText("元の射撃場")).toBeInTheDocument();
  });

  it("閉じた新規空状態ではデータを読み込まない", () => {
    useMasterPickerData.mockReturnValue({
      pickerData: undefined,
      isLoading: false,
    });

    render(
      <MasterPicker
        id="range"
        label="場所"
        value=""
        onChange={vi.fn()}
        catalogKind="range"
        sheetTitle="射撃場を選ぶ"
      />,
    );

    expect(useMasterPickerData).toHaveBeenCalledWith({
      catalogKind: "range",
      includeRangeCatalog: false,
      enabled: false,
    });
  });
});

const counterpartyPickerData: MasterPickerData = {
  favorites: [
    {
      catalogId: "gun-shop-new",
      name: "新しい銃砲店",
      address: "東京都千代田区",
      prefecture: "東京都",
      location: "千代田区",
      phone: null,
      catalogSource: "gun_shop",
    },
  ],
  recent: [],
  registered: [
    {
      id: "counterparty-original",
      name: "元の購入先",
      address: "東京都",
      catalogId: null,
    },
  ],
  catalogByPrefecture: [],
  favoriteCatalogIds: ["gun-shop-new"],
  registeredCatalogIds: [],
  counterpartyIdByCatalogId: {},
};

type EnsureResult = Awaited<ReturnType<typeof ensureCounterpartyFromCatalog>>;

function deferredEnsure() {
  let resolve: (result: EnsureResult) => void = () => {};
  const promise = new Promise<EnsureResult>((onResolve) => {
    resolve = onResolve;
  });
  vi.mocked(ensureCounterpartyFromCatalog).mockReturnValueOnce(promise);
  return { resolve };
}

function CounterpartyForm({ onSubmit }: { onSubmit: (counterpartyId: string) => void }) {
  const [counterpartyId, setCounterpartyId] = useState("counterparty-original");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(counterpartyId);
      }}
    >
      <MasterPicker
        id="counterparty"
        label="購入先"
        value={counterpartyId}
        onChange={setCounterpartyId}
        catalogKind="gun_shop"
        sheetTitle="購入先を選ぶ"
        required
      />
      <button type="submit">保存</button>
    </form>
  );
}

describe("MasterPicker の全国一覧からの登録", () => {
  async function selectNewGunShop() {
    useMasterPickerData.mockReturnValue({ pickerData: counterpartyPickerData, isLoading: false });
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<CounterpartyForm onSubmit={onSubmit} />);

    const trigger = screen.getByRole("button", { name: "購入先" });
    expect(trigger).toHaveAccessibleDescription("元の購入先");
    await user.click(trigger);
    expect(screen.getByRole("button", { name: "閉じる" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新しい銃砲店をお気に入り" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: /^新しい銃砲店\s*千代田区$/ }));
    return { onSubmit, user, trigger };
  }

  it("登録が終わるまでは登録中と示し、旧い相手方のまま保存させない", async () => {
    const ensure = deferredEnsure();
    const { onSubmit, user, trigger } = await selectNewGunShop();

    expect(trigger).toHaveAccessibleDescription("新しい銃砲店を登録中…");
    expect(trigger).toHaveAttribute("aria-busy", "true");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(onSubmit).not.toHaveBeenCalled();

    await act(async () => ensure.resolve({ ok: true, id: "counterparty-new" }));

    expect(trigger).toHaveAccessibleDescription("新しい銃砲店");
    expect(trigger).toHaveAttribute("aria-busy", "false");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(onSubmit).toHaveBeenCalledWith("counterparty-new");
  });

  it("登録に失敗したら元の選択に戻してエラーを示す", async () => {
    const ensure = deferredEnsure();
    const { onSubmit, user, trigger } = await selectNewGunShop();

    await act(async () => ensure.resolve(unauthenticatedMutationResult()));

    expect(screen.getByRole("alert")).toHaveTextContent("ログインの有効期限が切れました");
    expect(trigger).toHaveAccessibleDescription("元の購入先");
    expect(trigger).toHaveAttribute("aria-busy", "false");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(onSubmit).toHaveBeenCalledWith("counterparty-original");
  });
});

function catalogEntry({
  id,
  name,
  prefecture,
  city,
  catalogSource = "gun_shop",
}: {
  id: string;
  name: string;
  prefecture: string;
  city: string;
  catalogSource?: "gun_shop" | "range";
}) {
  return {
    catalogId: id,
    name,
    prefecture,
    location: city,
    address: `${prefecture}${city}`,
    phone: null,
    catalogSource,
  };
}

const tochigiRange = catalogEntry({
  id: "range-tochigi",
  name: "ニッコー架空射撃場",
  prefecture: "栃木県",
  city: "佐野市1-1",
  catalogSource: "range",
});
const searchablePickerData: MasterPickerData = {
  favorites: [tochigiRange],
  recent: [
    { id: "recent-1", name: "架空銃砲店", address: "東京都千代田区", catalogId: "shop-tokyo" },
  ],
  registered: [{ id: "registered-1", name: "個人の相手方", address: "栃木県", catalogId: null }],
  catalogByPrefecture: [
    {
      prefecture: "栃木県",
      entries: [
        tochigiRange,
        ...Array.from({ length: 90 }, (_, index) =>
          catalogEntry({
            id: `shop-tochigi-${index}`,
            name: `栃木銃砲${index}号店`,
            prefecture: "栃木県",
            city: "宇都宮市",
          }),
        ),
      ],
    },
    {
      prefecture: "東京都",
      entries: [
        catalogEntry({
          id: "shop-tokyo",
          name: "架空銃砲店",
          prefecture: "東京都",
          city: "千代田区",
        }),
      ],
    },
  ],
  favoriteCatalogIds: ["range-tochigi"],
  registeredCatalogIds: ["shop-tokyo"],
  counterpartyIdByCatalogId: { "shop-tokyo": "recent-1" },
  includesRangeCatalog: true,
};

describe("MasterPicker の検索", () => {
  async function openPicker() {
    vi.mocked(ensureCounterpartyFromCatalog).mockClear();
    useMasterPickerData.mockReturnValue({ pickerData: searchablePickerData, isLoading: false });
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <MasterPicker
        id="counterparty"
        label="購入先"
        value=""
        onChange={onChange}
        catalogKind="gun_shop"
        includeRangeCatalog
        sheetTitle="購入先を選ぶ"
        manualOption={{ value: "manual", label: "手入力" }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "購入先" }));
    const search = screen.getByRole("searchbox", { name: "名前・都道府県・市区町村で検索" });
    return { user, onChange, search };
  }

  function resultNames() {
    return screen
      .getAllByRole("button")
      .map((button) => button.querySelector("p")?.textContent)
      .filter(Boolean);
  }

  it("開いた直後はキーボードを出さないよう、検索欄にフォーカスしない", async () => {
    const { search } = await openPicker();

    expect(search).not.toHaveFocus();
  });

  it("ひらがなで入力してもカタカナの名前に一致し、住所つきで1件だけ出す", async () => {
    const { user, search } = await openPicker();

    await user.type(search, "にっこー");

    expect(screen.getByRole("status")).toHaveTextContent("1件");
    expect(resultNames()).toEqual(["ニッコー架空射撃場", "手入力"]);
    expect(screen.getByText("栃木県佐野市1-1")).toBeVisible();
  });

  it("名前と市区町村を空白で区切って絞り込める", async () => {
    const { user, search } = await openPicker();

    await user.type(search, "射撃場　佐野");

    expect(resultNames()).toEqual(["ニッコー架空射撃場", "手入力"]);
  });

  it("登録済みの相手方は一覧と重複させず、選ぶとその相手方を使う", async () => {
    const { user, search, onChange } = await openPicker();

    await user.type(search, "東京都");
    expect(resultNames()).toEqual(["架空銃砲店", "手入力"]);
    await user.click(screen.getByRole("button", { name: /架空銃砲店/ }));

    expect(onChange).toHaveBeenCalledWith("recent-1");
    expect(ensureCounterpartyFromCatalog).not.toHaveBeenCalled();
  });

  it("件数が多いときは登録済みを先頭に80件まで出し、残りは押すと出す", async () => {
    const { user, search } = await openPicker();

    await user.type(search, "栃木");

    expect(resultNames()).toHaveLength(81);
    expect(resultNames().slice(0, 2)).toEqual(["個人の相手方", "ニッコー架空射撃場"]);
    await user.click(screen.getByRole("button", { name: "すべて表示（92件）" }));
    expect(resultNames()).toHaveLength(93);
  });

  it("一致がなければ知らせて手入力を選べ、検索語を消すと元の一覧に戻る", async () => {
    const { user, search, onChange } = await openPicker();

    await user.type(search, "存在しない店");
    expect(screen.getByRole("status")).toHaveTextContent(
      "「存在しない店」に一致する項目がありません。",
    );
    expect(resultNames()).toEqual(["手入力"]);

    await user.click(screen.getByRole("button", { name: "検索語を消す" }));
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.getByRole("heading", { name: "最近使った" })).toBeVisible();

    await user.type(search, "存在しない店");
    await user.click(screen.getByRole("button", { name: "手入力" }));
    expect(onChange).toHaveBeenCalledWith("manual");
  });

  it("全国一覧を開いていても検索でき、閉じて開き直すと検索語は残らない", async () => {
    const { user, search } = await openPicker();
    await user.click(screen.getByRole("button", { name: /全国の銃砲店・射撃場から選ぶ/ }));
    expect(document.querySelectorAll("[data-prefecture]")).toHaveLength(2);

    await user.type(search, "佐野");
    expect(resultNames()).toEqual(["ニッコー架空射撃場", "手入力"]);
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    await user.click(screen.getByRole("button", { name: "購入先" }));

    expect(screen.getByRole("searchbox")).toHaveValue("");
  });
});
