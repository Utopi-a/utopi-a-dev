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
    [
      "https://book.dmm.com/product/123456/b123abcde00001/",
      "DMMブックス",
      "商品ID: b123abcde00001",
    ],
    [
      "https://www.dlsite.com/home/work/=/product_id/RJ01234567.html",
      "DLsite",
      "作品番号: RJ01234567",
    ],
    [
      "https://bookwalker.jp/de01234567-89ab-cdef-0123-456789abcdef/",
      "BOOK☆WALKER",
      "商品ID: de01234567-89ab-cdef-0123-456789abcdef",
    ],
    [
      "https://www.kinokuniya.co.jp/f/dsg-01-9784000000000",
      "紀伊國屋書店",
      "商品番号: 9784000000000",
    ],
    ["https://honto.jp/netstore/pd-book_01234567.html", "honto", "商品番号: 01234567"],
    ["https://honto.jp/ebook/pd_01234567.html", "honto", "商品番号: 01234567"],
    ["https://tower.jp/item/1234567/Example-Album", "タワーレコード", "商品番号: 1234567"],
    [
      "https://www.hmv.co.jp/artist_Example_000000000123456/item_Example-Album_1234567",
      "HMV&BOOKS",
      "商品番号: 1234567",
    ],
    [
      "https://www.soundhouse.co.jp/products/detail/item/12345/",
      "サウンドハウス",
      "商品番号: 12345",
    ],
    [
      "https://www.muji.com/jp/ja/store/cmdty/detail/4550000000000",
      "無印良品",
      "商品番号: 4550000000000",
    ],
    [
      "https://www.muji.com/jp/ja/store/cmdty/detail/%E6%A4%85%E5%AD%90/4550000000000",
      "無印良品",
      "商品番号: 4550000000000",
    ],
    ["https://www.uniqlo.com/jp/ja/products/E123456-000/00", "ユニクロ", "商品番号: E123456-000"],
    ["https://www.gu-global.com/jp/ja/products/E123456-000/00", "GU", "商品番号: E123456-000"],
    ["https://www.nitori-net.jp/ec/product/1234567s/", "ニトリネット", "商品番号: 1234567s"],
    ["https://www.ikea.com/jp/ja/p/example-desk-white-s01234567/", "IKEA", "商品番号: s01234567"],
    ["https://lohaco.yahoo.co.jp/store/h-lohaco/item/ab12345/", "LOHACO", "商品コード: ab12345"],
    ["https://akizukidenshi.com/catalog/g/g112345/", "秋月電子通商", "商品番号: 112345"],
    ["https://www.switch-science.com/products/12345", "スイッチサイエンス", "商品番号: 12345"],
    [
      "https://auctions.yahoo.co.jp/jp/auction/a1234567890",
      "Yahoo!オークション",
      "商品ID: a1234567890",
    ],
    ["https://paypayfleamarket.yahoo.co.jp/item/z123456789", "Yahoo!フリマ", "商品ID: z123456789"],
    [
      "https://item.fril.jp/0123456789abcdef0123456789abcdef",
      "楽天ラクマ",
      "商品ID: 0123456789abcdef0123456789abcdef",
    ],
    ["https://minne.com/items/12345678", "minne", "作品番号: 12345678"],
    ["https://www.creema.jp/item/12345678/detail", "Creema", "作品番号: 12345678"],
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

describe("アプリ・ゲーム・海外の販売サイト", () => {
  it.each([
    ["https://store.steampowered.com/app/123450/Example_Game/", "Steam", "アプリID: 123450"],
    ["https://store.steampowered.com/app/123450", "Steam", "アプリID: 123450"],
    ["https://apps.apple.com/jp/app/%E4%BE%8B/id123456789", "App Store", "アプリID: 123456789"],
    ["https://apps.apple.com/app/id123456789", "App Store", "アプリID: 123456789"],
    ["https://books.apple.com/jp/book/example/id123456789", "Apple Books", "ブックID: 123456789"],
    [
      "https://store-jp.nintendo.com/item/software/D70010000012345",
      "My Nintendo Store",
      "商品番号: D70010000012345",
    ],
    [
      "https://store.playstation.com/ja-jp/concept/10001234",
      "PlayStation Store",
      "商品ID: 10001234",
    ],
    [
      "https://store.playstation.com/ja-jp/product/JP0000-PPSA00000_00-EXAMPLE000000000",
      "PlayStation Store",
      "商品ID: JP0000-PPSA00000_00-EXAMPLE000000000",
    ],
    [
      "https://store.epicgames.com/ja/p/example-12ab34",
      "Epic Games Store",
      "商品ID: example-12ab34",
    ],
    ["https://www.gog.com/en/game/example_game", "GOG.com", "商品ID: example_game"],
    ["https://www.humblebundle.com/store/example-game", "Humble Store", "商品ID: example-game"],
    [
      "https://ja.aliexpress.com/item/1005001234567890.html",
      "AliExpress",
      "商品番号: 1005001234567890",
    ],
    ["https://www.ebay.com/itm/123456789012", "eBay", "商品番号: 123456789012"],
    ["https://www.etsy.com/listing/1234567890/example-mug", "Etsy", "商品番号: 1234567890"],
  ])("%s", (href, name, title) => {
    expect(describeMerchant({ href: `${href}?utm_source=x#details` })).toEqual({
      name,
      title,
      affiliate: false,
      metadataUrl: href,
    });
  });

  it("Google Play は商品を決める id だけを取得先に残す", () => {
    expect(
      describeMerchant({
        href: "https://play.google.com/store/apps/details?hl=ja&id=com.example.app&referrer=secret",
      }),
    ).toEqual({
      name: "Google Play",
      title: "アプリID: com.example.app",
      affiliate: false,
      metadataUrl: "https://play.google.com/store/apps/details?id=com.example.app",
    });
  });
});

describe("販売サイトの URL に付く広告パラメータ", () => {
  it.each([
    [rakutenItem, "scid=af_pc_etc&sc2id=af_117_0_1"],
    ["https://www.ebay.com/itm/123456789012", "mkevt=1&mkcid=1&campid=5330000000"],
    ["https://ja.aliexpress.com/item/1005001234567890.html", "aff_short_key=_abc"],
    ["https://ja.aliexpress.com/item/1005001234567890.html", "aff_fsk=_abc"],
    ["https://ja.aliexpress.com/item/1005001234567890.html", "aff_trace_key=abc"],
    ["https://books.apple.com/jp/book/example/id123456789", "at=1000abc&ct=blog"],
    ["https://www.humblebundle.com/store/example-game", "partner=example"],
    ["https://store.epicgames.com/ja/p/example-12ab34", "epic_creator_id=abc"],
  ])("%s?%s を広告と判定し、取得先には残さない", (item, query) => {
    expect(describeMerchant({ href: `${item}?${query}` })).toMatchObject({
      affiliate: true,
      metadataUrl: item,
    });
  });

  it("商品ページでなくても広告と判定する", () => {
    expect(
      describeMerchant({ href: "https://event.rakuten.co.jp/campaign/?scid=af_pc_etc" }),
    ).toStrictEqual({ name: "楽天", affiliate: true });
  });

  it.each([
    "https://event.rakuten.co.jp/campaign/?scid=mail_123",
    "https://rakuten.co.jp.example.com/?scid=af_pc_etc",
    "https://www.ebay.com/deals?campid=",
  ])("%s は対象にしない", (href) => {
    expect(describeMerchant({ href })).toBeNull();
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
    ["DMM", "https://al.dmm.com/?af_id=example-001&ch=toolbar&lurl="],
    ["FANZA", "https://al.fanza.co.jp/?af_id=example-001&ch=toolbar&lurl="],
    [
      "AliExpress",
      "https://s.click.aliexpress.com/deep_link.htm?aff_short_key=_abc&dl_target_url=",
    ],
    ["eBay", "https://rover.ebay.com/rover/1/711-53200-19255-0/1?campid=5330000000&mpre="],
    ["Awin", "https://www.awin1.com/cread.php?awinmid=1&awinaffid=2&clickref=x&ued="],
    ["ShareASale", "https://www.shareasale.com/r.cfm?b=1&u=2&m=3&urllink="],
    ["CJ", "https://www.anrdoezrs.net/click-123456-987654?url="],
    ["impact.com", "https://example.pxf.io/c/1/2/3?u="],
    ["Skimlinks", "https://go.redirectingat.com/?id=123X456&url="],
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
    ["https://dlaf.jp/home/dlaf/=/link/work/aid/example/id/RJ01234567.html", "DLsite"],
    ["https://www.dlsite.com/home/dlaf/=/link/work/aid/example/id/RJ01234567.html", "DLsite"],
    ["https://ad2.trafficgate.net/t/r/1/2/3_4", "TGアフィリエイト"],
    ["https://click.j-a-net.jp/123/456/", "JANet"],
    ["https://s.click.aliexpress.com/e/_DdAbCdE", "AliExpress"],
    ["https://tidd.ly/3AbCdEf", "Awin"],
    ["https://www.awin1.com/awclick.php?mid=1&id=2", "Awin"],
    ["https://www.jdoqocy.com/links/123/type/dlg/sid/x/https://www.example.com/item", "CJ"],
    ["https://example.sjv.io/AbCdEf", "impact.com"],
    ["https://prf.hn/click/camref:abc/destination:https://www.example.com/", "Partnerize"],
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
    "https://al.dmm.com/?lurl=https://book.dmm.com/product/1/b1/",
    "https://www.awin1.com.example.com/cread.php?awinmid=1&awinaffid=2",
    "https://evilpxf.io/c/1/2/3",
    "https://play.google.com/store/apps/details",
    "https://play.google.com/store/apps/details?id=com.example/../x",
    "https://apps.apple.com/jp/developer/example/id123456789",
    "https://store.steampowered.com/app/123450/Example/extra/",
    "https://www.uniqlo.com/jp/ja/men/airism",
    "https://www.nitori-net.jp/ec/keyword/desk/",
    "https://af.moshimo.com/af/c/click?url=https://item.rakuten.co.jp/shop/item/",
  ])("%s は null", (href) => {
    expect(describeMerchant({ href })).toBeNull();
  });
});
