import type { Embed } from "./embed-card";

type DocumentRule = Omit<Embed, "src"> & {
  /** `ホスト名/パス` 全体に一致させる。 */
  page: RegExp;
  /** 埋め込みに必要な値が URL に無いときは null を返す。 */
  buildSrc: (match: { ids: string[]; url: URL }) => string | null;
};

const CALENDAR_ID = /^[\w.+#-]+@[\w.-]+$/;
const COORDINATE = "-?\\d{1,3}(?:\\.\\d+)?";

/** 利用者名の位置に来る、Calendly 自身のページ */
const CALENDLY_PAGES = new Set(
  "about app blog careers contact contact-us crm customers d de demo es event event_types events features fr help integration learn legal login marketing-site media newsroom notetaker partners payments pricing pt release-notes resources scheduling security signup solutions users".split(
    " ",
  ),
);

const DOCUMENT_RULES: DocumentRule[] = [
  {
    // /edit の URL に付く鍵は編集権限を持つので、閲覧用の /view だけを扱う
    provider: "Canva",
    title: "Canva のデザイン",
    size: "landscape",
    page: /^www\.canva\.com\/design\/(DA[\w-]{9})\/([\w-]{16,32})\/view$/,
    buildSrc: ({ ids: [id, key] }) => `https://www.canva.com/design/${id}/${key}/view?embed`,
  },
  {
    provider: "Miro",
    title: "Miro のボード",
    size: "landscape",
    page: /^miro\.com\/app\/(?:board|live-embed)\/([\w-]+={0,2})\/?$/,
    buildSrc: ({ ids: [id] }) =>
      `https://miro.com/app/live-embed/${id}/?embedMode=view_only_without_ui`,
  },
  {
    provider: "Padlet",
    title: "Padlet のボード",
    size: 608,
    page: /^padlet\.com\/(?:embed\/|[\w-]+\/(?:[^/]*-)?)((?=[a-z]*\d)[a-z\d]{12,20})\/?$/,
    buildSrc: ({ ids: [id] }) => `https://padlet.com/embed/${id}`,
  },
  {
    provider: "Notion",
    title: "Notion のページ",
    size: 600,
    page: /^([\w-]+\.notion\.site)\/(?:ebd\/)?(?:[^/]*-)?([\da-f]{32})$/,
    buildSrc: ({ ids: [host, id], url }) =>
      withParams(`https://${host}/ebd/${id}`, {
        v: findParam({ url, name: "v", pattern: /^[\da-f]{32}$/ }),
      }),
  },
  {
    provider: "Google ドライブ",
    title: "Google ドライブのファイル",
    size: 480,
    page: /^drive\.google\.com\/file\/(?:u\/\d+\/)?d\/([\w-]{20,})\/(?:view|preview)$/,
    buildSrc: ({ ids: [id], url }) =>
      withParams(`https://drive.google.com/file/d/${id}/preview`, {
        // 古い共有ファイルは、この値がないと公開中でも開けない
        resourcekey: findParam({ url, name: "resourcekey", pattern: /^0-[\w-]+$/ }),
      }),
  },
  {
    provider: "Google カレンダー",
    title: "Google カレンダーの予定表",
    size: 600,
    page: /^calendar\.google\.com\/calendar\/(?:u\/\d+\/)?embed$/,
    buildSrc: ({ url }) => buildCalendarSrc({ ids: url.searchParams.getAll("src"), url }),
  },
  {
    // 「共有可能なリンク」の cid は、カレンダー ID を Base64 にしたもの
    provider: "Google カレンダー",
    title: "Google カレンダーの予定表",
    size: 600,
    page: /^calendar\.google\.com\/calendar(?:\/u\/\d+)?(?:\/r)?\/?$/,
    buildSrc: ({ url }) => {
      const cid = findParam({ url, name: "cid", pattern: /^(?:[\w-]{4})+(?:[\w-]{2,3})?={0,2}$/ });
      if (!cid) return null;
      const id = atob(cid.replace(/=+$/, "").replaceAll("-", "+").replaceAll("_", "/"));
      return buildCalendarSrc({ ids: [id], url });
    },
  },
  {
    provider: "Calendly",
    title: "Calendly の予約ページ",
    size: 700,
    page: /^calendly\.com\/([\w-]+)(\/[\w-]+)?\/?$/,
    buildSrc: ({ ids: [user, event = ""] }) =>
      CALENDLY_PAGES.has(user) ? null : `https://calendly.com/${user}${event}`,
  },
  {
    provider: "Tally",
    title: "Tally のフォーム",
    size: 600,
    page: /^tally\.so\/(?:r|embed)\/([A-Za-z\d]+)$/,
    buildSrc: ({ ids: [id] }) => `https://tally.so/embed/${id}`,
  },
  {
    provider: "Typeform",
    title: "Typeform のフォーム",
    size: 600,
    page: /^([\w-]+(?:\.eu)?\.typeform\.com)\/to\/([A-Za-z\d]+)$/,
    buildSrc: ({ ids: [host, id] }) => `https://${host}/to/${id}`,
  },
  {
    provider: "Airtable",
    title: "Airtable の表",
    size: 533,
    page: /^airtable\.com\/(?:embed\/)?((?:app[A-Za-z\d]{14}\/)?shr[A-Za-z\d]{14})(?:\/tbl[A-Za-z\d]{14}(?:\/viw[A-Za-z\d]{14})?)?\/?$/,
    buildSrc: ({ ids: [path] }) => `https://airtable.com/embed/${path}`,
  },
  {
    provider: "Datawrapper",
    title: "Datawrapper のグラフ",
    size: 450,
    page: /^(?:datawrapper\.dwcdn\.net|www\.datawrapper\.de\/_)\/([A-Za-z\d]{5})(?:\/\d+)?\/?$/,
    buildSrc: ({ ids: [id] }) => `https://datawrapper.dwcdn.net/${id}/`,
  },
  {
    provider: "Flourish",
    title: "Flourish のグラフ",
    size: 575,
    page: /^(?:public\.flourish\.studio|flo\.uri\.sh)\/(visualisation|story)\/(\d+)(?:\/embed)?\/?$/,
    buildSrc: ({ ids: [kind, id] }) => `https://flo.uri.sh/${kind}/${id}/embed`,
  },
  {
    provider: "Our World in Data",
    title: "Our World in Data のグラフ",
    size: 600,
    page: /^ourworldindata\.org\/grapher\/([\w-]+)$/,
    buildSrc: ({ ids: [slug], url }) =>
      withParams(`https://ourworldindata.org/grapher/${slug}`, {
        tab: findParam({ url, name: "tab", pattern: /^[a-z-]+$/ }),
        time: findParam({ url, name: "time", pattern: /^[\w.-]+$/ }),
        country: findParam({ url, name: "country", pattern: /^[\w~-]+$/ }),
      }),
  },
  {
    provider: "Tableau Public",
    title: "Tableau Public のグラフ",
    size: 600,
    page: /^public\.tableau\.com\/(?:views|app\/profile\/[^/]+\/viz)\/([\w.%-]+)\/([\w.%-]+)$/,
    buildSrc: ({ ids: [workbook, sheet] }) =>
      `https://public.tableau.com/views/${workbook}/${sheet}?:showVizHome=no&:embed=true`,
  },
  {
    provider: "Power BI",
    title: "Power BI のレポート",
    size: 506,
    page: /^app\.powerbi\.com\/view$/,
    buildSrc: ({ url }) => {
      const report = findParam({ url, name: "r", pattern: /^eyJ[\w-]+={0,2}$/ });
      return report && withParams("https://app.powerbi.com/view", { r: report });
    },
  },
  {
    // 通常の共有 URL は枠内での表示を拒むので、「レポートを埋め込む」で得る URL だけを扱う
    provider: "Looker Studio",
    title: "Looker Studio のレポート",
    size: 500,
    page: /^(?:lookerstudio|datastudio)\.google\.com\/embed\/(?:u\/\d+\/)?reporting\/([\w-]+(?:\/page\/[\w-]+)?)$/,
    buildSrc: ({ ids: [path] }) => `https://datastudio.google.com/embed/reporting/${path}`,
  },
  {
    provider: "OpenStreetMap",
    title: "OpenStreetMap の地図",
    size: 450,
    page: /^www\.openstreetmap\.org\/$/,
    buildSrc: ({ url }) => buildOpenStreetMapSrc(url),
  },
  {
    provider: "OpenStreetMap",
    title: "OpenStreetMap の地図",
    size: 450,
    page: /^www\.openstreetmap\.org\/export\/embed\.html$/,
    buildSrc: ({ url }) => {
      const bbox = findParam({
        url,
        name: "bbox",
        pattern: new RegExp(`^${COORDINATE}(?:,${COORDINATE}){3}$`),
      });
      if (!bbox) return null;
      return withParams("https://www.openstreetmap.org/export/embed.html", {
        bbox,
        layer: findParam({ url, name: "layer", pattern: /^[a-z]+$/ }) ?? "mapnik",
        marker: findParam({
          url,
          name: "marker",
          pattern: new RegExp(`^${COORDINATE},${COORDINATE}$`),
        }),
      });
    },
  },
  {
    // 公式の埋め込みコードも、位置と地図の種類を # 以降に持つ同じ URL を使う
    provider: "地理院地図",
    title: "地理院地図",
    size: 450,
    page: /^maps\.gsi\.go\.jp\/(?:index_m\.html)?$/,
    buildSrc: ({ url }) =>
      new RegExp(
        `^#\\d{1,2}/${COORDINATE}/${COORDINATE}/(?:&[a-z\\d]+=(?:[\\w.,|-]|%7C|%2C)*)*$`,
      ).test(url.hash)
        ? `https://maps.gsi.go.jp/${url.hash}`
        : null,
  },
  {
    provider: "Strava",
    title: "Strava のルート",
    size: 680,
    page: /^www\.strava\.com\/routes\/(\d+)$/,
    buildSrc: ({ ids: [id] }) => `https://strava-embeds.com/route/${id}`,
  },
  {
    provider: "Strava",
    title: "Strava のアクティビティ",
    size: 600,
    page: /^www\.strava\.com\/activities\/(\d+)$/,
    buildSrc: ({ ids: [id] }) => `https://strava-embeds.com/activity/${id}`,
  },
  {
    provider: "komoot",
    title: "komoot のルート",
    size: 700,
    page: /^www\.komoot\.com\/(?:[a-z]{2}-[a-z]{2}\/)?tour\/(\d+)(?:\/embed)?$/,
    buildSrc: ({ ids: [id] }) => `https://www.komoot.com/tour/${id}/embed?layout=classic&profile=1`,
  },
  {
    provider: "Ride with GPS",
    title: "Ride with GPS のルート",
    size: 500,
    page: /^ridewithgps\.com\/(route|trip)s\/(\d+)$/,
    buildSrc: ({ ids: [type, id], url }) =>
      // 限定公開の鍵を外すと空の枠になり、付けると鍵が記事に残る
      url.searchParams.has("privacy_code")
        ? null
        : `https://ridewithgps.com/embeds?type=${type}&id=${id}&metricUnits=true&sampleGraph=true`,
  },
];

/** 資料・地図・グラフ・予約ページの公開 URL を、公式な埋め込み URL に変換する。対応しない URL は null。 */
export function findDocumentEmbed(url: URL): Embed | null {
  for (const { page, buildSrc, ...embed } of DOCUMENT_RULES) {
    const match = page.exec(url.hostname + url.pathname);
    if (!match) continue;
    const src = buildSrc({ ids: match.slice(1), url });
    return src ? { ...embed, src } : null;
  }
  return null;
}

function findParam({ url, name, pattern }: { url: URL; name: string; pattern: RegExp }) {
  const value = url.searchParams.get(name);
  return value && pattern.test(value) ? value : null;
}

function withParams(base: string, params: Record<string, string | null>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) query.set(name, value);
  return query.size > 0 ? `${base}?${query}` : base;
}

function buildCalendarSrc({ ids, url }: { ids: string[]; url: URL }) {
  if (ids.length === 0 || !ids.every((id) => CALENDAR_ID.test(id))) return null;
  const query = new URLSearchParams(ids.map((id) => ["src", id]));
  query.set(
    "ctz",
    findParam({ url, name: "ctz", pattern: /^[A-Za-z_]+(?:\/[\w+-]+)*$/ }) ?? "Asia/Tokyo",
  );
  const mode = findParam({ url, name: "mode", pattern: /^(?:AGENDA|WEEK|MONTH)$/ });
  if (mode) query.set("mode", mode);
  return `https://calendar.google.com/calendar/embed?${query}`;
}

/** 埋め込みは縮尺を受け取らず範囲に合わせて表示するので、中心の周りのタイル 1 枚分を範囲にする。 */
function buildOpenStreetMapSrc(url: URL) {
  const match = new RegExp(`^#map=(\\d{1,2})/(${COORDINATE})/(${COORDINATE})(?:&|$)`).exec(
    url.hash,
  );
  if (!match) return null;
  const [zoom, latitude, longitude] = match.slice(1).map(Number);
  if (zoom < 2 || zoom > 19 || Math.abs(latitude) > 85 || Math.abs(longitude) > 180) return null;

  const halfWidth = 180 / 2 ** zoom;
  const halfHeight = halfWidth * Math.cos((latitude * Math.PI) / 180);
  const bbox = [
    longitude - halfWidth,
    latitude - halfHeight,
    longitude + halfWidth,
    latitude + halfHeight,
  ].map((degree) => degree.toFixed(5));

  const pattern = new RegExp(`^${COORDINATE}$`);
  const markerLatitude = findParam({ url, name: "mlat", pattern });
  const markerLongitude = findParam({ url, name: "mlon", pattern });
  return withParams("https://www.openstreetmap.org/export/embed.html", {
    bbox: bbox.join(","),
    layer: "mapnik",
    marker: markerLatitude && markerLongitude && `${markerLatitude},${markerLongitude}`,
  });
}
