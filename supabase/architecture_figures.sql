-- ---------------------------------------------------------------------------
-- System Architecture figures for every employee
--
-- The revenue targets by SBU, market share and brand health shown in System
-- Architecture are one document (docs, key 'architecture'). Only Strategic
-- Planning, leadership and the System Admin could read it. Now every active
-- employee can READ it. Who can change it stays the same, and no other
-- document is opened.
--
-- Run after schema.sql. Safe to run more than once.
-- To undo: drop policy docs_read_architecture on public.docs;
-- ---------------------------------------------------------------------------
drop policy if exists docs_read_architecture on public.docs;
create policy docs_read_architecture on public.docs for select to authenticated using (
  key = 'architecture' and (select app.my_enroll()) is not null and (select app.my_enroll()) not like 'guest:%');

select 'Figures open to every employee' as item,
       (select count(*)::text from pg_policies where tablename = 'docs' and policyname = 'docs_read_architecture') || ' rule' as result;
