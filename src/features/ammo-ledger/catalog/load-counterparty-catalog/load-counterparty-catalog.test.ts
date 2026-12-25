import { describe, expect, it } from "vitest";
import { groupCatalogByPrefecture } from "@/features/ammo-ledger/catalog/group-catalog-by-prefecture/group-catalog-by-prefecture";
import {
  loadGunShopCatalog,
  loadGunShopCatalogByPrefecture,
} from "@/features/ammo-ledger/catalog/load-gun-shop-catalog/load-gun-shop-catalog";
import {
  loadRangeCatalog,
  loadRangeCatalogByPrefecture,
} from "@/features/ammo-ledger/catalog/load-range-catalog/load-range-catalog";
import { mergeCatalogPrefectureGroups } from "@/features/ammo-ledger/catalog/merge-catalog-prefecture-groups/merge-catalog-prefecture-groups";
import { loadCounterpartyCatalogByPrefecture } from "./load-counterparty-catalog";

describe("都道府県ごとの全国一覧", () => {
  it("2回目以降は並べ替え済みの一覧を使い回す", () => {
    expect(loadCounterpartyCatalogByPrefecture()).toBe(loadCounterpartyCatalogByPrefecture());
    expect(loadGunShopCatalogByPrefecture()).toBe(loadGunShopCatalogByPrefecture());
    expect(loadRangeCatalogByPrefecture()).toBe(loadRangeCatalogByPrefecture());
  });

  it("使い回す一覧は、毎回組み立てた一覧と同じ並び・内容で、全件を含む", () => {
    const rebuilt = mergeCatalogPrefectureGroups({
      gunShopGroups: groupCatalogByPrefecture({ entries: loadGunShopCatalog() }),
      rangeGroups: groupCatalogByPrefecture({ entries: loadRangeCatalog() }),
    });
    const cached = loadCounterpartyCatalogByPrefecture();

    expect(cached).toEqual(rebuilt);
    expect(cached.flatMap((group) => group.entries)).toHaveLength(
      loadGunShopCatalog().length + loadRangeCatalog().length,
    );
  });
});
