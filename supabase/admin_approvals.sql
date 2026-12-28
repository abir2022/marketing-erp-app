-- A System Admin can decide every approval, along with the supervisor.
-- Run once in Supabase → SQL Editor. Safe to run again. Changes no data.
-- New here: activity sign-offs and Marketing Led Revenue reports (both use signoff_decide).
-- KPI reports, leave and movement already accept a System Admin; the check at the end confirms it.
-- Nobody can decide their own item. Supervisors decide exactly as before.

-- The sign-off person approves, sends back for revision (optionally ticking what must be
-- updated), or rejects 'done' items. A System Admin may do the same for anyone's item except
-- their own; the decision note then says who decided and on whose behalf.
drop function if exists public.signoff_decide(text[], text, text);
create or replace function public.signoff_decide(p_ids text[], p_decision text, p_note text default null, p_fields text[] default null)
returns integer language plpgsql volatile security definer set search_path = public, app as $$
declare
  n integer;
  v_admin boolean := coalesce(app.my_role() = 'admin', false);
  v_by text := case p_decision when 'approved' then 'Approved' when 'revision' then 'Sent back' else 'Rejected' end
               || ' by ' || coalesce((app.me()).name, '') || ' (System Admin) on behalf of ';
begin
  if p_decision not in ('approved','revision','rejected') then raise exception 'Unknown decision'; end if;
  if p_fields is not null and not (p_fields <@ array['note','evidence','details','hours','objective']) then
    raise exception 'Unknown field to update';
  end if;
  update public.signoff_events s
     set decision = p_decision,
         decision_note = case when s.signoff_enroll = app.my_enroll() then nullif(trim(p_note), '')
           else v_by || (select e.name from public.employees e where e.enroll = s.signoff_enroll) || coalesce(': ' || nullif(trim(p_note), ''), '') end,
         decided_at = now(),
         revision_fields = case when p_decision = 'revision' then nullif(p_fields, '{}') end,
         seen_at = coalesce(s.seen_at, now()), owner_seen_at = null
   where s.id = any(p_ids) and s.kind = 'done' and s.decision = 'pending'
     and (s.signoff_enroll = app.my_enroll() or (v_admin and s.owner_enroll <> app.my_enroll()));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.signoff_decide(text[], text, text, text[]) from public, anon;
grant execute on function public.signoff_decide(text[], text, text, text[]) to authenticated;

-- Check: every row must say yes
select x.approval, case when bool_or(pg_get_functiondef(p.oid) like '%= ''admin''%') then 'yes' else 'NO' end as admin_can_decide
  from (values ('Activity sign-offs and Marketing Led Revenue', 'public', 'signoff_decide'), ('KPI reports', 'app', 'can_decide_kpi'),
               ('Leave', 'public', 'leave_decide'), ('Movement', 'public', 'movement_decide')) x(approval, sch, fn)
  left join pg_namespace ns on ns.nspname = x.sch
  left join pg_proc p on p.pronamespace = ns.oid and p.proname = x.fn
 group by x.approval order by x.approval;
