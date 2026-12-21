-- A short-lived, single-use review receipt. No email addresses, message bodies
-- or share links are stored. A successful claim deletes it before SMTP starts.
create table sheet_email_reviews (
  id text primary key,
  fingerprint text not null,
  expires_at timestamptz not null default (now() + interval '10 minutes')
);
create index sheet_email_reviews_expiry on sheet_email_reviews (expires_at);
