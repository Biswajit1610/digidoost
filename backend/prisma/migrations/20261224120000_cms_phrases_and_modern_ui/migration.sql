-- Add editable dashboard phrases, feature highlight cards, and hero copy to site_settings
ALTER TABLE `site_settings`
  ADD COLUMN `dashboard_phrases` JSON NULL,
  ADD COLUMN `feature_highlights` JSON NULL,
  ADD COLUMN `hero_config` JSON NULL;
