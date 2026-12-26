-- Set English as default locale and assistant/conversation defaults
ALTER TABLE `user_preferences`
    MODIFY COLUMN `locale` VARCHAR(10) NOT NULL DEFAULT 'en';

ALTER TABLE `ai_personas`
    MODIFY COLUMN `name` VARCHAR(80) NOT NULL DEFAULT 'Digidoost';

ALTER TABLE `conversations`
    MODIFY COLUMN `title` VARCHAR(180) NOT NULL DEFAULT 'New Conversation';
