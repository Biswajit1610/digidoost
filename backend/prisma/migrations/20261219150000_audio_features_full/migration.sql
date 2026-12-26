-- Multi-date grouped reminders, multi-dose medicine tracking, Khata DUE/PAID ledger + attachments, WhatsApp templates, Subscriptions & Referrals

ALTER TABLE `users`
    ADD COLUMN `referral_code` VARCHAR(24) NULL,
    ADD COLUMN `referred_by_user_id` VARCHAR(36) NULL;

CREATE UNIQUE INDEX `users_referral_code_key` ON `users`(`referral_code`);
CREATE INDEX `users_referred_by_user_id_idx` ON `users`(`referred_by_user_id`);
ALTER TABLE `users`
    ADD CONSTRAINT `users_referred_by_user_id_fkey`
    FOREIGN KEY (`referred_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `reminders`
    ADD COLUMN `group_id` VARCHAR(36) NULL,
    ADD COLUMN `advance_label` VARCHAR(60) NULL;

CREATE INDEX `reminders_user_id_group_id_idx` ON `reminders`(`user_id`, `group_id`);

ALTER TABLE `routines`
    ADD COLUMN `dose_times` JSON NULL;

ALTER TABLE `routine_logs`
    ADD COLUMN `dose_time` VARCHAR(8) NOT NULL DEFAULT '',
    ADD UNIQUE INDEX `routine_logs_routine_id_log_date_dose_time_key`(`routine_id`, `log_date`, `dose_time`),
    DROP INDEX `routine_logs_routine_id_log_date_key`;

ALTER TABLE `transactions`
    ADD COLUMN `payment_status` ENUM('PAID', 'DUE') NOT NULL DEFAULT 'PAID',
    ADD COLUMN `settled_at` DATETIME(3) NULL,
    ADD COLUMN `attachment_id` VARCHAR(36) NULL;

CREATE INDEX `transactions_user_id_payment_status_idx` ON `transactions`(`user_id`, `payment_status`);
CREATE INDEX `transactions_attachment_id_idx` ON `transactions`(`attachment_id`);
ALTER TABLE `transactions`
    ADD CONSTRAINT `transactions_attachment_id_fkey`
    FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `whatsapp_templates` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `category` VARCHAR(40) NOT NULL DEFAULT 'CUSTOM',
    `body` TEXT NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `whatsapp_templates_user_id_category_idx`(`user_id`, `category`),
    PRIMARY KEY (`id`),
    CONSTRAINT `whatsapp_templates_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `user_subscriptions` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `plan` ENUM('TRIAL', 'BASIC_3Y', 'STANDARD_7Y', 'UNLIMITED_LIFETIME') NOT NULL DEFAULT 'TRIAL',
    `status` ENUM('ACTIVE', 'EXPIRED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `max_alarm_dates` INTEGER NOT NULL DEFAULT 2,
    `price_inr` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `trial_ends_at` DATETIME(3) NOT NULL,
    `paid_at` DATETIME(3) NULL,
    `expires_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `user_subscriptions_user_id_key`(`user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `user_subscriptions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `referral_commissions` (
    `id` VARCHAR(36) NOT NULL,
    `upline_user_id` VARCHAR(36) NOT NULL,
    `downline_user_id` VARCHAR(36) NOT NULL,
    `downline_plan` ENUM('TRIAL', 'BASIC_3Y', 'STANDARD_7Y', 'UNLIMITED_LIFETIME') NOT NULL,
    `plan_amount` DECIMAL(19, 4) NOT NULL,
    `commission_rate` DECIMAL(5, 2) NOT NULL,
    `commission_amount` DECIMAL(19, 4) NOT NULL,
    `status` ENUM('EARNED', 'FORFEITED_UPLINE_UNPAID') NOT NULL DEFAULT 'EARNED',
    `reason` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `referral_commissions_upline_user_id_created_at_idx`(`upline_user_id`, `created_at`),
    INDEX `referral_commissions_downline_user_id_idx`(`downline_user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `referral_commissions_upline_user_id_fkey` FOREIGN KEY (`upline_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `referral_commissions_downline_user_id_fkey` FOREIGN KEY (`downline_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
