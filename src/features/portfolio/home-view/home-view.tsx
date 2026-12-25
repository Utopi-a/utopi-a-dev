import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { certifications } from "@/features/portfolio/about-content";
import { ExpressionSheet } from "@/features/portfolio/expression-sheet/expression-sheet";
import { HomeHero } from "@/features/portfolio/home-hero/home-hero";
import { localLlmLabEntry, utopiaLabEntry } from "@/features/portfolio/lab-content";
import { LedgerShowcase } from "@/features/portfolio/ledger-showcase/ledger-showcase";
import { ModelSheet } from "@/features/portfolio/model-sheet/model-sheet";
import { PhotoStrip } from "@/features/portfolio/photo-strip/photo-strip";
import { WorkFeature } from "@/features/portfolio/work-feature/work-feature";
import { ammoLedger, creditChecker } from "@/features/portfolio/works";
import { cn } from "@/lib/cn";
import "@/features/portfolio/portfolio-page/portfolio.css";
import "./home-view.css";

export function HomeView() {
  return (
    <>
      <HomeHero />

      <section className="home-works">
        <h2 className="home-heading site-container">制作物</h2>
        <LedgerShowcase work={ammoLedger} headingLevel="h3" />
        <div className="site-container">
          <WorkFeature work={creditChecker} headingLevel="h3" />
        </div>
      </section>

      <section className="home-lab">
        <div className="site-container home-section-head">
          <h2 className="home-heading">実験</h2>
          <Link href="/lab" prefetch={false} className="pf-text-link">
            実験をすべて見る
          </Link>
        </div>

        <article>
          <div className="site-container home-lab-row">
            <h3 className="pf-work-title">
              <Link href={utopiaLabEntry.href} prefetch={false} className="pf-title-link">
                {utopiaLabEntry.title}
              </Link>
            </h3>
            <p className="pf-work-description">{utopiaLabEntry.description}</p>
          </div>
          <ExpressionSheet />
        </article>

        <article className="site-container home-llm">
          <div className="home-llm-text">
            <h3 className="pf-work-title">{localLlmLabEntry.title}</h3>
            <p className="pf-work-description">{localLlmLabEntry.description}</p>
            <Link
              href={localLlmLabEntry.href}
              prefetch={false}
              className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
            >
              チャットを開く
            </Link>
          </div>
          <ModelSheet />
        </article>
      </section>

      {/* 写真は DB から読む。遅いときや落ちているときに、ページの表示を待たせない */}
      <Suspense fallback={null}>
        <PhotoStrip />
      </Suspense>

      <section className="home-section site-container">
        <div className="home-section-head">
          <h2 className="home-heading">資格</h2>
          <Link href="/about" prefetch={false} className="pf-text-link">
            経歴とスキルを見る
          </Link>
        </div>
        <ul className="pf-certifications">
          {certifications.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
