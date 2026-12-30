"use server";

import { z } from "zod";
import {
  type AgentConnection,
  approveAgent,
  revokeAgent,
} from "@/features/blog/agent/agent-tokens";
import { connectionRequestSchema } from "@/features/blog/agent/connection-request";
import type { BlogResult } from "@/features/blog/model";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { blogIdSchema } from "@/features/blog/schema";

const revokeSchema = z.object({ tokenId: blogIdSchema });

export async function approveAgentAction(input: unknown): Promise<BlogResult<AgentConnection>> {
  const owner = await resolveBlogOwner();
  if (!owner.ok) return owner;
  const parsed = connectionRequestSchema
    .extend({ canPublish: z.boolean().optional() })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: "接続の URL が正しくありません。" };
  }
  return approveAgent({ owner: owner.value, ...parsed.data });
}

export async function revokeAgentAction(input: unknown): Promise<BlogResult<null>> {
  const owner = await resolveBlogOwner();
  if (!owner.ok) return owner;
  const parsed = revokeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: "取り消す接続を指定してください。" };
  }
  return revokeAgent({ owner: owner.value, tokenId: parsed.data.tokenId });
}
