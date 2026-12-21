CREATE TABLE "pilot_timings" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "pilot_timings_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"organization_id" text NOT NULL,
	"office_id" text NOT NULL,
	"path" text NOT NULL,
	"practice_id" text,
	"case_id" text,
	"seconds" integer,
	"source" text,
	"complete_at_first" boolean,
	"missing" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"outcome" text,
	"week" date,
	"code" text,
	CONSTRAINT "pilot_timings_case_id_unique" UNIQUE("case_id"),
	CONSTRAINT "pilot_timings_path_check" CHECK ("pilot_timings"."path" in ('avanti', 'abituale')),
	CONSTRAINT "pilot_timings_source_check" CHECK ("pilot_timings"."source" in ('timer', 'manual')),
	CONSTRAINT "pilot_timings_practice_check" CHECK ("pilot_timings"."practice_id" in ('isee_ordinario', 'isee_universitario', 'modello_730', 'red', 'assegno_unico', 'successione_semplice', 'permesso_soggiorno', 'cittadinanza', 'naspi')),
	CONSTRAINT "pilot_timings_seconds_check" CHECK ("pilot_timings"."seconds" between 1 and 36000 and ("pilot_timings"."seconds" is null) = ("pilot_timings"."source" is null)),
	CONSTRAINT "pilot_timings_outcome_check" CHECK ("pilot_timings"."outcome" in ('worked', 'interrupted') and ("pilot_timings"."outcome" is null) = ("pilot_timings"."week" is null)),
	CONSTRAINT "pilot_timings_week_check" CHECK (extract(isodow from "pilot_timings"."week") = 1),
	CONSTRAINT "pilot_timings_missing_check" CHECK (jsonb_typeof("pilot_timings"."missing") = 'array' and ("pilot_timings"."missing" = '[]'::jsonb or "pilot_timings"."complete_at_first" is false)),
	CONSTRAINT "pilot_timings_usual_check" CHECK ("pilot_timings"."path" = 'avanti' and "pilot_timings"."code" is null or "pilot_timings"."path" = 'abituale' and "pilot_timings"."case_id" is null and "pilot_timings"."practice_id" is not null and "pilot_timings"."seconds" is not null and "pilot_timings"."outcome" is not null and "pilot_timings"."outcome" = 'worked'),
	CONSTRAINT "pilot_timings_code_check" CHECK ("pilot_timings"."code" ~ '^[A-Z]{0,2}-?[0-9]{1,4}$')
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "pilot_timings" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pilot_timings" ADD CONSTRAINT "pilot_timings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_timings" ADD CONSTRAINT "pilot_timings_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_timings" ADD CONSTRAINT "pilot_timings_office_org_fk" FOREIGN KEY ("office_id","organization_id") REFERENCES "public"."offices"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pilot_timings_org_week_idx" ON "pilot_timings" USING btree ("organization_id","week");