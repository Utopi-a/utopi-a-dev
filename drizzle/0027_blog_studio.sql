CREATE TABLE "blog_agent_token" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"last_used_at" timestamp,
	"revoked_at" timestamp,
	CONSTRAINT "blog_agent_token_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "blog_asset" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"file_name" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"variants" jsonb NOT NULL,
	"encryption_key" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_comment" (
	"id" text PRIMARY KEY NOT NULL,
	"post_id" text NOT NULL,
	"revision" integer NOT NULL,
	"block_index" integer,
	"quote" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"resolved_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "blog_external_feed" (
	"source" text PRIMARY KEY NOT NULL,
	"checked_at" timestamp NOT NULL,
	"succeeded_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "blog_external_post" (
	"url" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"title" text NOT NULL,
	"published_at" timestamp NOT NULL,
	"hidden_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "blog_product" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"asset_id" text,
	"links" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"archived_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "blog_product_click" (
	"post_id" text NOT NULL,
	"product_id" text NOT NULL,
	"provider" text NOT NULL,
	"day" date NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "blog_product_click_post_id_product_id_provider_day_pk" PRIMARY KEY("post_id","product_id","provider","day")
);
--> statement-breakpoint
CREATE TABLE "blog_product_outcome" (
	"product_id" text NOT NULL,
	"provider" text NOT NULL,
	"month" text NOT NULL,
	"orders" integer NOT NULL,
	"revenue_yen" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "blog_product_outcome_product_id_provider_month_pk" PRIMARY KEY("product_id","provider","month")
);
--> statement-breakpoint
CREATE TABLE "blog_proposal" (
	"id" text PRIMARY KEY NOT NULL,
	"post_id" text NOT NULL,
	"agent_token_id" text,
	"base_revision" integer NOT NULL,
	"title" text NOT NULL,
	"excerpt" text NOT NULL,
	"body" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"comment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"decided_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "blog_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"post_id" text NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"excerpt" text NOT NULL,
	"body" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"asset_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"origin" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blog_post" ADD COLUMN "kind" text DEFAULT 'article' NOT NULL;--> statement-breakpoint
ALTER TABLE "blog_post" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "blog_post" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "blog_post" ADD COLUMN "published_revision_id" text;--> statement-breakpoint
ALTER TABLE "blog_post" ADD COLUMN "published_updated_at" timestamp;--> statement-breakpoint
ALTER TABLE "blog_post" ADD COLUMN "source_post_id" text;--> statement-breakpoint
ALTER TABLE "blog_agent_token" ADD CONSTRAINT "blog_agent_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_asset" ADD CONSTRAINT "blog_asset_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_comment" ADD CONSTRAINT "blog_comment_post_id_blog_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_product" ADD CONSTRAINT "blog_product_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_product" ADD CONSTRAINT "blog_product_asset_id_blog_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."blog_asset"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_product_click" ADD CONSTRAINT "blog_product_click_post_id_blog_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_product_click" ADD CONSTRAINT "blog_product_click_product_id_blog_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."blog_product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_product_outcome" ADD CONSTRAINT "blog_product_outcome_product_id_blog_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."blog_product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_proposal" ADD CONSTRAINT "blog_proposal_post_id_blog_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_proposal" ADD CONSTRAINT "blog_proposal_agent_token_id_blog_agent_token_id_fk" FOREIGN KEY ("agent_token_id") REFERENCES "public"."blog_agent_token"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_revision" ADD CONSTRAINT "blog_revision_post_id_blog_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "blog_asset_user_hash_idx" ON "blog_asset" USING btree ("user_id","content_hash");--> statement-breakpoint
CREATE INDEX "blog_comment_post_idx" ON "blog_comment" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "blog_proposal_post_idx" ON "blog_proposal" USING btree ("post_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_revision_post_number_idx" ON "blog_revision" USING btree ("post_id","number");--> statement-breakpoint
ALTER TABLE "blog_post" ADD CONSTRAINT "blog_post_published_revision_id_blog_revision_id_fk" FOREIGN KEY ("published_revision_id") REFERENCES "public"."blog_revision"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post" ADD CONSTRAINT "blog_post_source_post_id_blog_post_id_fk" FOREIGN KEY ("source_post_id") REFERENCES "public"."blog_post"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_post_published_idx" ON "blog_post" USING btree ("published_at");