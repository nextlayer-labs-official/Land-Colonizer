-- Part payments of purchase instalments
CREATE TABLE `purchase_installment_partials` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `purchase_id` INTEGER NOT NULL,
    `installment_no` INTEGER NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `date` DATETIME(3) NOT NULL,
    `payment_mode` VARCHAR(191) NULL,
    `details` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `purchase_installment_partials_purchase_id_installment_no_idx`(`purchase_id`, `installment_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `purchase_installment_partials` ADD CONSTRAINT `purchase_installment_partials_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `Purchase`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
