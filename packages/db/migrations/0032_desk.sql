CREATE TABLE "answer_changes" (
	"event_id" text NOT NULL,
	"case_id" text NOT NULL,
	"question_id" text NOT NULL,
	"question" text NOT NULL,
	"previous" text,
	"next" text,
	"position" integer NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "answer_changes_event_id_question_id_pk" PRIMARY KEY("event_id","question_id")
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "uploaded_by_operator_id" text;--> statement-breakpoint
ALTER TABLE "answer_changes" ADD CONSTRAINT "answer_changes_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "answer_changes_case_idx" ON "answer_changes" USING btree ("case_id","at");