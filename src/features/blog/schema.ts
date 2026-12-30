import { z } from "zod";

export const blogSlugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const blogTagSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^,\n]+$/);

/** 下書きは書きかけでも保存できるので、空の題名と本文を許す。公開できるかは checkPost で決める。 */
export const blogContentSchema = z.object({
  title: z.string().trim().max(200),
  excerpt: z.string().trim().max(500),
  body: z.string().max(200_000),
  tags: z
    .array(blogTagSchema)
    .max(10)
    .transform((tags) => [...new Set(tags)]),
});

export const blogPostKindSchema = z.enum(["article", "short"]);
export const blogRevisionNumberSchema = z.number().int().positive();
export const blogIdSchema = z.uuid();
export const blogProductIdSchema = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
