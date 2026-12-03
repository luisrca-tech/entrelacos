CREATE TABLE "receiving_destination_change" (
	"id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"account_id" text NOT NULL,
	"environment" "financial_environment" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text NOT NULL,
	"actor_user_id" text,
	"previous_version" integer,
	"destination_version" integer NOT NULL,
	"previous_masked_descriptor" text,
	"masked_descriptor" text NOT NULL,
	CONSTRAINT "receiving_destination_change_version_key" UNIQUE("site_id","account_id","environment","destination_version"),
	CONSTRAINT "receiving_destination_change_source_check" CHECK ("receiving_destination_change"."source" IN ('HOLDER_REQUEST','PROVIDER_RECONCILE')),
	CONSTRAINT "receiving_destination_change_actor_check" CHECK (("receiving_destination_change"."source" = 'HOLDER_REQUEST') = ("receiving_destination_change"."actor_user_id" IS NOT NULL)),
	CONSTRAINT "receiving_destination_change_version_check" CHECK ("receiving_destination_change"."destination_version" > 0 AND ("receiving_destination_change"."previous_version" IS NULL OR ("receiving_destination_change"."previous_version" > 0 AND "receiving_destination_change"."previous_version" < "receiving_destination_change"."destination_version"))),
	CONSTRAINT "receiving_destination_change_mask_check" CHECK (length("receiving_destination_change"."masked_descriptor") BETWEEN 1 AND 120 AND ("receiving_destination_change"."previous_masked_descriptor" IS NULL OR length("receiving_destination_change"."previous_masked_descriptor") <= 120))
);
--> statement-breakpoint
ALTER TABLE "receiving_destination_change" ADD CONSTRAINT "receiving_destination_change_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receiving_destination_change" ADD CONSTRAINT "receiving_destination_change_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receiving_destination_change" ADD CONSTRAINT "receiving_destination_change_account_fk" FOREIGN KEY ("site_id","account_id","environment") REFERENCES "public"."receiving_account"("site_id","id","environment") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "receiving_destination_change" ADD CONSTRAINT "receiving_destination_change_destination_fk" FOREIGN KEY ("site_id","account_id","environment","destination_version") REFERENCES "public"."receiving_destination"("site_id","account_id","environment","version") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE INDEX "receiving_destination_change_scope_idx" ON "receiving_destination_change" USING btree ("site_id","environment","created_at");