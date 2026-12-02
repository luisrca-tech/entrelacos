CREATE TABLE "gift_card_settlement" (
	"id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"account_id" text NOT NULL,
	"environment" "financial_environment" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" text NOT NULL,
	"charge_reference" text NOT NULL,
	"recipient_reference" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"expected_release_on" date NOT NULL,
	"state" text DEFAULT 'SCHEDULED' NOT NULL,
	"installments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"released_on" date,
	"anticipation_fee_cents" integer,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_check_at" timestamp with time zone,
	"lease_owner" text,
	"lease_expires_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"last_error_code" text,
	"error_since" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_card_settlement_payment_key" UNIQUE("payment_id"),
	CONSTRAINT "gift_card_settlement_state_check" CHECK ("gift_card_settlement"."state" IN ('SCHEDULED','ANTICIPATED','NOT_ANTICIPATED','RELEASED')),
	CONSTRAINT "gift_card_settlement_released_check" CHECK (("gift_card_settlement"."state" = 'RELEASED') = ("gift_card_settlement"."released_on" IS NOT NULL)),
	CONSTRAINT "gift_card_settlement_final_check" CHECK ("gift_card_settlement"."state" <> 'RELEASED' OR "gift_card_settlement"."next_check_at" IS NULL),
	CONSTRAINT "gift_card_settlement_reference_check" CHECK (length(trim("gift_card_settlement"."charge_reference")) > 0 AND length(trim("gift_card_settlement"."recipient_reference")) > 0),
	CONSTRAINT "gift_card_settlement_installments_check" CHECK (jsonb_typeof("gift_card_settlement"."installments") = 'array' AND octet_length("gift_card_settlement"."installments"::text) <= 8192),
	CONSTRAINT "gift_card_settlement_amounts_check" CHECK ("gift_card_settlement"."attempts" >= 0 AND ("gift_card_settlement"."anticipation_fee_cents" IS NULL OR "gift_card_settlement"."anticipation_fee_cents" >= 0)),
	CONSTRAINT "gift_card_settlement_lease_check" CHECK (num_nonnulls("gift_card_settlement"."lease_owner", "gift_card_settlement"."lease_expires_at") IN (0, 2)),
	CONSTRAINT "gift_card_settlement_error_check" CHECK ("gift_card_settlement"."last_error_code" IS NULL OR "gift_card_settlement"."last_error_code" ~ '^[A-Z0-9_]{1,64}$')
);
--> statement-breakpoint
CREATE TABLE "receiving_anticipation_check" (
	"account_id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"environment" "financial_environment" NOT NULL,
	"recipient_reference" text NOT NULL,
	"state" text DEFAULT 'UNVERIFIED' NOT NULL,
	"reapply_allowed" boolean DEFAULT false NOT NULL,
	"observed" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_check_at" timestamp with time zone,
	"lease_owner" text,
	"lease_expires_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"last_error_code" text,
	CONSTRAINT "receiving_anticipation_check_state_check" CHECK ("receiving_anticipation_check"."state" IN ('UNVERIFIED','CONFIRMED','MISMATCH')),
	CONSTRAINT "receiving_anticipation_check_reference_check" CHECK (length(trim("receiving_anticipation_check"."recipient_reference")) > 0),
	CONSTRAINT "receiving_anticipation_check_observed_check" CHECK ("receiving_anticipation_check"."observed" IS NULL OR (jsonb_typeof("receiving_anticipation_check"."observed") = 'object' AND octet_length("receiving_anticipation_check"."observed"::text) <= 1024)),
	CONSTRAINT "receiving_anticipation_check_attempts_check" CHECK ("receiving_anticipation_check"."attempts" >= 0),
	CONSTRAINT "receiving_anticipation_check_lease_check" CHECK (num_nonnulls("receiving_anticipation_check"."lease_owner", "receiving_anticipation_check"."lease_expires_at") IN (0, 2)),
	CONSTRAINT "receiving_anticipation_check_error_check" CHECK ("receiving_anticipation_check"."last_error_code" IS NULL OR "receiving_anticipation_check"."last_error_code" ~ '^[A-Z0-9_]{1,64}$')
);
--> statement-breakpoint
ALTER TABLE "gift_card_settlement" ADD CONSTRAINT "gift_card_settlement_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_card_settlement" ADD CONSTRAINT "gift_card_settlement_account_fk" FOREIGN KEY ("site_id","account_id","environment") REFERENCES "public"."receiving_account"("site_id","id","environment") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "gift_card_settlement" ADD CONSTRAINT "gift_card_settlement_payment_fk" FOREIGN KEY ("site_id","account_id","environment","payment_id") REFERENCES "public"."gift_payment_record"("site_id","account_id","environment","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "receiving_anticipation_check" ADD CONSTRAINT "receiving_anticipation_check_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receiving_anticipation_check" ADD CONSTRAINT "receiving_anticipation_check_account_fk" FOREIGN KEY ("site_id","account_id","environment") REFERENCES "public"."receiving_account"("site_id","id","environment") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE INDEX "gift_card_settlement_due_idx" ON "gift_card_settlement" USING btree ("next_check_at") WHERE "gift_card_settlement"."next_check_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "receiving_anticipation_check_due_idx" ON "receiving_anticipation_check" USING btree ("next_check_at") WHERE "receiving_anticipation_check"."next_check_at" IS NOT NULL;--> statement-breakpoint
-- Live-only backfill. Every Pagar.me card payment already credited to the
-- couple gets a SCHEDULED release check due now; its expected release date
-- is the São Paulo capture date + 2 business days (Mon-Fri, no holidays).
INSERT INTO "gift_card_settlement" ("id", "site_id", "account_id", "environment", "payment_id", "charge_reference",
	"recipient_reference", "captured_at", "expected_release_on", "next_check_at")
SELECT gen_random_uuid()::text, p."site_id", p."account_id", p."environment", p."id", p."provider_payment_reference",
	p."split_provider_reference", p."observed_at",
	(SELECT d::date FROM generate_series(
			((p."observed_at" AT TIME ZONE 'America/Sao_Paulo')::date + 1)::timestamp,
			((p."observed_at" AT TIME ZONE 'America/Sao_Paulo')::date + 7)::timestamp,
			interval '1 day') AS d
		WHERE extract(isodow FROM d) < 6 ORDER BY d OFFSET 1 LIMIT 1),
	now()
FROM "gift_payment_record" p
JOIN "gift_order" o ON o."site_id" = p."site_id" AND o."account_id" = p."account_id"
	AND o."environment" = p."environment" AND o."id" = p."order_id"
JOIN "gift_quote_record" q ON q."site_id" = o."site_id" AND q."account_id" = o."account_id"
	AND q."environment" = o."environment" AND q."id" = o."quote_id"
JOIN "receiving_account" a ON a."site_id" = p."site_id" AND a."id" = p."account_id"
	AND a."environment" = p."environment"
WHERE p."environment" = 'live' AND a."provider" = 'PAGARME' AND q."method" = 'CREDIT_CARD'
	AND p."verification_status" = 'VERIFIED' AND p."provider_status" = 'RECEIVED'
	AND p."observed_at" IS NOT NULL AND p."anticipation_cents" IS NOT NULL
	AND p."recipient_net_cents" IS NOT NULL
	AND p."split_provider_reference" IS NOT NULL AND length(trim(p."split_provider_reference")) > 0
	AND EXISTS (SELECT 1 FROM "financial_ledger_entry" l
		WHERE l."site_id" = p."site_id" AND l."account_id" = p."account_id" AND l."environment" = p."environment"
			AND l."payment_id" = p."id" AND l."kind" = 'GIFT_RECEIVED' AND l."direction" = 'CREDIT')
ON CONFLICT ("payment_id") DO NOTHING;--> statement-breakpoint
-- Every active current Pagar.me account gets its anticipation settings read now.
INSERT INTO "receiving_anticipation_check" ("account_id", "site_id", "environment", "recipient_reference", "next_check_at")
SELECT a."id", a."site_id", a."environment", a."recipient_reference", now()
FROM "receiving_account" a
WHERE a."environment" = 'live' AND a."provider" = 'PAGARME' AND a."provider_account_state" = 'APPROVED'
	AND a."is_current" = true AND a."recipient_reference" IS NOT NULL
ON CONFLICT ("account_id") DO NOTHING;
