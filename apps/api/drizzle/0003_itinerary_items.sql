CREATE TABLE "itinerary_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"day_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"start_local" text,
	"start_tz" text,
	"end_local" text,
	"end_tz" text,
	"duration_minutes" integer,
	"location_text" text,
	"cost_minor" bigint,
	"cost_currency" char(3),
	"booking_ref" text,
	"booking_url" text,
	"sort_key" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "itinerary_items_kind_check" CHECK ("itinerary_items"."kind" IN ('activity', 'note', 'place', 'meal', 'transport', 'stay_event')),
	CONSTRAINT "itinerary_items_title_length_check" CHECK (char_length("itinerary_items"."title") BETWEEN 1 AND 200),
	CONSTRAINT "itinerary_items_description_length_check" CHECK (char_length("itinerary_items"."description") <= 5000),
	CONSTRAINT "itinerary_items_start_local_format_check" CHECK ("itinerary_items"."start_local" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'),
	CONSTRAINT "itinerary_items_end_local_format_check" CHECK ("itinerary_items"."end_local" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'),
	CONSTRAINT "itinerary_items_start_pair_check" CHECK (("itinerary_items"."start_local" IS NULL) = ("itinerary_items"."start_tz" IS NULL)),
	CONSTRAINT "itinerary_items_end_pair_check" CHECK (("itinerary_items"."end_local" IS NULL) = ("itinerary_items"."end_tz" IS NULL)),
	CONSTRAINT "itinerary_items_end_needs_start_check" CHECK ("itinerary_items"."end_local" IS NULL OR "itinerary_items"."start_local" IS NOT NULL),
	CONSTRAINT "itinerary_items_duration_range_check" CHECK ("itinerary_items"."duration_minutes" BETWEEN 1 AND 10080),
	CONSTRAINT "itinerary_items_location_text_length_check" CHECK (char_length("itinerary_items"."location_text") <= 500),
	CONSTRAINT "itinerary_items_cost_minor_check" CHECK ("itinerary_items"."cost_minor" >= 0),
	CONSTRAINT "itinerary_items_cost_currency_format_check" CHECK ("itinerary_items"."cost_currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "itinerary_items_cost_pair_check" CHECK (("itinerary_items"."cost_minor" IS NULL) = ("itinerary_items"."cost_currency" IS NULL)),
	CONSTRAINT "itinerary_items_booking_ref_length_check" CHECK (char_length("itinerary_items"."booking_ref") <= 100),
	CONSTRAINT "itinerary_items_booking_url_check" CHECK (char_length("itinerary_items"."booking_url") <= 2000 AND "itinerary_items"."booking_url" ~ '^https?://')
);
--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_day_id_trip_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."trip_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "itinerary_items_user_id_idx" ON "itinerary_items" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "itinerary_items_user_id_server_seq_idx" ON "itinerary_items" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "itinerary_items_trip_id_idx" ON "itinerary_items" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "itinerary_items_day_id_idx" ON "itinerary_items" USING btree ("day_id");--> statement-breakpoint
CREATE INDEX "itinerary_items_deleted_at_idx" ON "itinerary_items" USING btree ("deleted_at") WHERE "itinerary_items"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "itinerary_items_day_id_sort_key_idx" ON "itinerary_items" USING btree ("day_id","sort_key") WHERE "itinerary_items"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "itinerary_items_ideas_idx" ON "itinerary_items" USING btree ("trip_id","sort_key") WHERE "itinerary_items"."day_id" IS NULL AND "itinerary_items"."deleted_at" IS NULL;