import { Phrases } from "@/features/portfolio/phrases/phrases";
import type { WorkItem } from "@/features/portfolio/works";

/** 外部で公開している制作物。題を大きく、説明を右の列に全文で置く */
export function WorkFeature({
  work,
  headingLevel: Heading,
}: {
  work: WorkItem;
  headingLevel: "h2" | "h3";
}) {
  return (
    <article className="pf-work">
      <Heading className="pf-work-title">
        <a href={work.href} target="_blank" rel="noopener noreferrer" className="pf-title-link">
          <Phrases phrases={work.titlePhrases} />
        </a>
      </Heading>
      <p className="pf-work-description">{work.description}</p>
    </article>
  );
}
