import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 応答の形は公式文書の例に合わせる
// https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/get-started/using-curl
// https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/api-reference/operations/get-items
const TOKEN_URL = "https://api.amazon.co.jp/auth/o2/token";
const ITEMS_URL = "https://creatorsapi.amazon/catalog/v1/getItems";
const ASIN = "B09B2SBHQK";
const OTHER_ASIN = "B09B8V1LZ3";
const TAG = "example-22";
const IMAGE = "https://m.media-amazon.com/images/I/41cNJGm9ZFL.jpg";
const MINUTE = 60_000;

function item({
  asin = ASIN,
  title = "Echo Show 5",
  image = IMAGE,
}: {
  asin?: string;
  title?: string | null;
  image?: string | null;
} = {}) {
  return {
    asin,
    detailPageURL: `https://www.amazon.co.jp/dp/${asin}?tag=${TAG}&linkCode=ogi&th=1&psc=1`,
    images: {
      primary: {
        hiRes: null,
        large: image === null ? null : { height: 500, url: image, width: 500 },
        medium: null,
        small: null,
      },
      variants: null,
    },
    itemInfo: {
      features: null,
      title: title === null ? null : { displayValue: title, label: "Title", locale: "ja_JP" },
    },
    offersV2: null,
  };
}

type Reply = () => Response | Promise<Response>;
const tokenReply: Reply = () =>
  Response.json({
    access_token: "Atc|test-token",
    scope: "creatorsapi::default",
    token_type: "bearer",
    expires_in: 3600,
  });
const itemsReply =
  (...items: unknown[]): Reply =>
  () =>
    Response.json({ itemsResult: { items } });

function stubAmazon({ token = tokenReply, items }: { token?: Reply; items: Reply }) {
  const replies: Record<string, Reply> = { [TOKEN_URL]: token, [ITEMS_URL]: items };
  const fetchMock = vi.fn(async (url: string, _init: RequestInit) => replies[url]());
  vi.stubGlobal("fetch", fetchMock);
  const requests = (url: string) =>
    fetchMock.mock.calls
      .filter(([requested]) => requested === url)
      .map(([, init]) => ({ ...init, body: JSON.parse(String(init.body)) }));
  return { fetchMock, requests };
}

let getAmazonMetadata: typeof import("./amazon").getAmazonMetadata;

async function getMetadata({ asin = ASIN, tag = TAG }: { asin?: string; tag?: string } = {}) {
  const result = getAmazonMetadata({ asin, tag });
  await vi.advanceTimersByTimeAsync(1_100);
  return result;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv("AMAZON_CREATORS_CLIENT_ID", "test-client");
  vi.stubEnv("AMAZON_CREATORS_CLIENT_SECRET", "test-secret");
  vi.stubEnv("AMAZON_CREATORS_PARTNER_TAG", TAG);
  vi.resetModules();
  ({ getAmazonMetadata } = await import("./amazon"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getAmazonMetadata", () => {
  it("公式の形式で日本の商品を照会し、商品名と画像と公式の詳細リンクを返す", async () => {
    const { fetchMock, requests } = stubAmazon({ items: itemsReply(item()) });

    expect(await getMetadata()).toEqual({
      title: "Echo Show 5",
      image: IMAGE,
      detailPageURL: item().detailPageURL,
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([TOKEN_URL, ITEMS_URL]);
    expect(requests(TOKEN_URL)[0]).toMatchObject({
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: {
        grant_type: "client_credentials",
        client_id: "test-client",
        client_secret: "test-secret",
        scope: "creatorsapi::default",
      },
    });
    expect(requests(ITEMS_URL)[0]).toMatchObject({
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: {
        Authorization: "Bearer Atc|test-token",
        "Content-Type": "application/json",
        "x-marketplace": "www.amazon.co.jp",
      },
    });
    expect(requests(ITEMS_URL)[0].body).toEqual({
      itemIds: [ASIN],
      itemIdType: "ASIN",
      marketplace: "www.amazon.co.jp",
      partnerTag: TAG,
      resources: ["images.primary.large", "itemInfo.title"],
    });
  });

  it.each([
    undefined,
    `https://www.amazon.co.jp.example.com/dp/${ASIN}?tag=${TAG}`,
    `https://example@www.amazon.co.jp/dp/${ASIN}?tag=${TAG}`,
    `https://www.amazon.co.jp/dp/${OTHER_ASIN}?tag=${TAG}`,
    `https://www.amazon.co.jp/dp/${ASIN}?tag=other-22`,
    `https://www.amazon.co.jp/dp/${ASIN}?tag=${TAG}&tag=other-22`,
    `https://www.amazon.co.jp/gp/redirect.html?tag=${TAG}`,
    `http://www.amazon.co.jp/dp/${ASIN}?tag=${TAG}`,
  ])("商品の公式リンクを確認できなければ API のカードに差し替えない %s", async (detailPageURL) => {
    stubAmazon({ items: itemsReply({ ...item(), detailPageURL }) });
    expect(await getMetadata()).toBeNull();
  });

  it("GetItems の文書にある itemResults の形も読む", async () => {
    stubAmazon({
      items: () =>
        Response.json({
          errors: [{ code: "ItemNotAccessible", message: "not accessible" }],
          itemResults: { items: [item()] },
        }),
    });
    expect(await getMetadata()).toEqual({
      title: "Echo Show 5",
      image: IMAGE,
      detailPageURL: item().detailPageURL,
    });
  });

  it.each([
    "AMAZON_CREATORS_CLIENT_ID",
    "AMAZON_CREATORS_CLIENT_SECRET",
    "AMAZON_CREATORS_PARTNER_TAG",
  ])("%s が空なら通信しない", async (name) => {
    vi.stubEnv(name, "");
    const { fetchMock } = stubAmazon({ items: itemsReply(item()) });
    expect(await getMetadata()).toBeNull();
    expect(await getMetadata({ tag: "" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { tag: "other-22" },
    { tag: "EXAMPLE-22" },
    { asin: "B09B2SBHQ" },
    { asin: "b09b2sbhqk" },
    { asin: "B09B2SBHQK/" },
  ])("tag か ASIN が合わない %o では通信しない", async (input) => {
    const { fetchMock } = stubAmazon({ items: itemsReply(item()) });
    expect(await getMetadata(input)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("別の商品しか返らなければ使わない", async () => {
    stubAmazon({ items: itemsReply(item({ asin: OTHER_ASIN })) });
    expect(await getMetadata()).toBeNull();
  });

  it.each([
    "http://m.media-amazon.com/images/I/a.jpg",
    "https://m.media-amazon.com.example.com/images/I/a.jpg",
    "https://user@m.media-amazon.com/images/I/a.jpg",
    "https://m.media-amazon.com:8443/images/I/a.jpg",
    "https://m.media-amazon.com/images/I/a.jpg?next=1",
    "https://m.media-amazon.com/other/a.jpg",
    "javascript:alert(1)",
  ])("Amazon の画像でない %s は捨て、商品名は返す", async (image) => {
    stubAmazon({ items: itemsReply(item({ image })) });
    expect(await getMetadata()).toEqual({
      title: "Echo Show 5",
      detailPageURL: item().detailPageURL,
    });
  });

  it("商品名が無ければ画像だけ、どちらも無ければ null を返す", async () => {
    stubAmazon({
      items: itemsReply(item({ title: null }), item({ asin: OTHER_ASIN, title: " ", image: null })),
    });
    expect(await getMetadata()).toEqual({ image: IMAGE, detailPageURL: item().detailPageURL });
    expect(await getMetadata({ asin: OTHER_ASIN })).toBeNull();
  });

  it("同時に求めた商品を 1 回の照会にまとめ、それぞれの結果を返す", async () => {
    const { requests } = stubAmazon({
      items: itemsReply(item({ asin: OTHER_ASIN, title: "Echo Dot" }), item()),
    });
    const results = await Promise.all([
      getMetadata(),
      getMetadata({ asin: OTHER_ASIN }),
      getMetadata(),
    ]);
    expect(results.map((result) => result?.title)).toEqual([
      "Echo Show 5",
      "Echo Dot",
      "Echo Show 5",
    ]);
    expect(requests(ITEMS_URL).map(({ body }) => body.itemIds)).toEqual([[ASIN, OTHER_ASIN]]);
  });

  it("商品は10件ずつに分け、次の照会まで1秒以上空ける", async () => {
    const { requests } = stubAmazon({ items: itemsReply() });
    const pending = Promise.all(
      Array.from({ length: 11 }, (_, index) =>
        getAmazonMetadata({ asin: `B0000000${String(index).padStart(2, "0")}`, tag: TAG }),
      ),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(requests(ITEMS_URL).map(({ body }) => body.itemIds.length)).toEqual([10]);
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    expect(requests(ITEMS_URL).map(({ body }) => body.itemIds.length)).toEqual([10, 1]);
    expect(requests(TOKEN_URL)).toHaveLength(1);
  });

  it("順番待ちが 4 秒以上になる商品は照会せず、5 分後に取り直す", async () => {
    const asins = Array.from(
      { length: 41 },
      (_, index) => `B0000000${String(index).padStart(2, "0")}`,
    );
    const lastAsin = asins[40];
    const { requests } = stubAmazon({ items: itemsReply(item({ asin: lastAsin })) });
    const pending = Promise.all(asins.map((asin) => getAmazonMetadata({ asin, tag: TAG })));
    await vi.advanceTimersByTimeAsync(3_100);
    expect((await pending)[40]).toBeNull();
    expect(requests(ITEMS_URL).map(({ body }) => body.itemIds.length)).toEqual([10, 10, 10, 10]);

    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(await getMetadata({ asin: lastAsin })).toBeNull();
    expect(requests(ITEMS_URL)).toHaveLength(4);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(await getMetadata({ asin: lastAsin })).toMatchObject({ title: "Echo Show 5" });
    expect(
      requests(ITEMS_URL)
        .map(({ body }) => body.itemIds)
        .at(-1),
    ).toEqual([lastAsin]);
  });

  it("商品は 1 時間だけ使い回し、トークンは期限の前に取り直す", async () => {
    const { requests } = stubAmazon({ items: itemsReply(item()) });
    await getMetadata();
    await vi.advanceTimersByTimeAsync(58 * MINUTE);
    await getMetadata();
    expect(requests(ITEMS_URL)).toHaveLength(1);

    await getMetadata({ asin: OTHER_ASIN });
    expect(requests(ITEMS_URL)).toHaveLength(2);
    expect(requests(TOKEN_URL)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await getMetadata();
    expect(requests(ITEMS_URL)).toHaveLength(3);
    expect(requests(TOKEN_URL)).toHaveLength(2);
  });

  it("保持する商品は 200 件までで、古いものから捨てる", async () => {
    const { requests } = stubAmazon({ items: itemsReply(item()) });
    await getMetadata();
    await Promise.all(
      Array.from({ length: 200 }, (_, index) =>
        getMetadata({ asin: `B000000${String(index).padStart(3, "0")}` }),
      ),
    );
    const before = requests(ITEMS_URL).length;
    await getMetadata({ asin: "B000000199" });
    expect(requests(ITEMS_URL)).toHaveLength(before);
    await getMetadata();
    expect(requests(ITEMS_URL)).toHaveLength(before + 1);
  });

  const failures: [string, { token?: Reply; items: Reply }][] = [
    ["認証の拒否", { token: () => new Response(null, { status: 400 }), items: itemsReply(item()) }],
    [
      "期限の無いトークン",
      { token: () => Response.json({ access_token: "a" }), items: itemsReply(item()) },
    ],
    ["回数制限", { items: () => new Response(null, { status: 429 }) }],
    ["JSON でない応答", { items: () => new Response("<html>") }],
    ["形の違う応答", { items: () => Response.json({ itemsResult: { items: "none" } }) }],
    ["通信の失敗", { items: () => Promise.reject(new TypeError("fetch failed")) }],
  ];
  it.each(failures)("%sでは null を返し、5 分間は再び通信しない", async (_, replies) => {
    const { fetchMock } = stubAmazon(replies);
    expect(await getMetadata()).toBeNull();
    const calls = fetchMock.mock.calls.length;
    expect(await getMetadata()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(calls);

    stubAmazon({ items: itemsReply(item()) });
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(await getMetadata()).toEqual({
      title: "Echo Show 5",
      image: IMAGE,
      detailPageURL: item().detailPageURL,
    });
  });

  it("無効になったトークンは次の照会で取り直す", async () => {
    stubAmazon({ items: () => new Response(null, { status: 401 }) });
    expect(await getMetadata()).toBeNull();

    const { requests } = stubAmazon({ items: itemsReply(item({ asin: OTHER_ASIN })) });
    expect(await getMetadata({ asin: OTHER_ASIN })).not.toBeNull();
    expect(requests(TOKEN_URL)).toHaveLength(1);
  });

  it("認証情報が拒否されたら、別の商品でも 5 分間は認証を繰り返さない", async () => {
    const { requests } = stubAmazon({
      token: () => new Response(null, { status: 401 }),
      items: itemsReply(item()),
    });
    expect(await getMetadata()).toBeNull();
    expect(await getMetadata({ asin: OTHER_ASIN })).toBeNull();
    expect(requests(TOKEN_URL)).toHaveLength(1);
  });

  it("応答が無ければ 4 秒で打ち切る", async () => {
    vi.useRealTimers();
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, { signal }: RequestInit) =>
          new Promise((_, reject) =>
            signal?.addEventListener("abort", () => reject(signal.reason)),
          ),
      ),
    );
    const result = getAmazonMetadata({ asin: ASIN, tag: TAG });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    controller.abort();
    expect(await result).toBeNull();
    expect(timeout).toHaveBeenCalledWith(4_000);
    timeout.mockRestore();
  });
});
