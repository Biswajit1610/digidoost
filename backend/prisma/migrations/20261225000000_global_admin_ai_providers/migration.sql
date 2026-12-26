-- Add encrypted global Admin-managed AI provider configs to site_settings
ALTER TABLE `site_settings`
  ADD COLUMN `global_ai_providers` JSON NULL;
