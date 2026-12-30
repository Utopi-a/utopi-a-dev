import { describe, expect, it } from "vitest";
import { findDocumentEmbed } from "./document-embed";

const NOTION_ID = "0123456789abcdef0123456789abcdef";

function findSrc(input: string) {
  return findDocumentEmbed(new URL(input))?.src;
}

describe("findDocumentEmbed", () => {
  it.each([
    [
      "Canva",
      "https://www.canva.com/design/DAFy5mAdngg/qQ4Yt0vtCKYyqGPZ4ryGjQ/view?utm_content=DAFy5mAdngg&utm_source=publishsharelink",
      "https://www.canva.com/design/DAFy5mAdngg/qQ4Yt0vtCKYyqGPZ4ryGjQ/view?embed",
    ],
    [
      "Miro",
      "https://miro.com/app/board/o9J_l9_I58Q=/?share_link_id=123",
      "https://miro.com/app/live-embed/o9J_l9_I58Q=/?embedMode=view_only_without_ui",
    ],
    [
      "Padlet",
      "https://padlet.com/at653/module-making-camp-ice-breaker-jan-2019-u8rekphkrm93",
      "https://padlet.com/embed/u8rekphkrm93",
    ],
    ["Padlet", "https://padlet.com/embed/u8rekphkrm93", "https://padlet.com/embed/u8rekphkrm93"],
    [
      "Notion",
      `https://example.notion.site/Contact-Form-${NOTION_ID}?pvs=4`,
      `https://example.notion.site/ebd/${NOTION_ID}`,
    ],
    [
      "Notion",
      `https://example.notion.site/ebd/${NOTION_ID}?v=${NOTION_ID}`,
      `https://example.notion.site/ebd/${NOTION_ID}?v=${NOTION_ID}`,
    ],
    [
      "Google ドライブ",
      "https://drive.google.com/file/d/0B1MVW1mFO2zmWjJMR2xSYUUwdG8/view?usp=sharing&resourcekey=0-AbC_d-9",
      "https://drive.google.com/file/d/0B1MVW1mFO2zmWjJMR2xSYUUwdG8/preview?resourcekey=0-AbC_d-9",
    ],
    [
      "Google カレンダー",
      "https://calendar.google.com/calendar/embed?src=ja.japanese%23holiday%40group.v.calendar.google.com&ctz=America%2FNew_York&mode=AGENDA&pvttk=secret",
      "https://calendar.google.com/calendar/embed?src=ja.japanese%23holiday%40group.v.calendar.google.com&ctz=America%2FNew_York&mode=AGENDA",
    ],
    [
      "Google カレンダー",
      "https://calendar.google.com/calendar/embed?src=a%40example.com&src=b%40example.com",
      "https://calendar.google.com/calendar/embed?src=a%40example.com&src=b%40example.com&ctz=Asia%2FTokyo",
    ],
    [
      "Google カレンダー",
      "https://calendar.google.com/calendar/u/0?cid=amEuamFwYW5lc2UjaG9saWRheUBncm91cC52LmNhbGVuZGFyLmdvb2dsZS5jb20",
      "https://calendar.google.com/calendar/embed?src=ja.japanese%23holiday%40group.v.calendar.google.com&ctz=Asia%2FTokyo",
    ],
    [
      "Calendly",
      "https://calendly.com/jane-doe/30min?month=2026-12&email=a%40example.com",
      "https://calendly.com/jane-doe/30min",
    ],
    ["Calendly", "https://calendly.com/jane-doe", "https://calendly.com/jane-doe"],
    ["Tally", "https://tally.so/r/mRoDv3", "https://tally.so/embed/mRoDv3"],
    [
      "Typeform",
      "https://form.typeform.com/to/moe6aa?typeform-source=x",
      "https://form.typeform.com/to/moe6aa",
    ],
    [
      "Typeform",
      "https://example.typeform.com/to/moe6aa",
      "https://example.typeform.com/to/moe6aa",
    ],
    [
      "Airtable",
      "https://airtable.com/appjYTduK9mG7GfH2/shr6Tswah4vyYJIOR?backgroundColor=red",
      "https://airtable.com/embed/appjYTduK9mG7GfH2/shr6Tswah4vyYJIOR",
    ],
    [
      "Airtable",
      "https://airtable.com/shrIBFxXbBGxNv8at",
      "https://airtable.com/embed/shrIBFxXbBGxNv8at",
    ],
    [
      "Datawrapper",
      "https://datawrapper.dwcdn.net/OaEnQ/6/",
      "https://datawrapper.dwcdn.net/OaEnQ/",
    ],
    ["Datawrapper", "https://www.datawrapper.de/_/OaEnQ/", "https://datawrapper.dwcdn.net/OaEnQ/"],
    [
      "Flourish",
      "https://public.flourish.studio/visualisation/4632711/",
      "https://flo.uri.sh/visualisation/4632711/embed",
    ],
    ["Flourish", "https://flo.uri.sh/story/872914/embed", "https://flo.uri.sh/story/872914/embed"],
    [
      "Our World in Data",
      "https://ourworldindata.org/grapher/life-expectancy?tab=chart&time=1950..latest&country=JPN~USA&utm_source=x",
      "https://ourworldindata.org/grapher/life-expectancy?tab=chart&time=1950..latest&country=JPN%7EUSA",
    ],
    [
      "Tableau Public",
      "https://public.tableau.com/app/profile/jane.doe/viz/RegionalSampleWorkbook/Storms",
      "https://public.tableau.com/views/RegionalSampleWorkbook/Storms?:showVizHome=no&:embed=true",
    ],
    [
      "Tableau Public",
      "https://public.tableau.com/views/RegionalSampleWorkbook/Storms?:language=ja-JP&:display_count=n",
      "https://public.tableau.com/views/RegionalSampleWorkbook/Storms?:showVizHome=no&:embed=true",
    ],
    [
      "Power BI",
      "https://app.powerbi.com/view?r=eyJrIjoiYWJjIn0%3D",
      "https://app.powerbi.com/view?r=eyJrIjoiYWJjIn0%3D",
    ],
    [
      "Looker Studio",
      "https://lookerstudio.google.com/embed/u/0/reporting/0B_U5RNpwhcE6QXg4SXFBVGUwMjg/page/6zXD",
      "https://datastudio.google.com/embed/reporting/0B_U5RNpwhcE6QXg4SXFBVGUwMjg/page/6zXD",
    ],
    [
      "OpenStreetMap",
      "https://www.openstreetmap.org/export/embed.html?bbox=139.75%2C35.67%2C139.78%2C35.69&layer=hot&marker=35.68%2C139.765",
      "https://www.openstreetmap.org/export/embed.html?bbox=139.75%2C35.67%2C139.78%2C35.69&layer=hot&marker=35.68%2C139.765",
    ],
    [
      "地理院地図",
      "https://maps.gsi.go.jp/#15/35.681236/139.767125/&base=std&ls=std%7Crelief&disp=11&vs=c1g1j0h0k0l0u0t0z0r0s0m0f1",
      "https://maps.gsi.go.jp/#15/35.681236/139.767125/&base=std&ls=std%7Crelief&disp=11&vs=c1g1j0h0k0l0u0t0z0r0s0m0f1",
    ],
    [
      "Strava",
      "https://www.strava.com/routes/3000000?share_sig=abc",
      "https://strava-embeds.com/route/3000000",
    ],
    [
      "Strava",
      "https://www.strava.com/activities/10000000000",
      "https://strava-embeds.com/activity/10000000000",
    ],
    [
      "komoot",
      "https://www.komoot.com/de-de/tour/586819011?ref=wtd",
      "https://www.komoot.com/tour/586819011/embed?layout=classic&profile=1",
    ],
    [
      "Ride with GPS",
      "https://ridewithgps.com/routes/30000000",
      "https://ridewithgps.com/embeds?type=route&id=30000000&metricUnits=true&sampleGraph=true",
    ],
  ])("%s の %s を公式の埋め込み URL に変換する", (provider, input, src) => {
    expect(findDocumentEmbed(new URL(input))).toMatchObject({ provider, src });
  });

  it("表示に使う題名と大きさを返す", () => {
    expect(findDocumentEmbed(new URL("https://tally.so/r/mRoDv3"))).toEqual({
      provider: "Tally",
      title: "Tally のフォーム",
      src: "https://tally.so/embed/mRoDv3",
      size: 600,
    });
  });

  it("OpenStreetMap の共有 URL は、中心・縮尺・目印を範囲の指定に直す", () => {
    // ズーム 2 のタイル 1 枚は経度 90 度。北緯 60 度では緯度方向が半分になる
    expect(findSrc("https://www.openstreetmap.org/#map=2/60/10")).toBe(
      "https://www.openstreetmap.org/export/embed.html?bbox=-35.00000%2C37.50000%2C55.00000%2C82.50000&layer=mapnik",
    );
    expect(
      findSrc(
        "https://www.openstreetmap.org/?mlat=35.68&mlon=139.765#map=16/35.68/139.765&layers=H",
      ),
    ).toContain("&marker=35.68%2C139.765");
  });

  it.each([
    ["編集用の Canva", "https://www.canva.com/design/DAFy5mAdngg/qQ4Yt0vtCKYyqGPZ4ryGjQ/edit"],
    ["鍵のない Canva", "https://www.canva.com/design/DAFy5mAdngg/view"],
    ["Padlet の利用者ページ", "https://padlet.com/abigail"],
    ["ID のない Notion", "https://example.notion.site/about"],
    ["非公開の Notion", `https://www.notion.so/example/${NOTION_ID}`],
    ["ドライブのフォルダ", "https://drive.google.com/drive/folders/0B1MVW1mFO2zmWjJMR2xSYUUwdG8"],
    ["編集用のドライブ", "https://drive.google.com/file/d/0B1MVW1mFO2zmWjJMR2xSYUUwdG8/edit"],
    ["自分のカレンダー", "https://calendar.google.com/calendar/u/0/r"],
    ["src のないカレンダー", "https://calendar.google.com/calendar/embed?ctz=Asia%2FTokyo"],
    [
      "限定公開のカレンダー",
      "https://calendar.google.com/calendar/ical/a%40example.com/private-abc/basic.ics",
    ],
    ["カレンダーではない cid", "https://calendar.google.com/calendar/u/0?cid=aGVsbG8"],
    ["壊れた cid", "https://calendar.google.com/calendar/u/0?cid=aGVsb"],
    ["Calendly の案内ページ", "https://calendly.com/help/how-to-embed-calendly-with-an-iframe"],
    ["一度だけ使える Calendly", "https://calendly.com/d/abc-def-ghi/30min"],
    ["編集用の Tally", "https://tally.so/forms/mRoDv3/edit"],
    ["編集用の Airtable", "https://airtable.com/appjYTduK9mG7GfH2/tblAbCdEfGhIjKlMn"],
    ["編集用の Datawrapper", "https://app.datawrapper.de/chart/OaEnQ/visualize"],
    ["編集用の Flourish", "https://app.flourish.studio/visualisation/4632711/edit"],
    ["サインインが要る Power BI", "https://app.powerbi.com/reportEmbed?reportId=abc"],
    [
      "埋め込みを許可していない Looker Studio",
      "https://lookerstudio.google.com/reporting/0B_U5RNpwhcE6QXg4SXFBVGUwMjg/page/6zXD",
    ],
    ["位置のない OpenStreetMap", "https://www.openstreetmap.org/"],
    ["範囲外の OpenStreetMap", "https://www.openstreetmap.org/#map=15/95/139"],
    ["位置のない地理院地図", "https://maps.gsi.go.jp/"],
    ["限定公開の Ride with GPS", "https://ridewithgps.com/routes/30000000?privacy_code=abcdef"],
    ["対象外のサイト", "https://example.com/"],
  ])("%s は OG カードに任せる", (_name, input) => {
    expect(findDocumentEmbed(new URL(input))).toBeNull();
  });

  it.each([
    "https://calendly.com.evil.example/jane-doe",
    "https://evil-calendly.com/jane-doe",
    `https://notion.site.evil.example/${NOTION_ID}`,
    `https://a.evil.example/x.notion.site/${NOTION_ID}`,
    "https://wwwxcanva.com/design/DAFy5mAdngg/qQ4Yt0vtCKYyqGPZ4ryGjQ/view",
    "https://tally.so/r/mRoDv3%22onload=",
    "https://calendar.google.com/calendar/embed?src=a%40example.com&src=%22%3E%3Cscript%3E",
    "https://www.openstreetmap.org/export/embed.html?bbox=1,2,3,javascript:alert(1)",
    "https://maps.gsi.go.jp/#15/35.68/139.76/&base=%3Cscript%3E&x=<y>",
  ])("信頼できない URL %s を拒む", (input) => {
    expect(findDocumentEmbed(new URL(input))).toBeNull();
  });

  it("不正な追加パラメータは埋め込み先に渡さない", () => {
    const url = new URL("https://ourworldindata.org/grapher/life-expectancy?tab=map");
    url.searchParams.set("time", "2020&country=evil");
    expect(findDocumentEmbed(url)?.src).toBe(
      "https://ourworldindata.org/grapher/life-expectancy?tab=map",
    );
  });
});
