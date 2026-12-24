-- CreateEnum
CREATE TYPE "SalaryStatus" AS ENUM ('DRAFT', 'COMPLETED');

-- CreateTable
CREATE TABLE "salaries" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" "SalaryStatus" NOT NULL DEFAULT 'DRAFT',
    "employeeType" TEXT NOT NULL,
    "dailyRate" DECIMAL(12,2) NOT NULL,
    "rules" JSONB NOT NULL,
    "workedDays" INTEGER NOT NULL,
    "poyaDays" INTEGER NOT NULL,
    "extraPoyaDays" INTEGER NOT NULL,
    "sundayDays" INTEGER NOT NULL,
    "leaveDays" INTEGER NOT NULL,
    "mercantileDays" INTEGER NOT NULL,
    "companyHolidayDays" INTEGER NOT NULL,
    "deepCleaningDays" INTEGER NOT NULL,
    "nightShiftDays" INTEGER NOT NULL,
    "ot1Hours" DECIMAL(6,1) NOT NULL,
    "ot2Hours" DECIMAL(6,1) NOT NULL,
    "incentive" DECIMAL(12,2) NOT NULL,
    "allowance" DECIMAL(12,2) NOT NULL,
    "arrears" DECIMAL(12,2) NOT NULL,
    "bypart" DECIMAL(12,2) NOT NULL,
    "welfareDeduction" DECIMAL(12,2) NOT NULL,
    "advanceDeduction" DECIMAL(12,2) NOT NULL,
    "shanthaStoresDeduction" DECIMAL(12,2) NOT NULL,
    "singerDeduction" DECIMAL(12,2) NOT NULL,
    "grossPay" DECIMAL(14,2) NOT NULL,
    "epf" DECIMAL(14,2) NOT NULL,
    "totalEarnings" DECIMAL(14,2) NOT NULL,
    "totalDeductions" DECIMAL(14,2) NOT NULL,
    "netSalary" DECIMAL(14,2) NOT NULL,
    "epfEmployer" DECIMAL(14,2) NOT NULL,
    "etfEmployer" DECIMAL(14,2) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "salaries_period_status_idx" ON "salaries"("period", "status");

-- CreateIndex
CREATE UNIQUE INDEX "salaries_employeeId_period_key" ON "salaries"("employeeId", "period");

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
