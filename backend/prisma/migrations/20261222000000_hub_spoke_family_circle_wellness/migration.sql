-- Hub-and-Spoke Architecture: Progressive Disclosure, Circle CRM, Family & Care, Zero-UI Mode, Role-Based Sharing, Encrypted Health Vault, and Wellness/Stress Tracking

ALTER TABLE `user_preferences`
    ADD COLUMN `enabled_modules` JSON NULL;

ALTER TABLE `contacts`
    ADD COLUMN `circle_group` VARCHAR(32) NOT NULL DEFAULT 'FRIEND',
    ADD COLUMN `birthday` VARCHAR(10) NULL,
    ADD COLUMN `anniversary` VARCHAR(10) NULL,
    ADD COLUMN `contact_frequency_days` INTEGER NOT NULL DEFAULT 30,
    ADD COLUMN `last_contacted_at` DATETIME(3) NULL;

CREATE TABLE `family_care_profiles` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `role_type` ENUM('ELDER', 'PARENT', 'CHILD', 'SPOUSE') NOT NULL DEFAULT 'ELDER',
    `age_group` VARCHAR(40) NULL,
    `phone` VARCHAR(32) NULL,
    `whatsapp_number` VARCHAR(32) NULL,
    `emergency_sos_phone` VARCHAR(32) NULL,
    `is_sos_primary` BOOLEAN NOT NULL DEFAULT false,
    `school_or_clinic` VARCHAR(160) NULL,
    `allergies_or_notes` TEXT NULL,
    `zero_ui_token` VARCHAR(64) NOT NULL,
    `zero_ui_enabled` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `family_care_profiles_zero_ui_token_key`(`zero_ui_token`),
    INDEX `family_care_profiles_user_id_role_type_idx`(`user_id`, `role_type`),
    PRIMARY KEY (`id`),
    CONSTRAINT `family_care_profiles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `family_care_items` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `profile_id` VARCHAR(36) NULL,
    `item_type` ENUM('MEDICATION', 'DOCTOR_VISIT', 'VACCINATION', 'SCHOOL', 'TASK', 'GROCERY') NOT NULL DEFAULT 'TASK',
    `title` VARCHAR(200) NOT NULL,
    `schedule_time` VARCHAR(8) NULL,
    `due_date` DATETIME(3) NULL,
    `assigned_to_name` VARCHAR(120) NULL,
    `assigned_member_id` VARCHAR(36) NULL,
    `visibility_scope` ENUM('CAREGIVER_ONLY', 'SHARED_ALL') NOT NULL DEFAULT 'CAREGIVER_ONLY',
    `status` VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    `last_taken_at` DATETIME(3) NULL,
    `last_tap_channel` VARCHAR(32) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `family_care_items_user_id_item_type_status_idx`(`user_id`, `item_type`, `status`),
    INDEX `family_care_items_profile_id_idx`(`profile_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `family_care_items_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `family_care_items_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `family_care_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `family_share_members` (
    `id` VARCHAR(36) NOT NULL,
    `owner_user_id` VARCHAR(36) NOT NULL,
    `member_user_id` VARCHAR(36) NULL,
    `member_email` VARCHAR(255) NOT NULL,
    `member_name` VARCHAR(120) NOT NULL,
    `role` ENUM('CAREGIVER', 'SPOUSE', 'DEPENDENT', 'CHILD') NOT NULL DEFAULT 'SPOUSE',
    `can_view_medical` BOOLEAN NOT NULL DEFAULT false,
    `can_view_tasks` BOOLEAN NOT NULL DEFAULT true,
    `invite_status` VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `family_share_members_owner_user_id_member_email_key`(`owner_user_id`, `member_email`),
    INDEX `family_share_members_member_user_id_idx`(`member_user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `family_share_members_owner_user_id_fkey` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `family_share_members_member_user_id_fkey` FOREIGN KEY (`member_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `health_vault_entries` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `profile_id` VARCHAR(36) NULL,
    `title` VARCHAR(180) NOT NULL,
    `record_type` ENUM('PRESCRIPTION', 'LAB_REPORT', 'VACCINE_CERT', 'EMERGENCY_NOTE') NOT NULL DEFAULT 'PRESCRIPTION',
    `encrypted_payload` TEXT NOT NULL,
    `summary_hint` VARCHAR(160) NULL,
    `attachment_id` VARCHAR(36) NULL,
    `recorded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `health_vault_entries_user_id_record_type_idx`(`user_id`, `record_type`),
    PRIMARY KEY (`id`),
    CONSTRAINT `health_vault_entries_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `health_vault_entries_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `family_care_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `wellness_daily_logs` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `log_date` VARCHAR(10) NOT NULL,
    `steps_count` INTEGER NOT NULL DEFAULT 0,
    `water_glasses` INTEGER NOT NULL DEFAULT 0,
    `workout_minutes` INTEGER NOT NULL DEFAULT 0,
    `workout_type` VARCHAR(80) NULL,
    `sleep_hours` DECIMAL(4, 1) NOT NULL DEFAULT 0,
    `work_hours` DECIMAL(4, 1) NOT NULL DEFAULT 0,
    `stress_level` INTEGER NOT NULL DEFAULT 2,
    `notes` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `wellness_daily_logs_user_id_log_date_key`(`user_id`, `log_date`),
    INDEX `wellness_daily_logs_user_id_log_date_idx`(`user_id`, `log_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `wellness_daily_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
