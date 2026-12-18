-- Profile names are stored in Title Case. initcap() upper-cases the first letter of every run of
-- letters and digits and lower-cases the rest, matching titleCaseName() in account-policy.ts.
update users
set display_name = initcap(regexp_replace(btrim(display_name), '\s+', ' ', 'g'))
where display_name is not null
  and display_name <> initcap(regexp_replace(btrim(display_name), '\s+', ' ', 'g'));

update oauth_identities
set display_name = initcap(regexp_replace(btrim(display_name), '\s+', ' ', 'g'))
where display_name is not null
  and display_name <> initcap(regexp_replace(btrim(display_name), '\s+', ' ', 'g'));
