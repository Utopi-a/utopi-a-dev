CREATE TABLE "music_track_localization" (
	"track_key" text PRIMARY KEY NOT NULL,
	"localized_track_key" text NOT NULL,
	"localized_artist_key" text NOT NULL,
	"title" text NOT NULL,
	"artist" text NOT NULL,
	"deezer_track_id" bigint NOT NULL,
	"deezer_artist_id" bigint NOT NULL
);
