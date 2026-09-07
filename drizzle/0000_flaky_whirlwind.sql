CREATE TABLE "survey_responses" (
	"id" text PRIMARY KEY NOT NULL,
	"workload" text NOT NULL,
	"stress" text NOT NULL,
	"capacity" text NOT NULL,
	"working_well" text,
	"process_change" text,
	"delivery_blockers" text NOT NULL,
	"other_blocker" text,
	"improvement" text
);
