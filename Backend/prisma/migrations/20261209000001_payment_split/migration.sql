-- NLL-106: Bank / Cash / Adjustment split recorded with each payment.
-- Additive only: new columns default to 0 (= not classified), existing rows and columns are untouched.

ALTER TABLE `Sale`
  ADD COLUMN `advance_bank`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `advance_cash`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `advance_adjustment` DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE `Purchase`
  ADD COLUMN `advance_bank`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `advance_cash`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `advance_adjustment` DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE `SaleBooking`
  ADD COLUMN `bank_amount`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `cash_amount`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `adjustment_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE `installment_partials`
  ADD COLUMN `bank_amount`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `cash_amount`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `adjustment_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE `purchase_installment_partials`
  ADD COLUMN `bank_amount`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `cash_amount`       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `adjustment_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0;
