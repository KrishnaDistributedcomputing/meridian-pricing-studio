export const RATE_LIMIT_SQL = `
insert into auth_rate_limits (bucket, hits, window_start)
values ($1, 1, now())
on conflict (bucket) do update set
  hits = case
    when extract(epoch from (now() - auth_rate_limits.window_start)) >= $2 then 1
    else auth_rate_limits.hits + 1
  end,
  window_start = case
    when extract(epoch from (now() - auth_rate_limits.window_start)) >= $2 then now()
    else auth_rate_limits.window_start
  end
returning hits
`;
