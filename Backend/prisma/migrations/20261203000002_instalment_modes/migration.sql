-- Bank / Cash / Adjustment split of each sale or purchase instalment
CREATE TABLE `instalment_modes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `sale_id` INTEGER NULL,
    `purchase_id` INTEGER NULL,
    `installment_no` INTEGER NOT NULL,
    `mode` VARCHAR(16) NOT NULL,
    `checked` BOOLEAN NOT NULL DEFAULT false,
    `amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `comment` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `instalment_modes_sale_id_installment_no_mode_key`(`sale_id`, `installment_no`, `mode`),
    UNIQUE INDEX `instalment_modes_purchase_id_installment_no_mode_key`(`purchase_id`, `installment_no`, `mode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `instalment_modes` ADD CONSTRAINT `instalment_modes_sale_id_fkey` FOREIGN KEY (`sale_id`) REFERENCES `Sale`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `instalment_modes` ADD CONSTRAINT `instalment_modes_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `Purchase`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
