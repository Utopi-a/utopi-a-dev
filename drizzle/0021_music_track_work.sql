CREATE TABLE "music_track_work" (
	"track_key" text PRIMARY KEY NOT NULL,
	"work_key" text NOT NULL,
	"original_title" text NOT NULL,
	"original_artist" text NOT NULL,
	"is_cover" boolean NOT NULL
);
