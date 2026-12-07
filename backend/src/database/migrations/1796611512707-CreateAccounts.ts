import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAccounts1796611512707 implements MigrationInterface {
  name = 'CreateAccounts1796611512707';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."account_type" AS ENUM('SAVINGS', 'CHECKING')`);
    await queryRunner.query(`CREATE TYPE "public"."account_status" AS ENUM('ACTIVE', 'CLOSED')`);
    await queryRunner.query(
      `CREATE TABLE "accounts" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "account_number" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, "type" "public"."account_type" NOT NULL, "currency" character(3) NOT NULL, "balance" bigint NOT NULL DEFAULT '0', "status" "public"."account_status" NOT NULL DEFAULT 'ACTIVE', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_accounts_account_number" UNIQUE ("account_number"), CONSTRAINT "CK_accounts_name_not_blank" CHECK ("name" ~ '\\S'), CONSTRAINT "CK_accounts_account_number_format" CHECK ("account_number" ~ '^[1-9][0-9]{11}$'), CONSTRAINT "CK_accounts_currency_supported" CHECK ("currency" IN ('DOP', 'USD')), CONSTRAINT "CK_accounts_balance_non_negative" CHECK ("balance" >= 0), CONSTRAINT "PK_5a7a02c20412299d198e097a8fe" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_accounts_user_id" ON "accounts"  ("user_id") `);
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD CONSTRAINT "FK_accounts_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" DROP CONSTRAINT "FK_accounts_user_id"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_accounts_user_id"`);
    await queryRunner.query(`DROP TABLE "accounts"`);
    await queryRunner.query(`DROP TYPE "public"."account_status"`);
    await queryRunner.query(`DROP TYPE "public"."account_type"`);
  }
}
