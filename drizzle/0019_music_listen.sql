CREATE TABLE "music_listen" (
	"listened_at" timestamp with time zone NOT NULL,
	"track_key" text NOT NULL,
	"artist_key" text NOT NULL,
	"title" text NOT NULL,
	"artist" text NOT NULL,
	"album" text,
	"duration_ms" integer,
	"media_player" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "music_listen_listened_at_track_key_pk" PRIMARY KEY("listened_at","track_key")
);
--> statement-breakpoint
CREATE TABLE "music_now_playing" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"artist" text NOT NULL,
	"album" text,
	"duration_ms" integer,
	"media_player" text,
	"expires_at" timestamp with time zone NOT NULL
);
