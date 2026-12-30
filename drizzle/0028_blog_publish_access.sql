CREATE TABLE "blog_deleted_post" (
	"id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blog_agent_token" ADD COLUMN "can_publish" boolean DEFAULT false NOT NULL;