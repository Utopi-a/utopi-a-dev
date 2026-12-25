import { currentAffiliations } from "@/features/portfolio/about-content";
import { PortraitStage } from "@/features/portfolio/home-hero/portrait-stage";
import { NameVariants } from "@/features/portfolio/name-variants/name-variants";
import { Phrases } from "@/features/portfolio/phrases/phrases";
import { SocialLinks } from "@/features/portfolio/social-links/social-links";
import "./home-hero.css";

export function HomeHero() {
  return (
    <div className="hero">
      <NameVariants className="hero-name" />
      <PortraitStage className="hero-portrait" />
      <div className="hero-text">
        <div>
          <p className="hero-lead">
            <Phrases
              phrases={["AI エージェントと", "組んで、", "自分で使う", "道具をつくっています。"]}
            />
          </p>
          <p className="hero-body">
            第一種銃猟免許を持っていて、猟銃の実包をつける帳簿も自作です。ブラウザの中だけで動く LLM
            や、Live2D の看板キャラクターも、このサイトで動いています。
          </p>
        </div>
        <div className="hero-facts">
          <ul>
            {currentAffiliations.map((entry) => (
              <li key={entry.id}>{entry.title}</li>
            ))}
          </ul>
          <SocialLinks />
        </div>
      </div>
    </div>
  );
}
