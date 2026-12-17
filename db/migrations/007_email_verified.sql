-- A local email only counts for automatic Google/Microsoft sign-in linking once it is verified.
-- Self-service sign-up and profile edits leave it unverified; an administrator-created account
-- and an account created from a verified identity-provider email start verified.
-- Existing accounts start unverified on purpose: an email set before this change was never checked.
alter table users add column if not exists email_verified boolean not null default false;

create index if not exists users_email_verified_idx on users (email) where email <> '' and email_verified;
