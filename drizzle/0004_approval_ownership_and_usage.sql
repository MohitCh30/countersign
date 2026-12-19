ALTER TABLE "runs" ALTER COLUMN "tokens_in" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "tokens_in" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "tokens_out" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "tokens_out" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "traces" ALTER COLUMN "tokens_in" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "traces" ALTER COLUMN "tokens_in" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "traces" ALTER COLUMN "tokens_out" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "traces" ALTER COLUMN "tokens_out" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_tokens" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "pending_actions" ADD COLUMN "run_id" text;