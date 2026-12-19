-- Non-destructive role architecture extension
-- Adds 'platform_developer' to users.platform_role and 'support' to merchant_members.role.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_platform_role_check;
ALTER TABLE users
  ADD CONSTRAINT users_platform_role_check
  CHECK (platform_role IN ('user', 'admin', 'ops', 'platform_developer'));

ALTER TABLE merchant_members DROP CONSTRAINT IF EXISTS merchant_members_role_check;
ALTER TABLE merchant_members
  ADD CONSTRAINT merchant_members_role_check
  CHECK (role IN ('owner', 'developer', 'finance_ops', 'support'));
