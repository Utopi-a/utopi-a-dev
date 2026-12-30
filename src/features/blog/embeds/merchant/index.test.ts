import { describe, expect, it } from "vitest";
import { describeMerchant } from "./index";

const rakutenItem = "https://item.rakuten.co.jp/example-shop/abc-123/";
const rakutenCard = {
  name: "楽天市場",
  title: "商品番号: abc-123",
  affiliate: true,
  metadataUrl: rakutenItem,
};

describe("Amazon", () => {
  it.each([
    ["https://www.amazon.co.jp/dp/B0ABCDE123", "ASIN: B0ABCDE123"],
    ["https://amazon.co.jp/gp/product/b0abcde123/ref=x?th=1", "ASIN: B0ABCDE123"],
    ["https://www.amazon.co.jp/gp/aw/d/4123456789", "ASIN: 4123456789"],
    ["https://www.amazon.com/Example-USB-Cable/dp/B0ABCDE123/", "Example USB Cable"],
    ["https://www.amazon.co.jp/-/en/Desk-Lamp/dp/B0ABCDE123", "Desk Lamp"],
    ["https://www.amazon.co.jp/-/en/dp/B0ABCDE123", "ASIN: B0ABCDE123"],
    ["https://www.amazon.co.jp/%E6%9C%A8%E8%A3%BD-%E6%A4%85%E5%AD%90/dp/B0ABCDE123", "木製 椅子"],
    ["https://www.amazon.co.jp/%E6%9C/dp/B0ABCDE123", "ASIN: B0ABCDE123"],
  ])("%s を広告扱いせず、取得先も返さない", (href, title) => {
    expect(describeMerchant({ href })).toEqual({ name: "Amazon", title, affiliate: false });
  });

  it("tag があるときだけ広告と判定する", () => {
    expect(
      describeMerchant({ href: "https://www.amazon.co.jp/dp/B0ABCDE123?th=1&tag=example-22" }),
    ).toEqual({
      name: "Amazon",
      title: "ASIN: B0ABCDE123",
      affiliate: true,
      amazonJp: { asin: "B0ABCDE123", tag: "example-22" },
    });
    expect(describeMerchant({ href: "https://www.amazon.co.jp/s?k=desk&tag=example-22" })).toEqual({
      name: "Amazon",
      affiliate: true,
    });
    expect(describeMerchant({ href: "https://www.amazon.co.jp/dp/B0ABCDE123?tag=" })).toMatchObject(
      { affiliate: false },
    );
  });

  it.each([
    "https://amzn.to/3AbCdEf",
    "https://amzn.asia/d/9AbCdEf",
    "https://a.co/d/9AbCdEf",
  ])("転送先が分からない短縮 URL %s を広告扱いにする", (href) => {
    expect(describeMerchant({ href })).toStrictEqual({ name: "Amazon", affiliate: true });
  });

  it("amazonJp は amazon.co.jp の tag つき商品リンクだけに付ける", () => {
    expect(
      describeMerchant({ href: "https://www.amazon.co.jp/dp/b0abcde123?tag=example-22" }),
    ).toMatchObject({ amazonJp: { asin: "B0ABCDE123", tag: "example-22" } });
    for (const href of [
      "https://www.amazon.co.jp/dp/B0ABCDE123",
      "https://www.amazon.co.jp/dp/B0ABCDE123?tag=",
      "https://www.amazon.co.jp/s?k=desk&tag=example-22",
      "https://www.amazon.com/dp/B0ABCDE123?tag=example-20",
    ]) {
      expect(describeMerchant({ href })).not.toHaveProperty("amazonJp");
    }
  });
});

describe("国内の販売サイト", () => {
  it.each([
    ["https://item.rakuten.co.jp/example-shop/abc-123/", "楽天市場", "商品番号: abc-123"],
    ["https://www.rakuten.co.jp/example-shop/", "楽天市場", "ショップ: example-shop"],
    ["https://books.rakuten.co.jp/rb/12345678/", "楽天ブックス", "商品番号: 12345678"],
    [
      "https://store.shopping.yahoo.co.jp/example-store/item-1.html",
      "Yahoo!ショッピング",
      "商品コード: item-1",
    ],
    [
      "https://store.shopping.yahoo.co.jp/example-store/",
      "Yahoo!ショッピング",
      "ストア: example-store",
    ],
    ["https://jp.mercari.com/item/m12345678901", "メルカリ", "商品ID: m12345678901"],
    [
      "https://www.yodobashi.com/product/100000001000000000/",
      "ヨドバシ.com",
      "商品番号: 100000001000000000",
    ],
    ["https://www.biccamera.com/bc/item/1234567/", "ビックカメラ.com", "商品番号: 1234567"],
    ["https://www.monotaro.com/p/1234/5678/", "モノタロウ", "商品番号: 1234/5678"],
    ["https://zozo.jp/shop/example/goods/12345/", "ZOZOTOWN", "商品番号: 12345"],
    ["https://booth.pm/ja/items/1234567", "BOOTH", "商品番号: 1234567"],
    ["https://example-shop.booth.pm/items/1234567", "BOOTH", "商品番号: 1234567"],
    ["https://www.suruga-ya.jp/product/detail/123456789", "駿河屋", "商品番号: 123456789"],
    ["https://kakaku.com/item/K0001234567/", "価格.com", "商品番号: K0001234567"],
  ])("%s", (href, name, title) => {
    expect(describeMerchant({ href })).toEqual({
      name,
      title,
      affiliate: false,
      metadataUrl: href,
    });
  });

  it("取得先からクエリとハッシュを除き、https に揃える", () => {
    expect(
      describeMerchant({
        href: "http://item.rakuten.co.jp/example-shop/abc-123/?scid=x&tag=example-22#review",
      }),
    ).toEqual({ ...rakutenCard, affiliate: false });
  });

  it("メルカリの afid を広告と判定し、取得先には残さない", () => {
    expect(
      describeMerchant({ href: "https://jp.mercari.com/item/m12345678901?afid=0012345678" }),
    ).toMatchObject({
      affiliate: true,
      metadataUrl: "https://jp.mercari.com/item/m12345678901",
    });
  });
});

describe("アフィリエイトの計測 URL", () => {
  const trackerPrefixes = [
    ["楽天", "https://hb.afl.rakuten.co.jp/ichiba/0a.0b.0c.0d/?m=x&pc="],
    ["楽天", "https://hb.afl.rakuten.co.jp/hgc/0a.0b.0c.0d/a123_x?pc="],
    ["A8.net", "https://px.a8.net/svt/ejp?a8mat=AAA+BBB+CCC+DDD&a8ejpredirect="],
    [
      "もしもアフィリエイト",
      "https://af.moshimo.com/af/c/click?a_id=1&p_id=2&pc_id=3&pl_id=4&url=",
    ],
    ["バリューコマース", "https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=2&vc_url="],
    ["リンクシェア", "https://click.linksynergy.com/deeplink?id=x&mid=1&murl="],
  ] as const;

  it.each(trackerPrefixes)("%s: %s の遷移先を商品として示す", (_name, prefix) => {
    const href = `${prefix}${encodeURIComponent(`${rakutenItem}?scid=secret#x`)}`;
    expect(describeMerchant({ href })).toEqual(rakutenCard);
  });

  it.each([
    ["許可していないサイト", "https://example.com/item/1"],
    ["販売サイトに似たドメイン", "https://item.rakuten.co.jp.example.com/shop/item/"],
    ["内部アドレス", "http://127.0.0.1/shop/item/"],
    ["認証情報つき", "https://user:pass@item.rakuten.co.jp/shop/item/"],
    ["別の計測 URL", `https://hb.afl.rakuten.co.jp/ichiba/a.b/?pc=${rakutenItem}`],
    ["二重エンコード", encodeURIComponent(rakutenItem)],
    ["壊れた URL", "https://["],
    ["空", ""],
  ])("遷移先が%sなら計測元の名前だけを返す", (_reason, destination) => {
    for (const [name, prefix] of trackerPrefixes) {
      expect(describeMerchant({ href: `${prefix}${encodeURIComponent(destination)}` })).toEqual({
        name,
        affiliate: true,
      });
    }
  });

  it("遷移先が Amazon なら取得先も amazonJp も返さない", () => {
    const destination = encodeURIComponent("https://www.amazon.co.jp/dp/B0ABCDE123?tag=example-22");
    expect(
      describeMerchant({ href: `https://af.moshimo.com/af/c/click?a_id=1&url=${destination}` }),
    ).toStrictEqual({ name: "Amazon", title: "ASIN: B0ABCDE123", affiliate: true });
  });

  it.each([
    ["https://a.r10.to/hAbCdE", "楽天"],
    ["https://h.accesstrade.net/sp/cc?rk=0100abc", "アクセストレード"],
    ["https://t.afi-b.com/visit.php?guid=ON&a=x-y", "afb"],
    ["https://h.felmat.net/fmcl?ak=x.1.y", "felmat"],
    ["https://rpx.a8.net/svt/ejp?a8mat=AAA+BBB&rakuten=y", "A8.net"],
  ])("遷移先のない %s を広告と判定する", (href, name) => {
    expect(describeMerchant({ href })).toEqual({ name, affiliate: true });
  });
});

describe("対象外の URL", () => {
  it.each([
    "",
    "not a url",
    "https://",
    "//www.amazon.co.jp/dp/B0ABCDE123",
    "javascript:alert(1)",
    "ftp://item.rakuten.co.jp/shop/item/",
    "https://user:pass@www.amazon.co.jp/dp/B0ABCDE123",
    "https://item.rakuten.co.jp:8443/shop/item/",
    "https://example.com/dp/B0ABCDE123?tag=example-22",
    "https://www.amazon.co.jp.example.com/dp/B0ABCDE123?tag=example-22",
    "https://fakeamazon.co.jp/dp/B0ABCDE123",
    "https://www.amazon.co.jp/",
    "https://www.amazon.co.jp/dp/B0ABCDE1234",
    "https://evil-item.rakuten.co.jp/shop/item/",
    "https://item.rakuten.co.jp/shop/..%2Fadmin/",
    "https://www.yodobashi.com/category/1/",
    "https://booth.pm.example.com/ja/items/1",
    "https://amzn.to/",
    "https://amzn.to.example.com/3AbCdEf",
    "https://px.a8.net/svt/ejp",
    "https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1",
    "https://af.moshimo.com/af/c/click?url=https://item.rakuten.co.jp/shop/item/",
  ])("%s は null", (href) => {
    expect(describeMerchant({ href })).toBeNull();
  });
});
