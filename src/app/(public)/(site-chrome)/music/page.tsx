import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isMusicPublic } from "@/features/music/is-music-public";
import { MusicView } from "@/features/music/music-view/music-view";
import { PortfolioPage } from "@/features/portfolio/portfolio-page/portfolio-page";

export const metadata: Metadata = {
  title: "音楽",
};

// 公開の可否をビルド時に固定せず、リクエストごとに環境変数で決める
export const dynamic = "force-dynamic";

export default function MusicPage() {
  if (!isMusicPublic()) notFound();
  return (
    <PortfolioPage>
      <MusicView youtubeAvailable={Boolean(process.env.YOUTUBE_API_KEY)} />
    </PortfolioPage>
  );
}
