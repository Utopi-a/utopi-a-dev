import { loadGunShopCatalogByPrefecture } from "@/features/ammo-ledger/catalog/load-gun-shop-catalog/load-gun-shop-catalog";
import { loadRangeCatalogByPrefecture } from "@/features/ammo-ledger/catalog/load-range-catalog/load-range-catalog";
import { mergeCatalogPrefectureGroups } from "@/features/ammo-ledger/catalog/merge-catalog-prefecture-groups/merge-catalog-prefecture-groups";
import type { CatalogPrefectureGroup } from "@/features/ammo-ledger/catalog/schema/catalog-entry";

let cachedByPrefecture: readonly CatalogPrefectureGroup[] | undefined;

/** 購入先に選べる全国の銃砲店と射撃場。元データは配信物に含まれ、実行中に変わらない。 */
export function loadCounterpartyCatalogByPrefecture(): readonly CatalogPrefectureGroup[] {
  cachedByPrefecture ??= mergeCatalogPrefectureGroups({
    gunShopGroups: loadGunShopCatalogByPrefecture(),
    rangeGroups: loadRangeCatalogByPrefecture(),
  });
  return cachedByPrefecture;
}
