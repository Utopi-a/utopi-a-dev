// @vitest-environment node
import type { LookupAddress, LookupAllOptions } from "node:dns";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { RequestOptions } from "node:https";
import type { AddressInfo, LookupFunction } from "node:net";
import { createGzip, gzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getLinkMetadata } from "./index";

type Route = (request: IncomingMessage, response: ServerResponse) => void;

const network = vi.hoisted(() => ({
  port: 0,
  dns: new Map<string, string[]>(),
  lookups: [] as string[],
  connections: [] as { hostname: string; address: string }[],
}));

vi.mock("next/cache", () => ({ unstable_cache: <T>(load: T) => load }));

vi.mock("node:dns", () => {
  const lookup = (
    hostname: string,
    _options: LookupAllOptions,
    callback: (error: Error | null, addresses: LookupAddress[]) => void,
  ) => {
    network.lookups.push(hostname);
    const addresses = network.dns.get(hostname) ?? ["93.184.215.14"];
    callback(
      null,
      addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    );
  };
  return { lookup, default: { lookup } };
});

// TLS だけを外し、検査を通った接続を手元のサーバーへ向ける。応答の読み取りと中断は本物の HTTP で確かめる
vi.mock("node:https", async () => {
  const { request: requestHttp } = await vi.importActual<typeof http>("node:http");
  const request = (
    url: URL,
    options: RequestOptions,
    onResponse: (response: IncomingMessage) => void,
  ) => {
    const lookup: LookupFunction = (hostname, lookupOptions, callback) => {
      options.lookup?.(hostname, { ...lookupOptions, all: true }, (error, addresses) => {
        if (error || !Array.isArray(addresses)) return callback(error, []);
        network.connections.push({ hostname, address: addresses[0].address });
        if (lookupOptions.all) callback(null, [{ address: "127.0.0.1", family: 4 }]);
        else callback(null, "127.0.0.1", 4);
      });
    };
    const path = `${url.pathname}${url.search}`;
    return requestHttp(
      { ...options, lookup, hostname: url.hostname, port: network.port, path },
      onResponse,
    );
  };
  return { request, default: { request } };
});

let route: Route;
let requests: IncomingMessage[] = [];
const server = http.createServer((request, response) => {
  requests.push(request);
  route(request, response);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  network.port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  requests = [];
  network.dns.clear();
  network.lookups = [];
  network.connections = [];
  route = sendHtml("<title>届いた</title>");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function sendHtml(html: string | Buffer, headers: Record<string, string> = {}): Route {
  return (_, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers });
    response.end(html);
  };
}

function redirectTo(location: string): Route {
  return (_, response) => response.writeHead(302, { location }).end();
}

// 結果はプロセス内に残るので、テストごとに別の URL を使う
let pageNumber = 0;
function newPageUrl() {
  pageNumber++;
  return `https://shop.card-fixture.com/items/${pageNumber}`;
}

describe("getLinkMetadata", () => {
  it("OGP から題名、説明、画像、サイト名を返す", async () => {
    route = sendHtml(`<!doctype html><html><head>
      <title>予備の題名</title>
      <meta name="description" content="予備の説明">
      <meta property="og:title" content="木の椅子 &amp; 机">
      <meta property="og:description" content="  組み立て&#10;不要  ">
      <meta property="og:image" content="/images/chair.jpg?w=1200&amp;q=80">
      <meta property="og:site_name" content="家具店">
      </head><body><p>本文</p></body></html>`);
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({
      title: "木の椅子 & 机",
      description: "組み立て 不要",
      image: "https://shop.card-fixture.com/images/chair.jpg?w=1200&q=80",
      siteName: "家具店",
    });
  });

  it("OGP が無ければ Twitter カード、title の順に使う", async () => {
    route = sendHtml(`<title>題名タグ</title>
      <meta name="twitter:title" content="カードの題名">
      <meta name="twitter:image" content="//cdn.card-fixture.com/a.png">`);
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({
      title: "カードの題名",
      image: "https://cdn.card-fixture.com/a.png",
    });

    route = sendHtml("<head><title>題名<b>タグ</title></head><body><svg><title>図</title></svg>");
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "題名<b>タグ" });
  });

  it("同じ meta が大量にあっても最初の値を使う", async () => {
    route = sendHtml('<meta property="og:title" content="椅子">'.repeat(20_000));
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "椅子" });
  });

  it("閉じないタグが続くページで処理を占有しない", async () => {
    route = sendHtml(`<title>椅子</title>${"<b>".repeat(300_000)}`);
    const startedAt = performance.now();
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "椅子" });
    expect(performance.now() - startedAt).toBeLessThan(2_000);
  });

  it("制御文字を除き、長い題名を切り詰める", async () => {
    route = sendHtml(`<meta property="og:title" content="\u202e${"椅".repeat(500)}">`);
    const metadata = await getLinkMetadata({ href: newPageUrl() });
    expect(metadata?.title).toBe(`${"椅".repeat(199)}…`);
  });

  it.each([
    "http://cdn.card-fixture.com/a.png",
    "https://10.0.0.1/a.png",
    "https://user:pass@cdn.card-fixture.com/a.png",
    "https://localhost/a.png",
    "https://www19.a8.net/0.gif",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "https://[broken/a.png",
  ])("画像の URL %s を返さず、次の候補を使う", async (image) => {
    route = sendHtml(`<title>椅子</title><meta property="og:image" content="${image}">
      <meta property="og:image" content="ok.png">`);
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({
      title: "椅子",
      image: "https://shop.card-fixture.com/items/ok.png",
    });
  });

  it("EUC-JP のページを読む", async () => {
    const title = Buffer.from([0xb0, 0xd8, 0xbb, 0xd2]);
    route = sendHtml(
      Buffer.concat([
        Buffer.from('<meta charset="euc-jp"><title>'),
        title,
        Buffer.from("</title>"),
      ]),
      { "content-type": "text/html" },
    );
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "椅子" });
  });

  it("Cookie、認証、参照元、URL の # 以降を送らない", async () => {
    const href = newPageUrl();
    await getLinkMetadata({ href: `${href}?color=red#memo` });
    expect(requests[0].url).toBe(`${new URL(href).pathname}?color=red`);
    expect(requests[0].headers).not.toHaveProperty("cookie");
    expect(requests[0].headers).not.toHaveProperty("authorization");
    expect(requests[0].headers).not.toHaveProperty("referer");
  });
});

const disallowedUrls = [
  "http://shop.card-fixture.com/",
  "https://shop.card-fixture.com:8443/",
  "https://user@shop.card-fixture.com/",
  "https://127.0.0.1/",
  "https://127.1/",
  "https://0x7f000001/",
  "https://8.8.8.8/",
  "https://[::1]/",
  "https://[::ffff:127.0.0.1]/",
  "https://localhost/",
  "https://app.localhost/",
  "https://localhost./",
  "https://router/",
  "https://printer.local/",
  "https://metadata.google.internal/",
  "https://shop.example/",
  "https://shop.test/",
  "https://shop.invalid/",
  "https://example.com/",
  "https://www.example.org/",
  "https://example.net/",
  "https://www.utopi-a.dev/blog/a",
  "https://utopi-a.dev/",
  "https://px.a8.net/svt/ejp?a8mat=1",
  "https://amzn.to/abc",
  "https://yahoo.jp/unknown",
  "https://amzn.asia/d/9AbCdEf",
  "https://a.co/d/9AbCdEf",
  "https://track.affiliate-b.com/visit.php?a=test",
  "https://h.felmat.net/fmcl?ak=x.1.y",
  "https://t.felmat.net/fmcl?ak=x.1.y",
  "https://jp.mercari.com/item/m12345678901?afid=0012345678",
  "https://bit.ly/test",
  "https://go.skimresources.com/test",
  "https://rover.ebay.com/test",
  "https://sjv.io/test",
  "https://pxf.io/test",
  "https://tidd.ly/test",
  "https://j-a-net.jp/test",
  "https://dlaf.jp/test",
  "https://www.amazon.co.jp/dp/B000000000",
  "https://hb.afl.rakuten.co.jp/ichiba/1",
  "https://www.amazon.co.jp/dp/B000000000?tag=someone-22",
  "https://item.rakuten.co.jp/shop/1/?scid=af_pc_etc",
  "https://ad.doubleclick.net/ddm/clk/1",
  "https://shop.card-fixture.com/?access_token=a",
  "https://shop.card-fixture.com/?X-Amz-Signature=a",
  "https://shop.card-fixture.com/?apiKey=a",
  "https://shop.card-fixture.com/?sig=a",
  "file:///etc/passwd",
  "not a url",
];

describe("接続してはいけない相手", () => {
  it.each(disallowedUrls)("%s には名前解決も接続もしない", async (href) => {
    expect(await getLinkMetadata({ href })).toBeNull();
    expect(network.lookups).toEqual([]);
  });

  it.each(
    disallowedUrls.filter((href) => URL.canParse(href)),
  )("%s への転送を追わない", async (location) => {
    route = (request, response) =>
      requests.length === 1
        ? redirectTo(location)(request, response)
        : sendHtml("<title>転送先</title>")(request, response);
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::7f00:1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "64:ff9b::a00:1",
    "2001:db8::1",
    "2002:7f00:1::",
    "fc00::1",
    "fd00:ec2::254",
    "fe80::1",
    "ff02::1",
  ])("名前が %s に解決されたら接続しない", async (address) => {
    network.dns.set("shop.card-fixture.com", [address]);
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("公開アドレスに内部のアドレスが混ざっていたら接続しない", async () => {
    network.dns.set("shop.card-fixture.com", ["93.184.215.14", "10.0.0.1"]);
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("1 回だけ名前解決し、検査したアドレスへ接続する", async () => {
    network.dns.set("shop.card-fixture.com", ["2606:4700::6810:84e5"]);
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "届いた" });
    expect(network.lookups).toEqual(["shop.card-fixture.com"]);
    expect(network.connections).toEqual([
      { hostname: "shop.card-fixture.com", address: "2606:4700::6810:84e5" },
    ]);
  });

  it("転送先の名前が内部のアドレスに解決されたら接続しない", async () => {
    network.dns.set("inside.card-fixture.com", ["169.254.169.254"]);
    route = redirectTo("https://inside.card-fixture.com/latest/meta-data");
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
    expect(requests).toHaveLength(1);
  });
});

describe("転送と応答の上限", () => {
  it("3 回までの転送を追い、画像を転送後の URL から解決する", async () => {
    route = (request, response) => {
      const hop = requests.length;
      if (hop <= 3) redirectTo(`https://www.card-fixture.com/moved/${hop}/`)(request, response);
      else
        sendHtml('<title>移転先</title><meta property="og:image" content="a.png">')(
          request,
          response,
        );
    };
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({
      title: "移転先",
      image: "https://www.card-fixture.com/moved/3/a.png",
    });
  });

  it("転送が続くと 4 回の要求でやめる", async () => {
    route = redirectTo("https://www.card-fixture.com/loop");
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
    expect(requests).toHaveLength(4);
  });

  it.each<[string, Route]>([
    [
      "404",
      (_, response) =>
        response.writeHead(404, { "content-type": "text/html" }).end("<title>無い</title>"),
    ],
    ["音声", sendHtml("<title>曲</title>", { "content-type": "audio/mpeg" })],
    ["壊れた gzip", sendHtml("<title>生</title>", { "content-encoding": "gzip" })],
    ["知らない圧縮形式", sendHtml("<title>生</title>", { "content-encoding": "compress" })],
    ["題名も画像も無い", sendHtml('<title> </title><meta property="og:site_name" content="店">')],
    [
      "途中の切断",
      (_, response) => {
        response.writeHead(200, { "content-type": "text/html", "content-length": "1000" });
        response.write("<title>途中</title>", () => response.destroy());
      },
    ],
  ])("%s なら null を返す", async (_, failure) => {
    route = failure;
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
  });

  it("展開後 1MB までを読み、終わらない応答はそこで切る", async () => {
    const gzip = { "content-type": "text/html", "content-encoding": "gzip" };
    const late = `${" ".repeat(900_000)}<meta property="og:title" content="奥">`;
    route = sendHtml(gzipSync(`<title>大きい</title>${late}`), gzip);
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "奥" });

    route = (_, response) => {
      response.writeHead(200, gzip);
      const endless = createGzip();
      endless.pipe(response);
      endless.write("<title>終わらない</title>");
      const write = () => {
        while (!response.destroyed && endless.write(" ".repeat(100_000)));
      };
      endless.on("drain", write);
      write();
    };
    expect(await getLinkMetadata({ href: newPageUrl() })).toEqual({ title: "終わらない" });
  });

  it("本文が少しずつ届き続けても期限で打ち切る", async () => {
    const timeout = AbortSignal.timeout;
    const deadlines: number[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      deadlines.push(ms);
      return timeout.call(AbortSignal, 100);
    });
    let hasClosed = false;
    route = (_, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      const drip = setInterval(() => response.write("<title>遅い</title>"), 10);
      response.on("close", () => {
        clearInterval(drip);
        hasClosed = true;
      });
    };
    expect(await getLinkMetadata({ href: newPageUrl() })).toBeNull();
    expect(deadlines).toEqual([5_000]);
    await vi.waitFor(() => expect(hasClosed).toBe(true));
  });
});

describe("要求の数", () => {
  it("同じページの要求をまとめ、結果を覚える", async () => {
    const href = newPageUrl();
    const results = await Promise.all([
      getLinkMetadata({ href }),
      getLinkMetadata({ href: `${href}#section` }),
    ]);
    results.push(await getLinkMetadata({ href }));
    expect(results).toEqual(Array(3).fill({ title: "届いた" }));
    expect(requests).toHaveLength(1);
  });

  it("失敗も 5 分だけ覚え、その後は取り直す", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const href = newPageUrl();
    route = (_, response) => response.writeHead(503).end();
    expect(await getLinkMetadata({ href })).toBeNull();
    route = sendHtml("<title>復旧</title>");
    vi.advanceTimersByTime(4 * 60 * 1000);
    expect(await getLinkMetadata({ href })).toBeNull();
    expect(requests).toHaveLength(1);
    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(await getLinkMetadata({ href })).toEqual({ title: "復旧" });
  });

  it("覚えるページは 200 件までで、古いものから忘れる", async () => {
    const first = newPageUrl();
    await getLinkMetadata({ href: first });
    const others = Array.from({ length: 200 }, newPageUrl);
    await Promise.all(others.map((href) => getLinkMetadata({ href })));
    await getLinkMetadata({ href: others[199] });
    expect(requests).toHaveLength(201);
    await getLinkMetadata({ href: first });
    expect(requests).toHaveLength(202);
  });

  it("同時に開くページを 6 件までにし、残りも続けて読む", async () => {
    let open = 0;
    let maxOpen = 0;
    route = (request, response) => {
      open++;
      maxOpen = Math.max(maxOpen, open);
      setTimeout(() => {
        open--;
        sendHtml("<title>届いた</title>")(request, response);
      }, 20);
    };
    const results = await Promise.all(
      Array.from({ length: 20 }, () => getLinkMetadata({ href: newPageUrl() })),
    );
    expect(results).toEqual(Array(20).fill({ title: "届いた" }));
    expect(maxOpen).toBe(6);
  });
});

it("oEmbed の一時エラーを取得済みカードにせず、5 分後に再試行する", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const href = "https://speakerdeck.com/user/temporary-outage";
  const src = "https://speakerdeck.com/player/31f86a9069ae0132dede22511952b5a3";
  const api = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ html: `<iframe src="${src}"></iframe>` }));
  expect(await getLinkMetadata({ href })).toBeNull();
  expect(await getLinkMetadata({ href })).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 301000);
  expect(await getLinkMetadata({ href })).toMatchObject({ embed: { src } });
  expect(api).toHaveBeenCalledTimes(2);
  expect(requests).toEqual([]);
});
