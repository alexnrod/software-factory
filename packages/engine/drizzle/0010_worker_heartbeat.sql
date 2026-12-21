CREATE TABLE "worker_heartbeat" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"heartbeat_at" timestamp with time zone NOT NULL,
	CONSTRAINT "worker_heartbeat_one_row" CHECK ("worker_heartbeat"."id" = 1)
);
