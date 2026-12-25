import { bench, describe } from "vitest";
import { groupCatalogByPrefecture } from "@/features/ammo-ledger/catalog/group-catalog-by-prefecture/group-catalog-by-prefecture";
import { loadGunShopCatalog } from "@/features/ammo-ledger/catalog/load-gun-shop-catalog/load-gun-shop-catalog";
import { loadRangeCatalog } from "@/features/ammo-ledger/catalog/load-range-catalog/load-range-catalog";
import { mergeCatalogPrefectureGroups } from "@/features/ammo-ledger/catalog/merge-catalog-prefecture-groups/merge-catalog-prefecture-groups";
import { loadCounterpartyCatalogByPrefecture } from "./load-counterparty-catalog";

// 実行: pnpm vitest bench --run src/features/ammo-ledger/catalog/load-counterparty-catalog
describe("購入先の全国一覧を都道府県ごとに並べる", () => {
  bench("要求のたびに組み立てる", () => {
    mergeCatalogPrefectureGroups({
      gunShopGroups: groupCatalogByPrefecture({ entries: loadGunShopCatalog() }),
      rangeGroups: groupCatalogByPrefecture({ entries: loadRangeCatalog() }),
    });
  });

  bench("組み立てた一覧を使い回す", () => {
    loadCounterpartyCatalogByPrefecture();
  });
});
