"use client";

import { ChevronLeftIcon, ChevronRightIcon, ListIcon } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ensureCounterpartyFromCatalog } from "@/features/ammo-ledger/catalog/ensure-counterparty-from-catalog/ensure-counterparty-from-catalog";
import { ensureRangeFromCatalog } from "@/features/ammo-ledger/catalog/ensure-range-from-catalog/ensure-range-from-catalog";
import type {
  CatalogEntry,
  CatalogSource,
  MasterPickerData,
  PickerMasterEntry,
} from "@/features/ammo-ledger/catalog/schema/catalog-entry";
import type { CatalogKind } from "@/features/ammo-ledger/catalog/schema/catalog-kind";
import { scrollToPrefectureSection } from "@/features/ammo-ledger/catalog/scroll-to-prefecture-section/scroll-to-prefecture-section";
import {
  buildPickerSearchIndex,
  type PickerSearchResult,
  searchPickerEntries,
} from "@/features/ammo-ledger/catalog/search-picker-entries/search-picker-entries";
import {
  useInvalidateMasterPickerData,
  useMasterPickerData,
} from "@/features/ammo-ledger/catalog/use-master-picker-data/use-master-picker-data";
import { CatalogFavoriteButton } from "@/features/ammo-ledger/components/catalog-favorite-button/catalog-favorite-button";
import { CatalogScrollPane } from "@/features/ammo-ledger/components/catalog-scroll-pane/catalog-scroll-pane";
import { PickerSearchResults } from "@/features/ammo-ledger/components/master-picker/picker-search-results";
import { PickerEntryRow } from "@/features/ammo-ledger/components/picker-entry-row/picker-entry-row";
import { PrefectureSectionHeading } from "@/features/ammo-ledger/components/prefecture-section-heading/prefecture-section-heading";
import { SearchField } from "@/features/ammo-ledger/components/search-field/search-field";
import { WorkspaceViewLoader } from "@/features/ammo-ledger/components/workspace-view-loader/workspace-view-loader";
import { showAmmoLedgerToast } from "@/features/ammo-ledger/feedback/show-ammo-ledger-toast/show-ammo-ledger-toast";
import type { InputKind } from "@/features/ammo-ledger/schema/input-kind";
import { cn } from "@/lib/cn";

type MasterPickerProps = {
  id: string;
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  onMasterSelect?: (master: PickerMasterEntry) => void;
  catalogKind: CatalogKind;
  pickerData?: MasterPickerData;
  includeRangeCatalog?: boolean;
  recentInputKinds?: InputKind[];
  sheetTitle: string;
  manualOption?: { value: string; label: string };
};

type PickerView = "quick" | "catalog";

const prefectureHeadingHeight = 53;
const pickerRowHeight = 61;

/** 画面外の都道府県は描画を省く。そのあいだの高さを件数から見積もり、スクロール位置のずれを抑える。 */
function estimatePrefectureSectionStyle({ entryCount }: { entryCount: number }): CSSProperties {
  return {
    "--prefecture-section-height": `${prefectureHeadingHeight + entryCount * pickerRowHeight}px`,
  } as CSSProperties;
}

export function MasterPicker({
  id,
  label,
  required,
  value,
  onChange,
  onMasterSelect,
  catalogKind,
  pickerData: pickerDataProp,
  includeRangeCatalog = false,
  recentInputKinds,
  sheetTitle,
  manualOption,
}: MasterPickerProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<PickerView>("quick");
  const [query, setQuery] = useState("");
  const {
    pickerData: loadedPickerData,
    isLoading: isPickerDataLoading,
    error: pickerError,
    retry: retryPicker,
  } = useMasterPickerData({
    catalogKind,
    includeRangeCatalog,
    recentInputKinds,
    enabled: (open || value !== "") && pickerDataProp === undefined,
  });
  const pickerData = pickerDataProp ?? loadedPickerData;
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [registeredCatalogIds, setRegisteredCatalogIds] = useState<string[]>([]);
  const [resolvedMasters, setResolvedMasters] = useState<PickerMasterEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [registeringName, setRegisteringName] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const invalidatePickerData = useInvalidateMasterPickerData();
  const catalogScrollRef = useRef<HTMLDivElement>(null);
  const searchScrollRef = useRef<HTMLDivElement>(null);
  const validityInputRef = useRef<HTMLInputElement>(null);
  const selectionTextId = useId();

  // 登録が終わるまで value は前の選択のままなので、親フォームの送信を止めて旧い相手方で記録させない。
  useEffect(() => {
    validityInputRef.current?.setCustomValidity(
      registeringName
        ? `${registeringName}を登録しています。登録が終わってから保存してください。`
        : "",
    );
  }, [registeringName]);

  useEffect(() => {
    if (!pickerData) {
      return;
    }
    setFavoriteIds(pickerData.favoriteCatalogIds);
    setRegisteredCatalogIds(pickerData.registeredCatalogIds);
  }, [pickerData]);

  const allMasters = useMemo(() => {
    if (!pickerData) {
      return new Map<string, PickerMasterEntry>();
    }

    const byId = new Map<string, PickerMasterEntry>();
    for (const item of [...pickerData.recent, ...pickerData.registered, ...resolvedMasters]) {
      byId.set(item.id, item);
    }
    return byId;
  }, [pickerData, resolvedMasters]);

  const isSearching = query.trim() !== "";
  const searchIndex = useMemo(
    () => (isSearching && pickerData ? buildPickerSearchIndex({ pickerData }) : null),
    [isSearching, pickerData],
  );
  const searchResults = useMemo(
    () => (searchIndex ? searchPickerEntries({ index: searchIndex, query }) : null),
    [searchIndex, query],
  );

  const selectedLabel = useMemo(() => {
    if (manualOption && value === manualOption.value) {
      return manualOption.label;
    }

    const master = allMasters.get(value);
    return master?.name ?? "";
  }, [allMasters, manualOption, value]);

  function closePicker() {
    setOpen(false);
    setView("quick");
    setQuery("");
    setError(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
    }
  }

  function handleQueryChange({ value: nextQuery }: { value: string }) {
    setQuery(nextQuery);
    if (searchScrollRef.current) {
      searchScrollRef.current.scrollTop = 0;
    }
  }

  function handleSelectMaster({ master }: { master: PickerMasterEntry }) {
    onChange(master.id);
    onMasterSelect?.(master);
    closePicker();
  }

  function handleSelectRegisteredRange({ master }: { master: PickerMasterEntry }) {
    if (!master.catalogId) {
      return;
    }

    handleSelectCatalog({
      entry: {
        catalogId: master.catalogId,
        name: master.name,
        address: master.address,
        prefecture: "",
        location: master.address,
        phone: null,
        catalogSource: "range",
      },
    });
  }

  function resolveCatalogSource({ entry }: { entry: CatalogEntry }): CatalogSource {
    return entry.catalogSource ?? (catalogKind === "range" ? "range" : "gun_shop");
  }

  function handleSelectCatalog({ entry }: { entry: CatalogEntry }) {
    if (!pickerData) {
      return;
    }

    const knownCounterpartyId = pickerData.counterpartyIdByCatalogId?.[entry.catalogId];
    if (knownCounterpartyId) {
      const master = allMasters.get(knownCounterpartyId) ?? {
        id: knownCounterpartyId,
        name: entry.name,
        address: entry.address,
        catalogId: entry.catalogId,
      };
      onChange(knownCounterpartyId);
      onMasterSelect?.(master);
      closePicker();
      return;
    }

    closePicker();
    setRegisteringName(entry.name);

    startTransition(async () => {
      const catalogSource = resolveCatalogSource({ entry });
      const result = await (catalogSource === "range" && catalogKind === "range"
        ? ensureRangeFromCatalog({ catalogId: entry.catalogId })
        : ensureCounterpartyFromCatalog({ catalogId: entry.catalogId })
      ).catch(() => ({
        ok: false as const,
        error: `${entry.name}を登録できませんでした。通信状態を確認して、もう一度選んでください。`,
      }));

      if (!result.ok) {
        setRegisteringName(null);
        setError(result.error);
        return;
      }

      invalidatePickerData();

      const createdSubject =
        catalogKind === "range"
          ? "射撃場"
          : catalogSource === "range"
            ? "購入先（射撃場）"
            : "購入先";

      showAmmoLedgerToast({
        action: "created",
        subject: createdSubject,
      });

      const master: PickerMasterEntry = {
        id: result.id,
        name: entry.name,
        address: entry.address,
        catalogId: entry.catalogId,
      };

      setResolvedMasters((current) => {
        const next = current.filter((item) => item.id !== master.id);
        return [...next, master];
      });
      setRegisteredCatalogIds((current) =>
        current.includes(entry.catalogId) ? current : [...current, entry.catalogId],
      );
      onChange(result.id);
      onMasterSelect?.(master);
      setRegisteringName(null);
    });
  }

  function handleManualSelect() {
    if (!manualOption) {
      return;
    }

    onChange(manualOption.value);
    closePicker();
  }

  function scrollToPrefecture({ prefecture }: { prefecture: string }) {
    scrollToPrefectureSection({ container: catalogScrollRef.current, prefecture });
  }

  function renderCatalogEntry({
    entry,
    subtitle = entry.location,
  }: {
    entry: CatalogEntry;
    subtitle?: string;
  }) {
    const isRegistered = registeredCatalogIds.includes(entry.catalogId);
    const entryCatalogKind = resolveCatalogSource({ entry });

    return (
      <PickerEntryRow
        key={entry.catalogId}
        name={entry.name}
        subtitle={subtitle}
        leading={
          <CatalogFavoriteButton
            catalogKind={entryCatalogKind}
            catalogId={entry.catalogId}
            name={entry.name}
            isFavorite={favoriteIds.includes(entry.catalogId)}
            onFavoriteChange={({ isFavorite }) => {
              setFavoriteIds((current) => {
                if (isFavorite) {
                  return current.includes(entry.catalogId)
                    ? current
                    : [...current, entry.catalogId];
                }
                return current.filter((id) => id !== entry.catalogId);
              });
            }}
          />
        }
        trailing={
          isRegistered ? (
            <span className="shrink-0 text-xs text-muted-foreground">登録済</span>
          ) : null
        }
        onSelect={() => handleSelectCatalog({ entry })}
        disabled={isPending}
      />
    );
  }

  function renderMasterEntry({ master }: { master: PickerMasterEntry }) {
    return (
      <PickerEntryRow
        key={master.id}
        name={master.name}
        subtitle={master.address}
        onSelect={() => handleSelectMaster({ master })}
      />
    );
  }

  function renderRegisteredRangeEntry({ master }: { master: PickerMasterEntry }) {
    return (
      <PickerEntryRow
        key={master.id}
        name={master.name}
        subtitle={master.address}
        onSelect={() => handleSelectRegisteredRange({ master })}
        disabled={isPending}
      />
    );
  }

  function renderSearchResult(result: PickerSearchResult): ReactNode {
    switch (result.kind) {
      case "master":
        return renderMasterEntry({ master: result.master });
      case "registered_range":
        return renderRegisteredRangeEntry({ master: result.master });
      case "catalog":
        // 都道府県の見出しがないため、都道府県から始まる住所を出す。
        return renderCatalogEntry({ entry: result.entry, subtitle: result.entry.address });
    }
  }

  const manualEntry = manualOption ? (
    <PickerEntryRow name={manualOption.label} onSelect={handleManualSelect} />
  ) : null;

  const favoriteEntries = pickerData?.favorites ?? [];

  const nationalListLabel = pickerData?.includesRangeCatalog
    ? "全国の銃砲店・射撃場から選ぶ"
    : "全国一覧から選ぶ";

  const nationalListDescription = "都道府県順・お気に入り登録";

  function renderPrefectureCatalogEntries({ entries }: { entries: readonly CatalogEntry[] }) {
    if (!pickerData?.includesRangeCatalog) {
      return entries.map((entry) => renderCatalogEntry({ entry }));
    }

    const gunShops = entries.filter((entry) => resolveCatalogSource({ entry }) === "gun_shop");
    const ranges = entries.filter((entry) => resolveCatalogSource({ entry }) === "range");

    return (
      <>
        {gunShops.length > 0 ? (
          <div className="mb-3">
            <h4 className="py-1 text-xs font-medium text-muted-foreground">銃砲店</h4>
            {gunShops.map((entry) => renderCatalogEntry({ entry }))}
          </div>
        ) : null}
        {ranges.length > 0 ? (
          <div>
            <h4 className="py-1 text-xs font-medium text-muted-foreground">射撃場</h4>
            {ranges.map((entry) => renderCatalogEntry({ entry }))}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <button
        id={id}
        type="button"
        // ボタンの名前はラベルになるため、選択中の名称と登録中の表示は説明として読ませる。
        aria-describedby={selectionTextId}
        aria-busy={registeringName !== null}
        aria-disabled={registeringName !== null}
        onClick={() => {
          // 登録中に別の相手方を選ぶと、後から終わった登録で選択が上書きされるため開かせない。
          if (registeringName === null) {
            setOpen(true);
          }
        }}
        className={cn(
          "flex h-11 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs sm:h-9 sm:text-sm",
          "outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          "aria-disabled:cursor-wait",
        )}
      >
        <span
          id={selectionTextId}
          className={cn(
            "truncate",
            (!selectedLabel || registeringName !== null) && "text-muted-foreground",
          )}
        >
          {registeringName !== null
            ? `${registeringName}を登録中…`
            : selectedLabel || "選択してください"}
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <input
        ref={validityInputRef}
        tabIndex={-1}
        className="sr-only"
        value={value}
        required={required}
        onChange={() => undefined}
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent
          side="bottom"
          className="flex h-[88vh] max-h-[88vh] flex-col gap-0 p-0 sm:max-w-none"
          // 開いた直後に検索欄へフォーカスすると、スマホではキーボードが一覧を隠してしまう。
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (event.currentTarget instanceof HTMLElement) {
              event.currentTarget.focus();
            }
          }}
        >
          <SheetHeader className="shrink-0 border-b border-border/50 px-4 py-4 text-left">
            <div className="flex items-center gap-2">
              {view === "catalog" && !isSearching ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="戻る"
                  onClick={() => setView("quick")}
                >
                  <ChevronLeftIcon className="size-4" />
                </Button>
              ) : null}
              <div className="min-w-0 flex-1">
                <SheetTitle>{view === "quick" || isSearching ? sheetTitle : "全国一覧"}</SheetTitle>
                <SheetDescription className="sr-only">{sheetTitle}</SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div className="shrink-0 border-b border-border/50 px-4 py-2">
            <SearchField
              label="名前・都道府県・市区町村で検索"
              value={query}
              onChange={handleQueryChange}
            />
          </div>

          {searchResults ? (
            <PickerSearchResults
              scrollRef={searchScrollRef}
              query={query}
              results={searchResults}
              renderResult={renderSearchResult}
              manualEntry={manualEntry}
            />
          ) : view === "quick" ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
              {!pickerData && isPickerDataLoading ? (
                <WorkspaceViewLoader error={pickerError} onRetry={retryPicker} />
              ) : !pickerData ? (
                <WorkspaceViewLoader
                  error={pickerError ?? new Error("一覧を取得できませんでした。")}
                  onRetry={retryPicker}
                />
              ) : (
                <>
                  {favoriteEntries.length > 0 ? (
                    <section className="mb-4">
                      <h3 className="sticky top-0 z-10 bg-background py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        お気に入り
                      </h3>
                      {pickerData.includesRangeCatalog
                        ? renderPrefectureCatalogEntries({ entries: favoriteEntries })
                        : favoriteEntries.map((entry) => renderCatalogEntry({ entry }))}
                    </section>
                  ) : null}

                  {pickerData.recent.length > 0 ? (
                    <section className="mb-4">
                      <h3 className="sticky top-0 z-10 bg-background py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        最近使った
                      </h3>
                      {pickerData.recent.map((master) => renderMasterEntry({ master }))}
                    </section>
                  ) : null}

                  {pickerData.registered.length > 0 ? (
                    <section className="mb-4">
                      <h3 className="sticky top-0 z-10 bg-background py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        登録済み
                      </h3>
                      {pickerData.registered.map((master) => renderMasterEntry({ master }))}
                    </section>
                  ) : null}

                  {(pickerData.registeredRangeMasters?.length ?? 0) > 0 ? (
                    <section className="mb-4">
                      <h3 className="sticky top-0 z-10 bg-background py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        登録済みの射撃場
                      </h3>
                      {pickerData.registeredRangeMasters?.map((master) =>
                        renderRegisteredRangeEntry({ master }),
                      )}
                    </section>
                  ) : null}

                  <section className="mb-2 border-t border-border/40">
                    <button
                      type="button"
                      onClick={() => setView("catalog")}
                      className="flex w-full items-center justify-between py-3 text-left transition-colors hover:text-primary"
                    >
                      <span className="flex items-center gap-2">
                        <ListIcon className="size-4 text-primary" />
                        <span>
                          <span className="block text-sm font-semibold">{nationalListLabel}</span>
                          <span className="block text-xs text-muted-foreground">
                            {nationalListDescription}
                          </span>
                        </span>
                      </span>
                      <ChevronRightIcon className="size-4 text-muted-foreground" />
                    </button>
                  </section>

                  {manualEntry ? <section>{manualEntry}</section> : null}
                </>
              )}
            </div>
          ) : pickerData ? (
            <CatalogScrollPane
              scrollRef={catalogScrollRef}
              showPrefectureRail
              prefectures={pickerData.catalogByPrefecture.map((group) => group.prefecture)}
              onJumpPrefecture={scrollToPrefecture}
              className="min-h-0 flex-1"
            >
              <div className="px-4 py-2">
                {pickerData.catalogByPrefecture.map((group) => (
                  <section
                    key={group.prefecture}
                    data-prefecture={group.prefecture}
                    className="catalog-prefecture-section mb-4"
                    style={estimatePrefectureSectionStyle({ entryCount: group.entries.length })}
                  >
                    <PrefectureSectionHeading
                      prefecture={group.prefecture}
                      count={group.entries.length}
                    />
                    {renderPrefectureCatalogEntries({ entries: group.entries })}
                  </section>
                ))}
              </div>
            </CatalogScrollPane>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6">
              <WorkspaceViewLoader />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
