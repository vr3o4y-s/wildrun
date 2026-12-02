CREATE TABLE leaderboard_players (
 user_id TEXT NOT NULL,
 name_key TEXT NOT NULL,
 name TEXT NOT NULL,
 score INTEGER NOT NULL,
 distance INTEGER NOT NULL,
 coins INTEGER NOT NULL,
 achieved_at INTEGER NOT NULL,
 PRIMARY KEY(user_id, name_key)
);
--> statement-breakpoint
CREATE INDEX leaderboard_players_rank ON leaderboard_players(score DESC, achieved_at ASC, user_id ASC, name_key ASC);
