-- =============================================================================
-- Migration: objetivo do relatório semanal passa a ser do site, não da pessoa (#107)
-- Só proprietário e administrador mudam (política "owners can manage sites").
-- report_settings continua para preferências da pessoa (e-mail semanal).
-- =============================================================================

alter table public.sites
  add column if not exists report_kind text check (report_kind in ('geral', 'contatos', 'visitas', 'regiao')),
  add column if not exists next_report_kind text check (next_report_kind in ('geral', 'contatos', 'visitas', 'regiao'));

-- Copia a escolha atual: a do dono, ou a mais recente.
update public.sites s
   set report_kind = x.report_kind, next_report_kind = x.next_report_kind
  from (
    select distinct on (rs.site_id) rs.site_id, rs.report_kind, rs.next_report_kind
      from public.report_settings rs
      join public.sites si on si.id = rs.site_id
      join public.businesses b on b.id = si.business_id
     order by rs.site_id, (rs.user_id = b.owner_id) desc, rs.updated_at desc
  ) x
 where x.site_id = s.id and s.report_kind is null;

-- Segunda-feira: aplica o objetivo escolhido durante a semana.
create or replace function public.promote_next_report_kinds()
returns void language sql security definer set search_path = public as $$
  update public.sites
     set report_kind = next_report_kind, next_report_kind = null
   where next_report_kind is not null;
  update public.report_settings
     set report_kind = next_report_kind, next_report_kind = null
   where next_report_kind is not null;
$$;
revoke all on function public.promote_next_report_kinds() from public, anon, authenticated;
grant execute on function public.promote_next_report_kinds() to service_role;

notify pgrst, 'reload schema';
