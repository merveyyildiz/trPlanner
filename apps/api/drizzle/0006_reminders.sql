CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"item_id" uuid,
	"stay_id" uuid,
	"anchor" text NOT NULL,
	"offset_minutes" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "reminders_single_target_check" CHECK (num_nonnulls("reminders"."item_id", "reminders"."stay_id") = 1),
	CONSTRAINT "reminders_anchor_check" CHECK (("reminders"."item_id" IS NOT NULL AND "reminders"."anchor" = 'start') OR ("reminders"."stay_id" IS NOT NULL AND "reminders"."anchor" IN ('check_in', 'check_out'))),
	CONSTRAINT "reminders_offset_check" CHECK ("reminders"."offset_minutes" BETWEEN 0 AND 10080)
);
--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_item_id_itinerary_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_stay_id_stays_id_fk" FOREIGN KEY ("stay_id") REFERENCES "public"."stays"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminders_user_id_idx" ON "reminders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reminders_trip_id_idx" ON "reminders" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "reminders_item_id_idx" ON "reminders" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "reminders_stay_id_idx" ON "reminders" USING btree ("stay_id");--> statement-breakpoint
CREATE INDEX "reminders_user_id_server_seq_idx" ON "reminders" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "reminders_deleted_at_idx" ON "reminders" USING btree ("deleted_at") WHERE "reminders"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "reminders_trip_id_live_idx" ON "reminders" USING btree ("trip_id") WHERE "reminders"."deleted_at" IS NULL;