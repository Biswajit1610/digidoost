-- Add bidirectional Digital Diary links (Contact + Audio Memo Attachment) on notes table
ALTER TABLE `notes`
  ADD COLUMN `contact_id` VARCHAR(36) NULL,
  ADD COLUMN `attachment_id` VARCHAR(36) NULL;

CREATE INDEX `notes_user_id_contact_id_idx` ON `notes`(`user_id`, `contact_id`);
CREATE INDEX `notes_attachment_id_idx` ON `notes`(`attachment_id`);

ALTER TABLE `notes`
  ADD CONSTRAINT `notes_contact_id_fkey`
  FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `notes`
  ADD CONSTRAINT `notes_attachment_id_fkey`
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
