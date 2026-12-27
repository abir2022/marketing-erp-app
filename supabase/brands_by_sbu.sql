-- SBUs that hold one or more brands (Brand / Portfolio Management → SBUs & Brands).
-- Run once in the Supabase SQL Editor, after people_profiles.sql. Safe to run again.
--
-- The SBU list is data.bizUnits in the "brand" document; each brand is a gateway record in data.sbus
-- with its own custodians and the SBU's id in unitId. people_profiles.sql already limits what a
-- custodian may change on a brand; this keeps the SBU list for the System Admin only.
create or replace function app.brand_units_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_admin boolean := app.jwt_email() = '' or coalesce(app.my_role() = 'admin', false);   -- SQL Editor or System Admin
begin
  if v_admin and new.data ? 'bizUnits' then return new; end if;
  -- anyone else, or a page opened before this update that does not know the list: keep it as it was
  if old.data ? 'bizUnits' then new.data := jsonb_set(new.data, '{bizUnits}', old.data->'bizUnits');
  else new.data := new.data - 'bizUnits'; end if;
  return new;
end $$;
drop trigger if exists docs_brand_units on public.docs;
create trigger docs_brand_units before update on public.docs
  for each row when (old.key = 'brand') execute function app.brand_units_guard();
revoke execute on function app.brand_units_guard() from public, anon;

select 'SBU and brand rules ready' as item,
       (select count(*)::text || ' brands' from public.docs d, jsonb_array_elements(d.data->'sbus') where d.key = 'brand') as result;
