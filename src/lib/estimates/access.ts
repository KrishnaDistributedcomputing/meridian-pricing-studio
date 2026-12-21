import { on, orgSql, relationReady, type Access, type EstimateRow, type QueryFn } from "./store-core";

/**
 * Join one decision to each estimate e for actor $1. Both detail and list use
 * this before joining version data, applying filters or limiting results.
 * A grant on one revision must never grant file, URL or price rights on another.
 */
export async function estimateAccessJoin(query: QueryFn, requested = false): Promise<string> {
  const teams = await relationReady(query, "team_estimates");
  const roles = await relationReady(query, "rbac_assignments");
  return `join lateral (
    with my_teams as (
      select tm.team_id, tm.role from team_members tm
      join teams t on t.id = tm.team_id and t.org_id = e.org_id
      where tm.user_id = $1
    ), rights (pin, owner_access, editor, readable, allow_url, allow_file, allow_negotiated) as (
      select null::integer, true, true, true, true, true, true
      where e.owner_id = $1 or exists (
        select 1 from memberships m where m.user_id = $1 and m.org_id = e.org_id and m.role in ('admin','owner')
      )
      union all
      select case when g.scope = 'version' then g.pinned_version_number end,
        false, g.role = 'editor', true, g.can_access_url, g.can_download_file, g.can_view_negotiated_pricing
      from saved_estimate_grants g
      where g.estimate_id = e.id and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
        and (g.scope = 'entire' or g.pinned_version_number between 1 and e.current_version)
        and ((g.grantee_type = 'user' and g.grantee_id = $1)
          or (g.grantee_type = 'team' and g.grantee_id in (select team_id from my_teams)))
      ${teams ? `union all
      select null, false, mt.role in ('owner','editor'), true, false, false, false
      from team_estimates te join my_teams mt on mt.team_id = te.team_id
      where te.estimate_id = e.id` : ""}
      ${roles ? `union all
      select null, false,
        r.permissions && array['sheets:edit','sheets:share','sheets:delete'],
        r.permissions && array['sheets:read','sheets:edit','sheets:share','sheets:delete','sheets:export'],
        'sheets:view_costing_url' = any(r.permissions), 'sheets:export' = any(r.permissions),
        'sheets:view_negotiated_pricing' = any(r.permissions)
      from rbac_assignments a join rbac_roles r on r.id = a.role_id and (r.org_id is null or r.org_id = e.org_id)
      where a.org_id = e.org_id and (a.expires_at is null or a.expires_at > now())
        and ((a.subject_type = 'user' and a.subject_id = $1)
          or (a.subject_type = 'team' and a.subject_id in (select team_id from my_teams)))
        and ((a.resource_type = 'workspace' and a.resource_id is null)
          or (a.resource_type = 'estimate' and a.resource_id = e.id)
          ${teams ? "or (a.resource_type = 'team' and a.resource_id in (select team_id from team_estimates where estimate_id = e.id))" : ""}
        )` : ""}
    ), visible as (
      select bool_or(owner_access) as owner_access, bool_or(editor) as editor,
        bool_or(pin is null) as unrestricted, array_agg(pin) filter (where pin is not null) as pins,
        case when bool_or(pin is null) then e.current_version else max(pin) end as latest
      from rights where readable
    )
    select visible.*,
      exists (select 1 from rights where allow_url and (pin is null or pin = ${requested ? "$3" : "latest"})) as allow_url,
      exists (select 1 from rights where allow_file and (pin is null or pin = ${requested ? "$3" : "latest"})) as allow_file,
      exists (select 1 from rights where allow_negotiated and (pin is null or pin = ${requested ? "$3" : "latest"})) as allow_negotiated
    from visible where latest is not null and (e.status <> 'deleted' or owner_access)
  ) access_rule on true`;
}

export async function resolve(query: QueryFn, actorId: string, estimateId: string, version?: number) {
  const join = await estimateAccessJoin(query, version != null);
  const [row] = await query<EstimateRow & {
    owner_access: boolean; editor: boolean; unrestricted: boolean; pins: number[] | null; latest: number;
    allow_url: boolean; allow_file: boolean; allow_negotiated: boolean;
  }>(`select e.*, access_rule.* from saved_estimates e ${join}
      where e.id = $2 and e.org_id = ${orgSql()}`,
  version == null ? [actorId, estimateId] : [actorId, estimateId, version]);
  if (!row) return null;
  const access: Access = {
    role: on(row.owner_access) ? "owner" : on(row.editor) ? "editor" : "viewer",
    versions: on(row.unrestricted) ? "all" : row.pins ?? [],
    canUrl: on(row.allow_url),
    canFile: on(row.allow_file),
    canNegotiated: on(row.allow_negotiated),
  };
  return { row, access, latest: row.latest };
}

export function seesPrices(row: EstimateRow, access: Access): boolean {
  return !row.is_negotiated_pricing || access.canNegotiated;
}

export function seesVersion(access: Access, version: number): boolean {
  return access.versions === "all" || access.versions.includes(version);
}
