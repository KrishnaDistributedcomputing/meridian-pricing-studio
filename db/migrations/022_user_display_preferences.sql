-- A null value means this account hasn't chosen formats yet. Organization changes
-- and profile edits (name, email or password) must leave these preferences alone.
alter table users add column if not exists display_preferences jsonb
  check (jsonb_typeof(display_preferences) = 'object');
