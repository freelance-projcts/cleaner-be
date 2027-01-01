-- Late deduction takes Shantha Stores' place on salaries.
ALTER TABLE "salaries" ADD COLUMN "lateDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Shantha Stores is no longer used. Keep the column for now (so a deployment
-- still running the old code keeps working) but default it to 0 so new saves,
-- which no longer send it, can insert rows. Drop it in a later migration.
ALTER TABLE "salaries" ALTER COLUMN "shanthaStoresDeduction" SET DEFAULT 0;
