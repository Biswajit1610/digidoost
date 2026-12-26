-- Add MEDICINE to RoutineType enum and for_date to notes for calendar-date diary & daily tracking
ALTER TABLE `routines`
    MODIFY COLUMN `type` ENUM('BREAKFAST', 'LUNCH', 'DINNER', 'WATER', 'SLEEP', 'WAKE', 'MEDICINE', 'CUSTOM') NOT NULL DEFAULT 'CUSTOM';

ALTER TABLE `notes`
    ADD COLUMN `for_date` VARCHAR(10) NULL;

CREATE INDEX `notes_user_id_for_date_idx` ON `notes`(`user_id`, `for_date`);
