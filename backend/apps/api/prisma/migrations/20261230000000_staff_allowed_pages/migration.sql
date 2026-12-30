-- Add optional per-staff page access overrides (NULL falls back to role defaults)
ALTER TABLE "staff_users" ADD COLUMN IF NOT EXISTS "allowed_pages" JSONB;
