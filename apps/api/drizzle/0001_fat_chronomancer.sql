CREATE TABLE "destinations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"name" text NOT NULL,
	"country_code" char(2),
	"timezone" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"sort_key" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "destinations_name_length_check" CHECK (char_length("destinations"."name") BETWEEN 1 AND 200),
	CONSTRAINT "destinations_lat_range_check" CHECK ("destinations"."lat" BETWEEN -90 AND 90),
	CONSTRAINT "destinations_lng_range_check" CHECK ("destinations"."lng" BETWEEN -180 AND 180)
);
--> statement-breakpoint
CREATE TABLE "processed_mutations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"mutation_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"result_type" text NOT NULL,
	"result_data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processed_mutations_result_type_check" CHECK ("processed_mutations"."result_type" IN ('applied', 'conflict', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "trip_days" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"date" date NOT NULL,
	"timezone" text NOT NULL,
	"title" text,
	"destination_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"start_date" date,
	"end_date" date,
	"primary_timezone" text NOT NULL,
	"cover_url" text,
	"version" integer DEFAULT 1 NOT NULL,
	"server_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "trips_name_length_check" CHECK (char_length("trips"."name") BETWEEN 1 AND 200),
	CONSTRAINT "trips_dates_order_check" CHECK ("trips"."end_date" >= "trips"."start_date")
);
--> statement-breakpoint
ALTER TABLE "destinations" ADD CONSTRAINT "destinations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destinations" ADD CONSTRAINT "destinations_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processed_mutations" ADD CONSTRAINT "processed_mutations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_days" ADD CONSTRAINT "trip_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_days" ADD CONSTRAINT "trip_days_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_days" ADD CONSTRAINT "trip_days_destination_id_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destinations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "destinations_user_id_idx" ON "destinations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "destinations_trip_id_idx" ON "destinations" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "destinations_user_id_server_seq_idx" ON "destinations" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "destinations_trip_id_sort_key_idx" ON "destinations" USING btree ("trip_id","sort_key") WHERE "destinations"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "processed_mutations_user_id_mutation_id_key" ON "processed_mutations" USING btree ("user_id","mutation_id");--> statement-breakpoint
CREATE INDEX "processed_mutations_created_at_idx" ON "processed_mutations" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_days_trip_id_date_key" ON "trip_days" USING btree ("trip_id","date") WHERE "trip_days"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "trip_days_user_id_idx" ON "trip_days" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "trip_days_trip_id_idx" ON "trip_days" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "trip_days_user_id_server_seq_idx" ON "trip_days" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "trip_days_destination_id_idx" ON "trip_days" USING btree ("destination_id");--> statement-breakpoint
CREATE INDEX "trips_user_id_idx" ON "trips" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "trips_user_id_server_seq_idx" ON "trips" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "trips_user_id_end_date_idx" ON "trips" USING btree ("user_id","end_date") WHERE "trips"."deleted_at" IS NULL;