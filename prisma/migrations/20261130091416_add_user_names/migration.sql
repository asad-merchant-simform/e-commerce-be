-- Add first/last name to User. Existing rows are backfilled (firstName from userName, lastName empty)
-- and can be corrected by re-running the seed with SEED_USER_FIRST_NAME / SEED_USER_LAST_NAME.
ALTER TABLE "User" ADD COLUMN "firstName" TEXT,
ADD COLUMN "lastName" TEXT;

UPDATE "User" SET "firstName" = "userName", "lastName" = '';

ALTER TABLE "User" ALTER COLUMN "firstName" SET NOT NULL,
ALTER COLUMN "lastName" SET NOT NULL;
