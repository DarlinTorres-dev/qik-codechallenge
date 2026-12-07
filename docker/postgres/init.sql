-- Executed by the postgres image only when the data volume is created for the first time.
-- The main database (POSTGRES_DB) is created by the image itself; here we add an
-- isolated database for the e2e test suite so tests never touch development data.
CREATE DATABASE qik_ledger_test;
