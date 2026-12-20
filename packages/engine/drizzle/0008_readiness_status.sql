CREATE TYPE "public"."readiness_status" AS ENUM('ready', 'needs_info');--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "readiness_status" "readiness_status";--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "readiness_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Old free-text assessments become needs_info with the text as the single reason (prd-4b).
UPDATE "tasks" SET "readiness_status" = 'needs_info', "readiness_reasons" = jsonb_build_array("readiness_assessment") WHERE "readiness_assessment" IS NOT NULL;