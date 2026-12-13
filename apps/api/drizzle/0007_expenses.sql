CREATE TABLE "expense_budgets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"category" text NOT NULL,
	"currency" char(3) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "expense_budgets_category_check" CHECK ("expense_budgets"."category" IN ('accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other')),
	CONSTRAINT "expense_budgets_currency_check" CHECK ("expense_budgets"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "expense_budgets_amount_check" CHECK ("expense_budgets"."amount_minor" > 0 AND "expense_budgets"."amount_minor" <= 10000000000000)
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"item_id" uuid,
	"stay_id" uuid,
	"category" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"spent_on" date,
	"title" text,
	"note" text,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "expenses_category_check" CHECK ("expenses"."category" IN ('accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other')),
	CONSTRAINT "expenses_amount_check" CHECK ("expenses"."amount_minor" > 0 AND "expenses"."amount_minor" <= 10000000000000),
	CONSTRAINT "expenses_currency_check" CHECK ("expenses"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "expenses_single_link_check" CHECK (num_nonnulls("expenses"."item_id", "expenses"."stay_id") <= 1),
	CONSTRAINT "expenses_title_length_check" CHECK (char_length("expenses"."title") BETWEEN 1 AND 200),
	CONSTRAINT "expenses_note_length_check" CHECK (char_length("expenses"."note") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_item_id_itinerary_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_stay_id_stays_id_fk" FOREIGN KEY ("stay_id") REFERENCES "public"."stays"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_budgets_user_id_idx" ON "expense_budgets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "expense_budgets_trip_id_idx" ON "expense_budgets" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "expense_budgets_user_id_server_seq_idx" ON "expense_budgets" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "expense_budgets_trip_id_live_idx" ON "expense_budgets" USING btree ("trip_id") WHERE "expense_budgets"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "expenses_user_id_idx" ON "expenses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "expenses_trip_id_idx" ON "expenses" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "expenses_item_id_idx" ON "expenses" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "expenses_stay_id_idx" ON "expenses" USING btree ("stay_id");--> statement-breakpoint
CREATE INDEX "expenses_user_id_server_seq_idx" ON "expenses" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "expenses_trip_id_live_idx" ON "expenses" USING btree ("trip_id") WHERE "expenses"."deleted_at" IS NULL;