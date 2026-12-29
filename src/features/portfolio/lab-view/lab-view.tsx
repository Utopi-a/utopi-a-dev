import { LabStudioPanel } from "@/features/auth/lab-studio-panel/lab-studio-panel";
import { EntryRow } from "@/features/portfolio/entry-row/entry-row";
import { labEntries } from "@/features/portfolio/lab-content";

const availableEntries = labEntries.filter((entry) => entry.status === "active" && entry.href);
const plannedEntries = labEntries.filter((entry) => entry.status === "planned");

export function LabView() {
  return (
    <>
      <header className="pf-page-head">
        <h1 className="site-title">実験</h1>
      </header>

      <section className="pf-section">
        <h2 className="site-heading">稼働中</h2>
        <div className="pf-section-body">
          <ul className="pf-list">
            {availableEntries.map((entry) => (
              <li key={entry.id}>
                <EntryRow title={entry.title} description={entry.description} href={entry.href} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <LabStudioPanel />

      <section className="pf-section">
        <h2 className="site-heading">予定</h2>
        <div className="pf-section-body">
          <ul className="pf-list">
            {plannedEntries.map((entry) => (
              <li key={entry.id}>
                <EntryRow title={entry.title} description={entry.description} />
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
