"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlogContent, BlogProposal, BlogResult } from "@/features/blog/model";
import { diffContent } from "../content-diff/content-diff";
import { ContentDiffView } from "../content-diff/content-diff-view";
import { formatTokyoDateTime } from "../format-tokyo-date-time";
import { StudioDialog } from "../studio-dialog";

function proposalLabel({ proposal }: { proposal: BlogProposal }) {
  const agent = proposal.agentName ?? "取り消した接続";
  return `${formatTokyoDateTime({ iso: proposal.createdAt })}　${agent}`;
}

export function ProposalDialog({
  proposals,
  draft,
  revision,
  onClose,
  onAccept,
  onReject,
}: {
  proposals: BlogProposal[];
  draft: BlogContent;
  revision: number;
  onClose: () => void;
  onAccept: (options: {
    proposal: BlogProposal;
    replaceNewerDraft: boolean;
  }) => Promise<BlogResult<unknown>>;
  onReject: (options: { proposal: BlogProposal }) => Promise<BlogResult<unknown>>;
}) {
  const [selectedId, setSelectedId] = useState(proposals[0]?.id);
  const [error, setError] = useState<string | null>(null);
  const [isDeciding, setIsDeciding] = useState(false);
  const proposal = proposals.find((candidate) => candidate.id === selectedId) ?? proposals[0];
  if (!proposal) return null;
  const isOlderThanDraft = proposal.baseRevision < revision;

  const decide = async ({ run }: { run: () => Promise<BlogResult<unknown>> }) => {
    setIsDeciding(true);
    setError(null);
    const result = await run();
    setIsDeciding(false);
    if (!result.ok) setError(result.error);
  };

  return (
    <StudioDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={proposals.length > 1 ? `改稿案（${proposals.length} 件）` : "改稿案"}
      className="sm:max-w-3xl"
      footer={
        <>
          {error ? (
            <p role="alert" className="mr-auto text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            variant="outline"
            size="lg"
            disabled={isDeciding}
            onClick={() => void decide({ run: () => onReject({ proposal }) })}
          >
            見送る
          </Button>
          <Button
            size="lg"
            disabled={isDeciding}
            onClick={() =>
              void decide({
                run: () => onAccept({ proposal, replaceNewerDraft: isOlderThanDraft }),
              })
            }
          >
            {isOlderThanDraft ? "今の下書きと置き換える" : "下書きに反映"}
          </Button>
        </>
      }
    >
      {proposals.length > 1 ? (
        <fieldset className="mb-4 space-y-1">
          <legend className="sr-only">見る改稿案</legend>
          {proposals.map((candidate) => (
            <label
              key={candidate.id}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm has-checked:bg-accent has-checked:font-semibold"
            >
              <input
                type="radio"
                name="proposal"
                className="accent-primary"
                checked={candidate.id === proposal.id}
                onChange={() => {
                  setSelectedId(candidate.id);
                  setError(null);
                }}
              />
              <span className="shrink-0">{proposalLabel({ proposal: candidate })}</span>
              <span className="min-w-0 truncate font-normal text-muted-foreground">
                {candidate.note}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="mb-3 text-sm text-muted-foreground">{proposalLabel({ proposal })}</p>
      )}
      {isOlderThanDraft ? (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-destructive/40 bg-destructive/8 px-3 py-2.5 text-sm"
        >
          この案は、今より前の下書き（版
          {proposal.baseRevision}
          ）をもとにしています。反映すると、その後に下書きへ加えた変更は消えます。下の差分は、今の下書きとの違いです。
        </p>
      ) : null}
      {proposal.note ? (
        <p className="mb-4 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{proposal.note}</p>
      ) : null}
      <ContentDiffView
        diff={diffContent({ before: draft, after: proposal })}
        sameText="今の下書きと同じ内容です。"
      />
    </StudioDialog>
  );
}
