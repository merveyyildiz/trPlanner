CREATE TABLE "stays" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"timezone" text NOT NULL,
	"check_in_date" date NOT NULL,
	"check_in_time" text,
	"check_out_date" date NOT NULL,
	"check_out_time" text,
	"booking_ref" text,
	"booking_url" text,
	"cost_minor" bigint,
	"cost_currency" char(3),
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "stays_name_length_check" CHECK (char_length("stays"."name") BETWEEN 1 AND 200),
	CONSTRAINT "stays_address_length_check" CHECK (char_length("stays"."address") <= 500),
	CONSTRAINT "stays_dates_order_check" CHECK ("stays"."check_out_date" > "stays"."check_in_date"),
	CONSTRAINT "stays_check_in_time_format_check" CHECK ("stays"."check_in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "stays_check_out_time_format_check" CHECK ("stays"."check_out_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "stays_cost_minor_check" CHECK ("stays"."cost_minor" >= 0),
	CONSTRAINT "stays_cost_currency_format_check" CHECK ("stays"."cost_currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "stays_cost_pair_check" CHECK (("stays"."cost_minor" IS NULL) = ("stays"."cost_currency" IS NULL)),
	CONSTRAINT "stays_booking_ref_length_check" CHECK (char_length("stays"."booking_ref") <= 100),
	CONSTRAINT "stays_booking_url_check" CHECK (char_length("stays"."booking_url") <= 2000 AND "stays"."booking_url" ~ '^https?://')
);
--> statement-breakpoint
CREATE TABLE "transport" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"carrier" text,
	"number" text,
	"from_name" text,
	"to_name" text,
	"from_code" text,
	"to_code" text,
	"terminal" text,
	"gate" text,
	"platform" text,
	"coach" text,
	"seat" text,
	"travel_class" text,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "transport_mode_check" CHECK ("transport"."mode" IN ('flight', 'train', 'bus', 'ferry', 'car', 'other')),
	CONSTRAINT "transport_carrier_length_check" CHECK (char_length("transport"."carrier") <= 100),
	CONSTRAINT "transport_number_length_check" CHECK (char_length("transport"."number") <= 50),
	CONSTRAINT "transport_from_name_length_check" CHECK (char_length("transport"."from_name") <= 200),
	CONSTRAINT "transport_to_name_length_check" CHECK (char_length("transport"."to_name") <= 200),
	CONSTRAINT "transport_from_code_format_check" CHECK ("transport"."from_code" ~ '^[A-Z0-9]{2,8}$'),
	CONSTRAINT "transport_to_code_format_check" CHECK ("transport"."to_code" ~ '^[A-Z0-9]{2,8}$'),
	CONSTRAINT "transport_terminal_length_check" CHECK (char_length("transport"."terminal") <= 50),
	CONSTRAINT "transport_gate_length_check" CHECK (char_length("transport"."gate") <= 50),
	CONSTRAINT "transport_platform_length_check" CHECK (char_length("transport"."platform") <= 50),
	CONSTRAINT "transport_coach_length_check" CHECK (char_length("transport"."coach") <= 50),
	CONSTRAINT "transport_seat_length_check" CHECK (char_length("transport"."seat") <= 50),
	CONSTRAINT "transport_travel_class_length_check" CHECK (char_length("transport"."travel_class") <= 50)
);
--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport" ADD CONSTRAINT "transport_id_itinerary_items_id_fk" FOREIGN KEY ("id") REFERENCES "public"."itinerary_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport" ADD CONSTRAINT "transport_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport" ADD CONSTRAINT "transport_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stays_user_id_idx" ON "stays" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stays_trip_id_idx" ON "stays" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "stays_user_id_server_seq_idx" ON "stays" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "stays_deleted_at_idx" ON "stays" USING btree ("deleted_at") WHERE "stays"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "stays_trip_id_check_in_date_idx" ON "stays" USING btree ("trip_id","check_in_date") WHERE "stays"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "transport_user_id_idx" ON "transport" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transport_trip_id_idx" ON "transport" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "transport_user_id_server_seq_idx" ON "transport" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "transport_deleted_at_idx" ON "transport" USING btree ("deleted_at") WHERE "transport"."deleted_at" IS NOT NULL;