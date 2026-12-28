CREATE TABLE "music_artwork" (
	"track_key" text PRIMARY KEY NOT NULL,
	"url" text,
	"expires_at" timestamp with time zone NOT NULL
);
