CREATE TABLE leaderboard (
 user_id TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 score INTEGER NOT NULL,
 distance INTEGER NOT NULL,
 coins INTEGER NOT NULL,
 achieved_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX leaderboard_rank ON leaderboard(score DESC, achieved_at ASC, user_id ASC);
--> statement-breakpoint
CREATE TABLE run_sessions (
 user_id TEXT PRIMARY KEY NOT NULL,
 run_id TEXT NOT NULL,
 started_at INTEGER NOT NULL,
 consumed INTEGER NOT NULL DEFAULT 0
);
