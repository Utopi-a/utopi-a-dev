/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";
import { isBlogPath, removeBlogResponses } from "@/features/blog/service-worker/blog-responses";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      // 認証付き帳簿とその GET を端末に保存すると、古い残数やロック状態を返してしまう。
      // 再生中の曲は残り時間を相対値で返すため、保存した応答を返すと期限が延び続ける。
      matcher: ({ sameOrigin, url: { pathname } }) =>
        sameOrigin &&
        (isBlogPath({ pathname }) ||
          pathname.startsWith("/api/ammo-ledger/") ||
          pathname === "/api/music" ||
          pathname.startsWith("/api/music/") ||
          (pathname.startsWith("/lab/ammo-ledger") && pathname !== "/lab/ammo-ledger/~offline")),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: "/lab/ammo-ledger/~offline",
        matcher({ request }) {
          return (
            request.destination === "document" &&
            !isBlogPath({ pathname: new URL(request.url).pathname })
          );
        },
      },
    ],
  },
});

self.addEventListener("activate", (event) => {
  event.waitUntil(removeBlogResponses({ caches: self.caches, origin: self.location.origin }));
});

serwist.addEventListeners();
