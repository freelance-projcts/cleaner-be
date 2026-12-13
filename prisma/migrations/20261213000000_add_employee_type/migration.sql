-- AlterTable
ALTER TABLE "employees" ADD COLUMN "employeeType" TEXT;

-- CreateIndex
CREATE INDEX "employees_employeeType_idx" ON "employees"("employeeType");
