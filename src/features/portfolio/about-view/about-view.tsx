import Image from "next/image";
import { careerEntries, certifications, skillGroups } from "@/features/portfolio/about-content";
import { EntryRow } from "@/features/portfolio/entry-row/entry-row";
import { siteProfile } from "@/features/portfolio/site-config";

export function AboutView() {
  return (
    <>
      <header className="pf-wide pf-about-head">
        <Image
          src={siteProfile.avatarSrc}
          alt=""
          width={576}
          height={576}
          // 幅を書かないと 1x・2x しか候補が出ないので、表示幅を渡して 3x の画面にも高解像度を選ばせる
          sizes="(min-width: 64rem) 15rem, 7rem"
          priority
          className="pf-avatar"
        />
        <h1 className="site-title">プロフィール</h1>
      </header>

      <section className="pf-section">
        <h2 className="site-heading">経歴</h2>
        <div className="pf-section-body">
          <ol className="pf-list">
            {careerEntries.map((entry) => (
              <li key={entry.id}>
                <EntryRow title={entry.title} meta={entry.period} />
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="pf-section">
        <h2 className="site-heading">資格</h2>
        <div className="pf-section-body">
          <ul className="pf-certifications">
            {certifications.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="pf-section">
        <h2 className="site-heading">スキル</h2>
        <div className="pf-section-body">
          <p className="site-lead">
            開発は AI
            エージェントがいる前提で進めています。下の技術も、エージェントと組んで使うものです。
          </p>
          <dl className="pf-skills">
            {skillGroups.map((group) => (
              <div key={group.name} className="pf-skill-group">
                <dt className="pf-skill-name">{group.name}</dt>
                <dd className="pf-skill-tags">
                  <ul className="pf-tags">
                    {group.tags.map((tag) => (
                      <li key={tag}>{tag}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
