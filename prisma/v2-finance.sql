-- V2 review script. Run against a disposable local copy only.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "monthly_contribution"::numeric <> round("monthly_contribution"::numeric, 2) OR
      "special_contribution"::numeric <> round("special_contribution"::numeric, 2) OR
      "balance"::numeric <> round("balance"::numeric, 2) OR
      "special_balance"::numeric <> round("special_balance"::numeric, 2) OR
      "total_contributions"::numeric <> round("total_contributions"::numeric, 2) OR
      "loan_balance"::numeric <> round("loan_balance"::numeric, 2) OR
      "loan_principal"::numeric <> round("loan_principal"::numeric, 2) OR
      "commodity_principal"::numeric <> round("commodity_principal"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in users before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "savings_change_requests" WHERE "previous_thrift"::numeric <> round("previous_thrift"::numeric, 2) OR
      "previous_special"::numeric <> round("previous_special"::numeric, 2) OR
      "requested_thrift"::numeric <> round("requested_thrift"::numeric, 2) OR
      "requested_special"::numeric <> round("requested_special"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in savings_change_requests before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" WHERE "amount"::numeric <> round("amount"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in payments before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "vouchers" WHERE "monthly_deduction"::numeric <> round("monthly_deduction"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in vouchers before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "withdrawals" WHERE "requested_amount"::numeric <> round("requested_amount"::numeric, 2) OR
      "approved_amount"::numeric <> round("approved_amount"::numeric, 2) OR
      "max_allowed_at_request"::numeric <> round("max_allowed_at_request"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in withdrawals before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "loans" WHERE "amount"::numeric <> round("amount"::numeric, 2) OR
      "monthly_payment"::numeric <> round("monthly_payment"::numeric, 2) OR
      "total_repayable"::numeric <> round("total_repayable"::numeric, 2) OR
      "balance"::numeric <> round("balance"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in loans before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "payroll_lines" WHERE "expected_amount"::numeric <> round("expected_amount"::numeric, 2) OR
      "actual_amount"::numeric <> round("actual_amount"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in payroll_lines before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "commodity_requests" WHERE "preferred_budget"::numeric <> round("preferred_budget"::numeric, 2) OR
      "admin_quoted_price"::numeric <> round("admin_quoted_price"::numeric, 2) OR
      "admin_monthly_repayment"::numeric <> round("admin_monthly_repayment"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in commodity_requests before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "commodity_repayments" WHERE "amount"::numeric <> round("amount"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in commodity_repayments before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "repayments" WHERE "amount"::numeric <> round("amount"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in repayments before conversion';
  END IF;
  IF EXISTS (SELECT 1 FROM "transactions" WHERE "amount"::numeric <> round("amount"::numeric, 2)) THEN
    RAISE EXCEPTION 'Review sub-kobo amounts in transactions before conversion';
  END IF;
END $$;

-- AlterEnum
ALTER TYPE "LoanStatus" ADD VALUE 'AWAITING_DISBURSEMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TransactionType" ADD VALUE 'SPECIAL_SAVINGS';
ALTER TYPE "TransactionType" ADD VALUE 'MONTHLY_FEE';
ALTER TYPE "TransactionType" ADD VALUE 'COMMODITY_REPAYMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PayrollLineType" ADD VALUE 'SPECIAL_SAVINGS';
ALTER TYPE "PayrollLineType" ADD VALUE 'MONTHLY_FEE';
ALTER TYPE "PayrollLineType" ADD VALUE 'FORM_FEE';
ALTER TYPE "PayrollLineType" ADD VALUE 'COMMODITY_REPAYMENT';

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "monthly_contribution" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "special_contribution" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "balance" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "special_balance" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "total_contributions" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "loan_balance" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "loan_principal" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "commodity_principal" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "savings_change_requests" ALTER COLUMN "previous_thrift" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "previous_special" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "requested_thrift" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "requested_special" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "payments" ALTER COLUMN "amount" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "vouchers" ALTER COLUMN "monthly_deduction" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "withdrawals" ALTER COLUMN "requested_amount" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "approved_amount" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "max_allowed_at_request" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "loans" ADD COLUMN     "disbursed_at" TIMESTAMP(3),
ADD COLUMN     "disbursed_by" TEXT,
ADD COLUMN     "disbursement_reference" TEXT,
ALTER COLUMN "amount" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "monthly_payment" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "total_repayable" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "balance" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "payroll_lines" ADD COLUMN     "commodity_request_id" TEXT,
ALTER COLUMN "expected_amount" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "actual_amount" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "commodity_requests" ALTER COLUMN "preferred_budget" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "admin_quoted_price" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "admin_monthly_repayment" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "commodity_repayments" ADD COLUMN     "payroll_line_id" TEXT,
ALTER COLUMN "amount" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "repayments" ADD COLUMN     "payment_id" TEXT,
ADD COLUMN     "payroll_line_id" TEXT,
ALTER COLUMN "amount" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "transactions" ALTER COLUMN "amount" SET DATA TYPE DECIMAL(14,2);

-- CreateIndex
CREATE UNIQUE INDEX "loans_disbursement_reference_key" ON "loans"("disbursement_reference");

-- CreateIndex
CREATE UNIQUE INDEX "commodity_repayments_payroll_line_id_key" ON "commodity_repayments"("payroll_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "repayments_payment_id_key" ON "repayments"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "repayments_payroll_line_id_key" ON "repayments"("payroll_line_id");

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_commodity_request_id_fkey" FOREIGN KEY ("commodity_request_id") REFERENCES "commodity_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


COMMIT;
