-- Custom Circle Groups (Family, Friend, Business, Others + user-created groups) + default Trial Finance Wallet lock
CREATE TABLE `circle_groups` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(64) NOT NULL,
  `code` VARCHAR(48) NOT NULL,
  `default_frequency_days` INTEGER NOT NULL DEFAULT 15,
  `is_default` BOOLEAN NOT NULL DEFAULT false,
  `sort_order` INTEGER NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  UNIQUE INDEX `circle_groups_user_id_code_key`(`user_id`, `code`),
  INDEX `circle_groups_user_id_sort_order_idx`(`user_id`, `sort_order`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `circle_groups`
  ADD CONSTRAINT `circle_groups_user_id_fkey`
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `contacts`
  MODIFY COLUMN `circle_group` VARCHAR(64) NOT NULL DEFAULT 'FRIEND',
  MODIFY COLUMN `contact_frequency_days` INTEGER NOT NULL DEFAULT 15;

UPDATE `subscription_plans`
  SET `features` = JSON_SET(COALESCE(`features`, JSON_OBJECT()), '$.finance', false)
  WHERE `code` = 'TRIAL';
