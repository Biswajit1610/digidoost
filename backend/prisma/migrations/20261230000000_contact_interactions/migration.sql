-- Track DigiDoost-initiated Contact-to-Connection outreach clicks (Call, WhatsApp, SMS, Manual)
CREATE TABLE `contact_interactions` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `contact_id` VARCHAR(36) NOT NULL,
  `channel` VARCHAR(24) NOT NULL,
  `note` VARCHAR(255) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `contact_interactions_user_id_created_at_idx`(`user_id`, `created_at`),
  INDEX `contact_interactions_contact_id_created_at_idx`(`contact_id`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `contact_interactions`
  ADD CONSTRAINT `contact_interactions_user_id_fkey`
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `contact_interactions`
  ADD CONSTRAINT `contact_interactions_contact_id_fkey`
  FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
