import type {
  CatalogEntry,
  MasterPickerData,
  PickerMasterEntry,
} from "@/features/ammo-ledger/catalog/schema/catalog-entry";
import {
  buildSearchMatcher,
  buildSearchText,
} from "@/features/ammo-ledger/search/search-text/search-text";

export type PickerSearchResult =
  | { kind: "master"; master: PickerMasterEntry }
  /** 射撃場として登録済みで、購入先としては未登録のもの */
  | { kind: "registered_range"; master: PickerMasterEntry }
  | { kind: "catalog"; entry: CatalogEntry };

export type PickerSearchIndex = readonly { result: PickerSearchResult; searchText: string }[];

/**
 * 選択肢を、最近使った・登録済み・お気に入り・全国一覧（都道府県順）の順に重複なく並べる。
 * 同じ店・射撃場が複数の一覧にあるときは、登録済みの項目を残して再登録を防ぐ。
 */
export function buildPickerSearchIndex({
  pickerData,
}: {
  pickerData: MasterPickerData;
}): PickerSearchIndex {
  const { recent, registered, registeredRangeMasters = [], favorites } = pickerData;
  const masters: Exclude<PickerSearchResult, { kind: "catalog" }>[] = [
    ...[...recent, ...registered].map((master) => ({ kind: "master" as const, master })),
    ...registeredRangeMasters.map((master) => ({ kind: "registered_range" as const, master })),
  ];
  const catalogEntries = [
    ...favorites,
    ...pickerData.catalogByPrefecture.flatMap((group) => group.entries),
  ];

  const seenKeys = new Set<string>();
  function isFirst(...keys: (string | null)[]) {
    const knownKeys = keys.filter((key) => key !== null);
    const isNew = !knownKeys.some((key) => seenKeys.has(key));
    for (const key of knownKeys) seenKeys.add(key);
    return isNew;
  }

  return [
    ...masters.flatMap((result) => {
      const { master } = result;
      return isFirst(`master:${master.id}`, master.catalogId)
        ? [{ result, searchText: buildSearchText({ fields: [master.name, master.address] }) }]
        : [];
    }),
    ...catalogEntries.flatMap((entry) =>
      isFirst(entry.catalogId)
        ? [
            {
              result: { kind: "catalog" as const, entry },
              searchText: buildSearchText({
                fields: [entry.name, entry.prefecture, entry.address, entry.location],
              }),
            },
          ]
        : [],
    ),
  ];
}

/** 検索語に一致する選択肢。検索語がなければ null。 */
export function searchPickerEntries({
  index,
  query,
}: {
  index: PickerSearchIndex;
  query: string;
}): PickerSearchResult[] | null {
  const matches = buildSearchMatcher({ query });
  return matches
    ? index.filter(({ searchText }) => matches(searchText)).map(({ result }) => result)
    : null;
}
