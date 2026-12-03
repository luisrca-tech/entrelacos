CREATE TABLE "receiving_bank_account_change" (
	"id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"account_id" text NOT NULL,
	"environment" "financial_environment" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text NOT NULL,
	"outcome" text NOT NULL,
	"actor_user_id" text,
	"bank_code" text,
	"account_last_digits" text,
	"previous_version" integer,
	"destination_version" integer,
	"previous_masked_descriptor" text,
	"masked_descriptor" text,
	"provider_status" integer,
	"error_code" text,
	CONSTRAINT "receiving_bank_account_change_source_check" CHECK ("receiving_bank_account_change"."source" IN ('HOLDER_REQUEST','PROVIDER_RECONCILE')),
	CONSTRAINT "receiving_bank_account_change_outcome_check" CHECK ("receiving_bank_account_change"."outcome" IN ('CHANGED','RECONCILED','CONFIRMING','REJECTED','BLOCKED','DENIED','PLATFORM_ERROR','UNAVAILABLE')),
	CONSTRAINT "receiving_bank_account_change_actor_check" CHECK (("receiving_bank_account_change"."source" = 'HOLDER_REQUEST') = ("receiving_bank_account_change"."actor_user_id" IS NOT NULL) AND ("receiving_bank_account_change"."source" = 'HOLDER_REQUEST' OR "receiving_bank_account_change"."outcome" = 'RECONCILED')),
	CONSTRAINT "receiving_bank_account_change_version_check" CHECK (("receiving_bank_account_change"."outcome" IN ('CHANGED','RECONCILED')) = ("receiving_bank_account_change"."destination_version" IS NOT NULL AND "receiving_bank_account_change"."masked_descriptor" IS NOT NULL) AND ("receiving_bank_account_change"."destination_version" IS NULL OR "receiving_bank_account_change"."destination_version" > 0) AND ("receiving_bank_account_change"."previous_version" IS NULL OR "receiving_bank_account_change"."previous_version" > 0) AND ("receiving_bank_account_change"."destination_version" IS NULL OR "receiving_bank_account_change"."previous_version" IS NULL OR "receiving_bank_account_change"."previous_version" < "receiving_bank_account_change"."destination_version")),
	CONSTRAINT "receiving_bank_account_change_digits_check" CHECK (("receiving_bank_account_change"."bank_code" IS NULL OR "receiving_bank_account_change"."bank_code" ~ '^[0-9]{3}$') AND ("receiving_bank_account_change"."account_last_digits" IS NULL OR "receiving_bank_account_change"."account_last_digits" ~ '^[0-9]{2}$')),
	CONSTRAINT "receiving_bank_account_change_mask_check" CHECK (("receiving_bank_account_change"."masked_descriptor" IS NULL OR length("receiving_bank_account_change"."masked_descriptor") BETWEEN 1 AND 120) AND ("receiving_bank_account_change"."previous_masked_descriptor" IS NULL OR length("receiving_bank_account_change"."previous_masked_descriptor") <= 120)),
	CONSTRAINT "receiving_bank_account_change_error_check" CHECK (("receiving_bank_account_change"."error_code" IS NULL OR "receiving_bank_account_change"."error_code" ~ '^[A-Z0-9_]{1,64}$') AND ("receiving_bank_account_change"."provider_status" IS NULL OR "receiving_bank_account_change"."provider_status" BETWEEN 100 AND 599))
);
--> statement-breakpoint
ALTER TABLE "receiving_bank_account_change" ADD CONSTRAINT "receiving_bank_account_change_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receiving_bank_account_change" ADD CONSTRAINT "receiving_bank_account_change_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receiving_bank_account_change" ADD CONSTRAINT "receiving_bank_account_change_account_fk" FOREIGN KEY ("site_id","account_id","environment") REFERENCES "public"."receiving_account"("site_id","id","environment") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "receiving_bank_account_change" ADD CONSTRAINT "receiving_bank_account_change_destination_fk" FOREIGN KEY ("site_id","account_id","environment","destination_version") REFERENCES "public"."receiving_destination"("site_id","account_id","environment","version") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE INDEX "receiving_bank_account_change_scope_idx" ON "receiving_bank_account_change" USING btree ("site_id","environment","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "receiving_bank_account_change_version_idx" ON "receiving_bank_account_change" USING btree ("site_id","account_id","environment","destination_version") WHERE "receiving_bank_account_change"."destination_version" IS NOT NULL;