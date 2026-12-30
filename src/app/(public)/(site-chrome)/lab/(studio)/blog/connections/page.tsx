import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listAgentConnections } from "@/features/blog/agent/agent-tokens";
import { connectionRequestSchema } from "@/features/blog/agent/connection-request";
import { ConnectionsView } from "@/features/blog/agent/connections-view";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";

export const metadata: Metadata = {
  title: "エージェントの接続",
  robots: { index: false, follow: false },
};

export default async function LabBlogConnectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ connect?: string | string[]; name?: string | string[] }>;
}) {
  const { connect, name } = await searchParams;
  const owner = await resolveBlogOwner();

  if (!owner.ok && owner.code === "unauthenticated") {
    const query =
      typeof connect === "string" && typeof name === "string"
        ? `?${new URLSearchParams({ connect, name })}`
        : "";
    redirect(`/login?${new URLSearchParams({ next: `/lab/blog/connections${query}` })}`);
  }

  const heading = <h1 className="text-2xl font-semibold tracking-tight">エージェントの接続</h1>;

  if (!owner.ok) {
    return (
      <div className="space-y-4">
        {heading}
        <p className="text-sm text-muted-foreground">{owner.error}</p>
      </div>
    );
  }

  const request = connectionRequestSchema.safeParse({ tokenHash: connect, name });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        {heading}
        <Link
          href="/lab/blog/manage"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground hover:text-foreground"
        >
          ブログ管理
        </Link>
      </div>
      {connect !== undefined && !request.success ? (
        <p role="alert" className="text-sm text-destructive">
          接続の URL が正しくありません。端末で login をやり直してください。
        </p>
      ) : null}
      <ConnectionsView
        connections={await listAgentConnections({ owner: owner.value })}
        request={request.success ? request.data : null}
        now={new Date().toISOString()}
      />
    </div>
  );
}
