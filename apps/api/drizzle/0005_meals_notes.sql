CREATE TABLE "meal_details" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"meal_type" text,
	"party_size" integer,
	"website" text,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "meal_details_meal_type_check" CHECK ("meal_details"."meal_type" IN ('breakfast', 'brunch', 'lunch', 'dinner', 'coffee', 'snack', 'drinks')),
	CONSTRAINT "meal_details_party_size_check" CHECK ("meal_details"."party_size" BETWEEN 1 AND 30),
	CONSTRAINT "meal_details_website_check" CHECK (char_length("meal_details"."website") <= 2000 AND "meal_details"."website" ~ '^https?://')
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"day_id" uuid,
	"item_id" uuid,
	"stay_id" uuid,
	"body" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "notes_body_length_check" CHECK (char_length("notes"."body") BETWEEN 1 AND 10000),
	CONSTRAINT "notes_single_target_check" CHECK (num_nonnulls("notes"."day_id", "notes"."item_id", "notes"."stay_id") <= 1)
);
--> statement-breakpoint
ALTER TABLE "meal_details" ADD CONSTRAINT "meal_details_id_itinerary_items_id_fk" FOREIGN KEY ("id") REFERENCES "public"."itinerary_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_details" ADD CONSTRAINT "meal_details_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_details" ADD CONSTRAINT "meal_details_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_day_id_trip_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."trip_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_item_id_itinerary_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_stay_id_stays_id_fk" FOREIGN KEY ("stay_id") REFERENCES "public"."stays"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_details_user_id_idx" ON "meal_details" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "meal_details_trip_id_idx" ON "meal_details" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "meal_details_user_id_server_seq_idx" ON "meal_details" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "meal_details_deleted_at_idx" ON "meal_details" USING btree ("deleted_at") WHERE "meal_details"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notes_user_id_idx" ON "notes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notes_trip_id_idx" ON "notes" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "notes_day_id_idx" ON "notes" USING btree ("day_id");--> statement-breakpoint
CREATE INDEX "notes_item_id_idx" ON "notes" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "notes_stay_id_idx" ON "notes" USING btree ("stay_id");--> statement-breakpoint
CREATE INDEX "notes_user_id_server_seq_idx" ON "notes" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "notes_deleted_at_idx" ON "notes" USING btree ("deleted_at") WHERE "notes"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notes_trip_id_live_idx" ON "notes" USING btree ("trip_id") WHERE "notes"."deleted_at" IS NULL;