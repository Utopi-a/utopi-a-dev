import { LedgerShowcase } from "@/features/portfolio/ledger-showcase/ledger-showcase";
import { WorkFeature } from "@/features/portfolio/work-feature/work-feature";
import { ammoLedger, workItems } from "@/features/portfolio/works";
import "@/features/portfolio/portfolio-page/portfolio.css";
import "./works-view.css";

export function WorksView() {
  return (
    <div className="works">
      <h1 className="site-title site-container">制作物</h1>
      {workItems.map((work) =>
        work === ammoLedger ? (
          <LedgerShowcase key={work.id} work={work} headingLevel="h2" />
        ) : (
          <div key={work.id} className="site-container">
            <WorkFeature work={work} headingLevel="h2" />
          </div>
        ),
      )}
    </div>
  );
}
