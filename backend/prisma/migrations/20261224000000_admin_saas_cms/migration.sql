-- Separate Admin Backoffice, Dynamic SaaS Subscription Plans, Manual UPI/Gateway Payments, Coupons, Referral Payouts, Live Viewer CMS, Broadcasts & Audit Logs

ALTER TABLE `user_subscriptions`
    ADD COLUMN `plan_code` VARCHAR(48) NOT NULL DEFAULT 'TRIAL',
    ADD COLUMN `custom_overrides` JSON NULL,
    ADD COLUMN `admin_notes` TEXT NULL;

CREATE INDEX `user_subscriptions_plan_code_idx` ON `user_subscriptions`(`plan_code`);

ALTER TABLE `referral_commissions`
    ADD COLUMN `plan_code` VARCHAR(48) NULL,
    ADD COLUMN `payout_status` ENUM('PENDING', 'PAID') NOT NULL DEFAULT 'PENDING',
    ADD COLUMN `payout_reference` VARCHAR(120) NULL,
    ADD COLUMN `paid_out_at` DATETIME(3) NULL;

CREATE INDEX `referral_commissions_payout_status_idx` ON `referral_commissions`(`payout_status`);

CREATE TABLE `admin_users` (
    `id` VARCHAR(36) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `display_name` VARCHAR(120) NOT NULL,
    `role` ENUM('SUPER_ADMIN', 'OPS_MANAGER', 'SUPPORT') NOT NULL DEFAULT 'SUPER_ADMIN',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `admin_users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `subscription_plans` (
    `id` VARCHAR(36) NOT NULL,
    `code` VARCHAR(48) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `tagline` VARCHAR(200) NULL,
    `price_inr` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `duration_months` INTEGER NULL,
    `is_lifetime` BOOLEAN NOT NULL DEFAULT false,
    `is_trial` BOOLEAN NOT NULL DEFAULT false,
    `is_popular` BOOLEAN NOT NULL DEFAULT false,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `max_alarm_dates` INTEGER NOT NULL DEFAULT 2,
    `max_family_profiles` INTEGER NOT NULL DEFAULT 5,
    `max_share_members` INTEGER NOT NULL DEFAULT 3,
    `max_receipts` INTEGER NOT NULL DEFAULT 50,
    `commission_rate_pct` DECIMAL(5, 2) NOT NULL DEFAULT 15.00,
    `features` JSON NOT NULL,
    `highlights` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscription_plans_code_key`(`code`),
    INDEX `subscription_plans_is_active_sort_order_idx`(`is_active`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `subscription_payments` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `plan_code` VARCHAR(48) NOT NULL,
    `plan_name` VARCHAR(120) NOT NULL,
    `original_amount` DECIMAL(19, 4) NOT NULL,
    `discount_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `final_amount` DECIMAL(19, 4) NOT NULL,
    `coupon_code` VARCHAR(40) NULL,
    `payment_method` VARCHAR(40) NOT NULL DEFAULT 'UPI',
    `utr_reference` VARCHAR(120) NULL,
    `attachment_id` VARCHAR(36) NULL,
    `invoice_number` VARCHAR(64) NULL,
    `status` ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'REFUNDED') NOT NULL DEFAULT 'PENDING_APPROVAL',
    `reviewed_by_admin_id` VARCHAR(36) NULL,
    `review_note` VARCHAR(500) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscription_payments_invoice_number_key`(`invoice_number`),
    INDEX `subscription_payments_user_id_status_idx`(`user_id`, `status`),
    INDEX `subscription_payments_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `subscription_payments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `subscription_payments_reviewed_by_admin_id_fkey` FOREIGN KEY (`reviewed_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `coupons` (
    `id` VARCHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `description` VARCHAR(255) NULL,
    `discount_type` ENUM('PERCENT', 'FLAT') NOT NULL DEFAULT 'PERCENT',
    `discount_value` DECIMAL(19, 4) NOT NULL,
    `max_uses` INTEGER NULL,
    `used_count` INTEGER NOT NULL DEFAULT 0,
    `applicable_plans` JSON NULL,
    `expires_at` DATETIME(3) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `coupons_code_key`(`code`),
    INDEX `coupons_is_active_expires_at_idx`(`is_active`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `site_settings` (
    `id` VARCHAR(32) NOT NULL DEFAULT 'default',
    `app_name` VARCHAR(80) NOT NULL DEFAULT 'Digidoost',
    `app_badge` VARCHAR(80) NOT NULL DEFAULT 'Digidoost App',
    `tagline` VARCHAR(240) NOT NULL DEFAULT 'Your All-Day AI Friend & Personal Assistant Web App',
    `footer_text` VARCHAR(240) NOT NULL DEFAULT 'Mobile PWA & Desktop Web App',
    `primary_color` VARCHAR(24) NOT NULL DEFAULT '#4f46e5',
    `secondary_color` VARCHAR(24) NOT NULL DEFAULT '#0d9488',
    `default_locale` VARCHAR(10) NOT NULL DEFAULT 'en',
    `default_theme` VARCHAR(16) NOT NULL DEFAULT 'light',
    `support_email` VARCHAR(255) NULL,
    `support_phone` VARCHAR(32) NULL,
    `support_whatsapp` VARCHAR(32) NULL,
    `upi_id` VARCHAR(120) NOT NULL DEFAULT 'digidoost@upi',
    `upi_payee_name` VARCHAR(120) NOT NULL DEFAULT 'Digidoost',
    `qr_note` VARCHAR(500) NULL,
    `grace_period_days` INTEGER NOT NULL DEFAULT 7,
    `global_commission_rate_pct` DECIMAL(5, 2) NOT NULL DEFAULT 15.00,
    `allow_direct_self_upgrade` BOOLEAN NOT NULL DEFAULT false,
    `maintenance_mode` BOOLEAN NOT NULL DEFAULT false,
    `maintenance_message` VARCHAR(500) NULL,
    `nav_config` JSON NULL,
    `ui_text_overrides` JSON NULL,
    `starter_categories` JSON NULL,
    `preset_whatsapp_templates` JSON NULL,
    `dashboard_quick_chips` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `broadcast_announcements` (
    `id` VARCHAR(36) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `message` TEXT NOT NULL,
    `variant` VARCHAR(24) NOT NULL DEFAULT 'info',
    `target_audience` ENUM('ALL', 'TRIAL', 'PAID', 'EXPIRED') NOT NULL DEFAULT 'ALL',
    `cta_label` VARCHAR(60) NULL,
    `cta_url` VARCHAR(300) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `starts_at` DATETIME(3) NULL,
    `ends_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `broadcast_announcements_is_active_target_audience_idx`(`is_active`, `target_audience`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `admin_audit_logs` (
    `id` VARCHAR(36) NOT NULL,
    `admin_user_id` VARCHAR(36) NULL,
    `admin_email` VARCHAR(255) NOT NULL,
    `action` VARCHAR(80) NOT NULL,
    `target_type` VARCHAR(60) NOT NULL,
    `target_id` VARCHAR(64) NULL,
    `summary` VARCHAR(500) NOT NULL,
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `admin_audit_logs_created_at_idx`(`created_at`),
    INDEX `admin_audit_logs_target_type_target_id_idx`(`target_type`, `target_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `admin_audit_logs_admin_user_id_fkey` FOREIGN KEY (`admin_user_id`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
