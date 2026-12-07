import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTransactions1796612898105 implements MigrationInterface {
  name = 'CreateTransactions1796612898105';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."transaction_type" AS ENUM('CREDIT', 'DEBIT')`);
    await queryRunner.query(
      `CREATE TABLE "transactions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "account_id" uuid NOT NULL, "type" "public"."transaction_type" NOT NULL, "amount" bigint NOT NULL, "balance_after" bigint NOT NULL, "description" character varying(140), "idempotency_key" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(), CONSTRAINT "UQ_transactions_account_idempotency_key" UNIQUE ("account_id", "idempotency_key"), CONSTRAINT "CK_transactions_idempotency_key_length" CHECK ("idempotency_key" IS NULL OR char_length("idempotency_key") BETWEEN 8 AND 64), CONSTRAINT "CK_transactions_description_not_blank" CHECK ("description" IS NULL OR "description" ~ '\\S'), CONSTRAINT "CK_transactions_balance_after_non_negative" CHECK ("balance_after" >= 0), CONSTRAINT "CK_transactions_amount_positive" CHECK ("amount" > 0), CONSTRAINT "PK_a219afd8dd77ed80f5a862f1db9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD CONSTRAINT "FK_transactions_account_id" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // --- Hand-written part: what TypeORM's schema generator cannot express. ---

    // Newest-first listing and date filters of one account: (account, created_at DESC, id DESC).
    // It matches the ORDER BY of the query exactly, so PostgreSQL reads it without sorting.
    await queryRunner.query(
      `CREATE INDEX "IDX_transactions_account_created_id" ON "transactions" ("account_id", "created_at" DESC, "id" DESC)`,
    );

    // Append-only ledger, enforced by PostgreSQL itself: no application, script or manual SQL
    // statement can edit or delete an entry. Corrections are new entries (a compensating credit
    // or debit). TRUNCATE is not row-level and stays available for test database resets.
    await queryRunner.query(
      `CREATE FUNCTION "transactions_forbid_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         RAISE EXCEPTION 'The ledger is append-only: % on transactions is not allowed', TG_OP
           USING ERRCODE = 'restrict_violation';
       END;
       $$`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "trg_transactions_append_only" BEFORE UPDATE OR DELETE ON "transactions" FOR EACH ROW EXECUTE FUNCTION "transactions_forbid_mutation"()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "trg_transactions_append_only" ON "transactions"`);
    await queryRunner.query(`DROP FUNCTION "transactions_forbid_mutation"()`);
    await queryRunner.query(`DROP INDEX "public"."IDX_transactions_account_created_id"`);
    await queryRunner.query(
      `ALTER TABLE "transactions" DROP CONSTRAINT "FK_transactions_account_id"`,
    );
    await queryRunner.query(`DROP TABLE "transactions"`);
    await queryRunner.query(`DROP TYPE "public"."transaction_type"`);
  }
}
