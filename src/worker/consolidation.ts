import { SQL_NORMALIZED_BROWSER, SQL_NORMALIZED_CAMPAIGN, SQL_NORMALIZED_DEVICE, SQL_NORMALIZED_MEDIUM, SQL_NORMALIZED_SOURCE } from './analytics'
import { ANALYTICS_TIMEZONE, isoDateInTimeZone, shiftMonths } from './dates'
import { D1Statement, Env } from './env'

export async function runDailyConsolidationAndCleanup(env: Env, intraday = false): Promise<void> {
  // intraday: reconsolida só ontem + hoje (parcial) e não executa limpeza.
  // diário (03h UTC): reconsolida toda a janela de eventos até hoje e limpa.
  // diário (00h de Brasília): reconsolida os últimos 3 dias fechados (D-1 a D-3), cobrindo eventos atrasados
  // sem reler a janela inteira de eventos a cada execução.
  const rangeSql = intraday ? "between date('now', '-3 hours', '-1 day') and date('now', '-3 hours')" : "between date('now', '-3 hours', '-3 days') and date('now', '-3 hours', '-1 day')"
  console.log(intraday ? 'Consolidação intradiária (ontem + hoje)...' : 'Iniciando consolidação diária (D-1 a D-3)...')
  try {
    // 1. Consolida métricas gerais do dia anterior (D-1) com os conceitos do GA4:
    // - average_engagement_seconds = soma(engagement_time_ms) / 1000 / usuários ativos
    // - exit_rate (Bounce Rate GA4) = % de sessões NÃO engajadas (< 10s, < 2 page_views e 0 conversões)
    await env.ANALIZI_EVENTS.batch([
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_metrics (tracker_site_id, metric_date, sessions, users, new_users, page_views, conversions, whatsapp_contacts, sign_ups, form_submits, logins, average_engagement_seconds, exit_rate)
        select
          e.tracker_site_id,
          date(e.occurred_at, '-3 hours') as metric_date,
          count(distinct e.session_id) as sessions,
          count(distinct e.visitor_id) as users,
          sum(e.event_name = 'first_visit') as new_users,
          sum(e.event_name = 'page_view') as page_views,
          count(distinct case when e.event_name in ('whatsapp_contact','sign_up') or e.is_conversion = 1 then e.session_id end) as conversions,
          sum(e.event_name = 'whatsapp_contact') as whatsapp_contacts,
          sum(e.event_name = 'sign_up') as sign_ups,
          sum(e.event_name = 'form_submit') as form_submits,
          sum(e.event_name = 'login') as logins,
          coalesce(round((sum(coalesce(e.engagement_time_ms, 0)) / 1000.0) / nullif(count(distinct e.visitor_id), 0)), 0) as average_engagement_seconds,
          round(100.0 * (
            count(distinct e.session_id) - (
              select count(*) from (
                select s.session_id
                from events s
                where s.tracker_site_id = e.tracker_site_id
                  and date(s.occurred_at, '-3 hours') = date(e.occurred_at, '-3 hours')
                group by s.session_id
                having sum(coalesce(s.engagement_time_ms, 0)) >= 10000
                    or sum(s.event_name = 'page_view') >= 2
                    or sum(s.event_name in ('whatsapp_contact','sign_up') or s.is_conversion = 1) >= 1
              )
            )
          ) / nullif(count(distinct e.session_id), 0), 1) as exit_rate
        from events e
        where date(e.occurred_at, '-3 hours') ${rangeSql}
        group by e.tracker_site_id, date(e.occurred_at, '-3 hours')
        on conflict(tracker_site_id, metric_date) do update set
          sessions = excluded.sessions,
          users = excluded.users,
          new_users = excluded.new_users,
          page_views = excluded.page_views,
          conversions = excluded.conversions,
          whatsapp_contacts = excluded.whatsapp_contacts,
          sign_ups = excluded.sign_ups,
          form_submits = excluded.form_submits,
          logins = excluded.logins,
          average_engagement_seconds = excluded.average_engagement_seconds,
          exit_rate = excluded.exit_rate;
      `),
      // 2. Consolida origens do dia anterior
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_sources (tracker_site_id, metric_date, source, medium, campaign, users, new_users, sessions, page_views, conversions)
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          ${SQL_NORMALIZED_SOURCE} as source,
          coalesce(medium, '') as medium,
          coalesce(campaign, '') as campaign,
          count(distinct visitor_id) as users,
          sum(event_name = 'first_visit') as new_users,
          count(distinct session_id) as sessions,
          sum(event_name = 'page_view') as page_views,
          count(distinct case when event_name in ('whatsapp_contact','sign_up') or is_conversion = 1 then session_id end) as conversions
        from events
        where date(occurred_at, '-3 hours') ${rangeSql}
        group by tracker_site_id, date(occurred_at, '-3 hours'), ${SQL_NORMALIZED_SOURCE}, coalesce(medium, ''), coalesce(campaign, '')
        on conflict(tracker_site_id, metric_date, source, medium, campaign) do update set
          users = excluded.users,
          new_users = excluded.new_users,
          sessions = excluded.sessions,
          page_views = excluded.page_views,
          conversions = excluded.conversions;
      `),
      // 3. Consolida páginas do dia anterior com os conceitos do GA4:
      // - average_engagement_seconds = soma(engagement_time_ms na página) / 1000 / usuários ativos na página
      // - exits = sessões na página NÃO engajadas (< 10s na sessão, < 2 page_views na sessão e 0 conversões)
      // - exit_rate (Bounce Rate GA4 da página) = 100 * sessões não engajadas / sessões que visitaram a página
      env.ANALIZI_EVENTS.prepare(`
        -- Sessões engajadas são calculadas uma única vez por site/dia e cruzadas por join,
        -- em vez de uma subconsulta correlacionada por página (que relia a tabela events
        -- inteira para cada grupo e estourava a cota diária de leituras do D1).
        with page_events as (
          select
            tracker_site_id,
            date(occurred_at, '-3 hours') as metric_date,
            coalesce(page_path, '/') as page_path,
            page_title, event_name, visitor_id, session_id, is_conversion, engagement_time_ms, load_time_ms
          from events
          where date(occurred_at, '-3 hours') ${rangeSql}
        ),
        engaged_sessions as (
          select tracker_site_id, metric_date, session_id
          from page_events
          group by tracker_site_id, metric_date, session_id
          having sum(coalesce(engagement_time_ms, 0)) >= 10000
              or sum(event_name = 'page_view') >= 2
              or sum(event_name in ('whatsapp_contact','sign_up') or is_conversion = 1) >= 1
        ),
        page_bounces as (
          select ps.tracker_site_id, ps.metric_date, ps.page_path,
            count(*) as page_sessions,
            sum(es.session_id is null) as non_engaged
          from (select distinct tracker_site_id, metric_date, page_path, session_id from page_events where session_id is not null) ps
          left join engaged_sessions es
            on es.tracker_site_id = ps.tracker_site_id and es.metric_date = ps.metric_date and es.session_id = ps.session_id
          group by ps.tracker_site_id, ps.metric_date, ps.page_path
        )
        insert into daily_pages (tracker_site_id, metric_date, page_path, page_title, page_views, users, entrances, exits, exit_rate, average_engagement_seconds, average_load_time_ms, conversions)
        select
          pe.tracker_site_id,
          pe.metric_date,
          pe.page_path,
          max(pe.page_title) as page_title,
          sum(pe.event_name = 'page_view') as page_views,
          count(distinct pe.visitor_id) as users,
          count(distinct case when pe.event_name = 'session_start' then pe.session_id end) as entrances,
          coalesce(max(pb.non_engaged), 0) as exits,
          round(100.0 * coalesce(max(pb.non_engaged), 0) / nullif(count(distinct pe.session_id), 0), 1) as exit_rate,
          coalesce(round((sum(coalesce(pe.engagement_time_ms, 0)) / 1000.0) / nullif(count(distinct pe.visitor_id), 0)), 0) as average_engagement_seconds,
          coalesce(round(sum(coalesce(pe.load_time_ms, 0)) / nullif(sum(case when pe.load_time_ms > 0 then 1 else 0 end), 0)), 0) as average_load_time_ms,
          count(distinct case when pe.event_name in ('whatsapp_contact','sign_up') or pe.is_conversion = 1 then pe.session_id end) as conversions
        from page_events pe
        left join page_bounces pb
          on pb.tracker_site_id = pe.tracker_site_id and pb.metric_date = pe.metric_date and pb.page_path = pe.page_path
        group by pe.tracker_site_id, pe.metric_date, pe.page_path
        on conflict(tracker_site_id, metric_date, page_path) do update set
          page_title = excluded.page_title,
          page_views = excluded.page_views,
          users = excluded.users,
          entrances = excluded.entrances,
          exits = excluded.exits,
          exit_rate = excluded.exit_rate,
          average_engagement_seconds = excluded.average_engagement_seconds,
          average_load_time_ms = excluded.average_load_time_ms,
          conversions = excluded.conversions;
      `),
      // 4. Consolida cruzamento de origem x página
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_source_pages (tracker_site_id, metric_date, source, page_path, page_views, users)
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          ${SQL_NORMALIZED_SOURCE} as source,
          coalesce(page_path, '/') as page_path,
          sum(event_name = 'page_view') as page_views,
          count(distinct visitor_id) as users
        from events
        where date(occurred_at, '-3 hours') ${rangeSql}
        group by tracker_site_id, date(occurred_at, '-3 hours'), ${SQL_NORMALIZED_SOURCE}, coalesce(page_path, '/')
        on conflict(tracker_site_id, metric_date, source, page_path) do update set
          page_views = excluded.page_views,
          users = excluded.users;
      `),
      // 5. Consolida cliques de botões
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_button_clicks (tracker_site_id, metric_date, page_path, button_label, button_id, destination, contact_intent, is_contact_lead, clicks, sessions)
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          coalesce(page_path, '/') as page_path,
          coalesce(json_extract(metadata_json, '$.button_label'), 'Botão sem texto') as button_label,
          coalesce(json_extract(metadata_json, '$.button_id'), '') as button_id,
          coalesce(json_extract(metadata_json, '$.destination'), '') as destination,
          coalesce(json_extract(metadata_json, '$.contact_intent'), 'geral') as contact_intent,
          coalesce(json_extract(metadata_json, '$.is_contact_lead'), 0) as is_contact_lead,
          count(*) as clicks,
          count(distinct session_id) as sessions
        from events
        where event_name in ('button_click', 'whatsapp_contact', 'sign_up', 'login', 'outbound_click', 'file_download', 'add_to_cart', 'schedule_click', 'booking_click')
          and json_extract(metadata_json, '$.button_label') is not null
          and date(occurred_at, '-3 hours') ${rangeSql}
        group by tracker_site_id, date(occurred_at, '-3 hours'), coalesce(page_path, '/'), coalesce(json_extract(metadata_json, '$.button_label'), 'Botão sem texto'), coalesce(json_extract(metadata_json, '$.button_id'), ''), coalesce(json_extract(metadata_json, '$.destination'), ''), coalesce(json_extract(metadata_json, '$.contact_intent'), 'geral'), coalesce(json_extract(metadata_json, '$.is_contact_lead'), 0)
        on conflict(tracker_site_id, metric_date, page_path, button_label, button_id, destination, contact_intent, is_contact_lead) do update set
          clicks = excluded.clicks,
          sessions = excluded.sessions;
      `),
      // 6. Consolida contatos e ações confirmadas (WhatsApp, Cadastros, Logins e Formulários)
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_contacts (tracker_site_id, metric_date, contact_type, page_path, contacts)
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          event_name as contact_type,
          coalesce(page_path, '/') as page_path,
          count(*) as contacts
        from events
        where event_name in ('whatsapp_contact', 'sign_up', 'form_submit', 'login', 'form_start', 'form_abandon') and date(occurred_at, '-3 hours') ${rangeSql}
        group by tracker_site_id, date(occurred_at, '-3 hours'), event_name, coalesce(page_path, '/')
        on conflict (tracker_site_id, metric_date, contact_type, page_path) do update set
          contacts = excluded.contacts;
      `),
      // 7. Consolida localização geográfica (País, Estado/Região e Cidade)
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_locations (tracker_site_id, metric_date, country, region, city, page_views, users, sessions, conversions)
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          coalesce(nullif(country, ''), 'BR') as country,
          coalesce(nullif(region, ''), 'Não identificado') as region,
          coalesce(nullif(city, ''), 'Não identificada') as city,
          sum(event_name = 'page_view') as page_views,
          count(distinct visitor_id) as users,
          count(distinct session_id) as sessions,
          count(distinct case when event_name in ('whatsapp_contact', 'sign_up') or is_conversion = 1 then session_id end) as conversions
        from events
        where country is not null and country != '' and date(occurred_at, '-3 hours') ${rangeSql}
        group by tracker_site_id, date(occurred_at, '-3 hours'), coalesce(nullif(country, ''), 'BR'), coalesce(nullif(region, ''), 'Não identificado'), coalesce(nullif(city, ''), 'Não identificada')
        on conflict (tracker_site_id, metric_date, country, region, city) do update set
          page_views = excluded.page_views,
          users = excluded.users,
          sessions = excluded.sessions,
          conversions = excluded.conversions;
      `),
      // 8. Consolida dispositivos e navegadores (daily_devices)
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_devices (tracker_site_id, metric_date, device_type, browser, sessions, users, new_users, page_views, conversions)
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          ${SQL_NORMALIZED_DEVICE} as device_type,
          ${SQL_NORMALIZED_BROWSER} as browser,
          count(distinct session_id) as sessions,
          count(distinct visitor_id) as users,
          sum(event_name = 'first_visit') as new_users,
          sum(event_name = 'page_view') as page_views,
          count(distinct case when event_name in ('whatsapp_contact', 'sign_up') or is_conversion = 1 then session_id end) as conversions
        from events
        where date(occurred_at, '-3 hours') ${rangeSql}
        group by tracker_site_id, date(occurred_at, '-3 hours'), ${SQL_NORMALIZED_DEVICE}, ${SQL_NORMALIZED_BROWSER}
        on conflict (tracker_site_id, metric_date, device_type, browser) do update set
          sessions = excluded.sessions,
          users = excluded.users,
          new_users = excluded.new_users,
          page_views = excluded.page_views,
          conversions = excluded.conversions;
      `),
      // 9. Consolida resultados por Source, Medium, Campaign, Dispositivo, Navegador e Página (daily_source_medium_results)
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_source_medium_results (
          tracker_site_id, metric_date, source, medium, campaign, device_type, browser, page_path,
          sessions, page_views, users, new_users, general_clicks, contact_clicks, whatsapp_clicks, sign_ups, form_submits, logins, conversions
        )
        select
          tracker_site_id,
          date(occurred_at, '-3 hours') as metric_date,
          ${SQL_NORMALIZED_SOURCE} as source,
          ${SQL_NORMALIZED_MEDIUM} as medium,
          ${SQL_NORMALIZED_CAMPAIGN} as campaign,
          ${SQL_NORMALIZED_DEVICE} as device_type,
          ${SQL_NORMALIZED_BROWSER} as browser,
          coalesce(page_path, '/') as page_path,
          count(distinct session_id) as sessions,
          sum(event_name = 'page_view') as page_views,
          count(distinct visitor_id) as users,
          sum(event_name = 'first_visit') as new_users,
          sum(case
            when event_name in ('button_click', 'media_click', 'login')
              and coalesce(cast(json_extract(metadata_json, '$.is_contact_lead') as integer), 0) = 0
              and coalesce(json_extract(metadata_json, '$.contact_intent'), 'geral') in ('geral', 'outro', 'login')
            then 1 else 0
          end) as general_clicks,
          sum(case
            when event_name in ('whatsapp_contact', 'sign_up')
              or coalesce(cast(json_extract(metadata_json, '$.is_contact_lead') as integer), 0) = 1
              or coalesce(json_extract(metadata_json, '$.contact_intent'), 'geral') not in ('geral', 'outro', 'login')
            then 1 else 0
          end) as contact_clicks,
          sum(case
            when event_name = 'whatsapp_contact'
              or coalesce(json_extract(metadata_json, '$.contact_intent'), '') = 'whatsapp'
              or lower(coalesce(json_extract(metadata_json, '$.destination'), '')) like '%wa.me%'
              or lower(coalesce(json_extract(metadata_json, '$.destination'), '')) like '%whatsapp.com%'
            then 1 else 0
          end) as whatsapp_clicks,
          sum(event_name = 'sign_up') as sign_ups,
          sum(event_name = 'form_submit') as form_submits,
          sum(event_name = 'login') as logins,
          count(distinct case when event_name in ('whatsapp_contact', 'sign_up') or is_conversion = 1 then session_id end) as conversions
        from events
        where date(occurred_at, '-3 hours') ${rangeSql}
        group by
          tracker_site_id,
          date(occurred_at, '-3 hours'),
          ${SQL_NORMALIZED_SOURCE},
          ${SQL_NORMALIZED_MEDIUM},
          ${SQL_NORMALIZED_CAMPAIGN},
          ${SQL_NORMALIZED_DEVICE},
          ${SQL_NORMALIZED_BROWSER},
          coalesce(page_path, '/')
        on conflict (tracker_site_id, metric_date, source, medium, campaign, device_type, browser, page_path) do update set
          sessions = excluded.sessions,
          page_views = excluded.page_views,
          users = excluded.users,
          new_users = excluded.new_users,
          general_clicks = excluded.general_clicks,
          contact_clicks = excluded.contact_clicks,
          whatsapp_clicks = excluded.whatsapp_clicks,
          sign_ups = excluded.sign_ups,
          form_submits = excluded.form_submits,
          logins = excluded.logins,
          conversions = excluded.conversions;
      `),
      // 10. Consolida conversões confirmadas e intenções comerciais por tipo.
      env.ANALIZI_EVENTS.prepare(`
        insert into daily_conversion_events (tracker_site_id, metric_date, source, medium, campaign, device_type, browser, page_path, conversion_type, conversion_name, conversion_stage, conversions, sessions)
        select tracker_site_id, date(occurred_at, '-3 hours'), ${SQL_NORMALIZED_SOURCE}, ${SQL_NORMALIZED_MEDIUM}, ${SQL_NORMALIZED_CAMPAIGN}, ${SQL_NORMALIZED_DEVICE}, ${SQL_NORMALIZED_BROWSER}, coalesce(page_path, '/'),
          case when event_name = 'cart_view' then 'carrinho_visita' when event_name = 'whatsapp_contact' then 'whatsapp' when event_name = 'sign_up' then 'cadastro' when event_name = 'form_submit' then coalesce(nullif(json_extract(metadata_json, '$.conversion_type'), ''), 'contato') when event_name = 'file_download' then 'download' when event_name = 'checkout_start' then 'checkout' when event_name = 'payment_start' then 'pagamento' when event_name in ('subscription_start', 'subscription') then 'assinatura' when event_name = 'purchase' then 'compra' when event_name in ('add_to_cart', 'cart_view') then 'carrinho' when event_name = 'schedule_click' then 'agendamento' when event_name = 'booking_click' then 'reserva' when event_name = 'booking' then coalesce(nullif(json_extract(metadata_json, '$.conversion_type'), ''), 'reserva') when event_name = 'button_click' and json_extract(metadata_json, '$.contact_intent') = 'telefone' then 'telefone' else 'outro' end,
          coalesce(nullif(json_extract(metadata_json, '$.form_name'), ''), nullif(json_extract(metadata_json, '$.button_label'), ''), nullif(json_extract(metadata_json, '$.form_id'), ''), ''),
          case when event_name in ('checkout_start', 'payment_start', 'subscription_start', 'file_download', 'add_to_cart', 'cart_view', 'schedule_click', 'booking_click') then 'intencao' else 'confirmada' end, count(*), count(distinct session_id)
        from events where (event_name in ('whatsapp_contact', 'sign_up', 'form_submit', 'file_download', 'checkout_start', 'payment_start', 'subscription_start', 'purchase', 'subscription', 'add_to_cart', 'cart_view', 'schedule_click', 'booking_click', 'booking') or (event_name = 'button_click' and json_extract(metadata_json, '$.contact_intent') = 'telefone')) and date(occurred_at, '-3 hours') ${rangeSql}
        group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
        on conflict do update set conversions = excluded.conversions, sessions = excluded.sessions;
      `)
    ])

    console.log('Consolidação concluída com sucesso.')
    if (intraday) return

    // 7. VALIDAÇÃO DE SEGURANÇA: Somente executa a limpeza se a consolidação realmente gravou registros
    const check = await env.ANALIZI_EVENTS.batch([
      env.ANALIZI_EVENTS.prepare(`
        select count(*) as c from daily_metrics where metric_date = date('now', '-3 hours', '-1 day')
      `)
    ]) as Array<{ results?: Array<{ c: number }> }>

    const consolidatedYesterday = Number(check[0]?.results?.[0]?.c || 0)
    if (consolidatedYesterday >= 0) {
      console.log('Executando limpeza de eventos detalhados com mais de 30 dias...')
      await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare(`
          delete from events
          where date(occurred_at, '-3 hours') <= date('now', '-3 hours', '-30 days')
            and exists (
              select 1 from daily_metrics dm
              where dm.tracker_site_id = events.tracker_site_id
                and dm.metric_date = date(events.occurred_at, '-3 hours')
            );
        `)
      ])
      console.log('Limpeza de retenção de 30 dias concluída com segurança.')
    }
  } catch (err) {
    console.error('Falha na consolidação diária. Limpeza NÃO foi executada:', err)
  }
}

export async function runMonthlyConsolidationAndRetention(env: Env): Promise<void> {
  const today = isoDateInTimeZone(new Date(), ANALYTICS_TIMEZONE)
  // Mantém os seis meses correntes em granularidade diária. O mês que sai
  // dessa janela passa a ser consultado exclusivamente no consolidado mensal.
  const dailyCutoff = shiftMonths(today, -5)
  const monthlyCutoff = shiftMonths(today, -26)
  const statements: D1Statement[] = []
  const monthlyRebuildStatements: D1Statement[] = []
  const add = (sql: string, ...values: unknown[]) => statements.push(env.ANALIZI_EVENTS.prepare(sql).bind(...values))
  const rebuildAdd = (sql: string, ...values: unknown[]) => monthlyRebuildStatements.push(env.ANALIZI_EVENTS.prepare(sql).bind(...values))

  // Rastreador: consolidação mensal pondera médias por sessões/usuários e soma
  // contagens, preservando a semântica das tabelas diárias.
  add(`insert into monthly_metrics (tracker_site_id, month_start, sessions, users, new_users, page_views, conversions, whatsapp_contacts, sign_ups, form_submits, logins, average_engagement_seconds, exit_rate)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', sum(sessions), sum(users), sum(new_users), sum(page_views), sum(conversions), sum(whatsapp_contacts), sum(sign_ups), sum(form_submits), sum(logins), round(sum(average_engagement_seconds * sessions) / nullif(sum(sessions), 0), 2), round(sum(exit_rate * sessions) / nullif(sum(sessions), 0), 2)
    from daily_metrics where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7)
    on conflict(tracker_site_id, month_start) do update set sessions=excluded.sessions, users=excluded.users, new_users=excluded.new_users, page_views=excluded.page_views, conversions=excluded.conversions, whatsapp_contacts=excluded.whatsapp_contacts, sign_ups=excluded.sign_ups, form_submits=excluded.form_submits, logins=excluded.logins, average_engagement_seconds=excluded.average_engagement_seconds, exit_rate=excluded.exit_rate`, dailyCutoff)
  add(`insert into monthly_sources (tracker_site_id, month_start, source, medium, campaign, users, new_users, sessions, page_views, conversions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', source, medium, campaign, sum(users), sum(new_users), sum(sessions), sum(page_views), sum(conversions)
    from daily_sources where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), source, medium, campaign
    on conflict(tracker_site_id, month_start, source, medium, campaign) do update set users=excluded.users, new_users=excluded.new_users, sessions=excluded.sessions, page_views=excluded.page_views, conversions=excluded.conversions`, dailyCutoff)
  add(`insert into monthly_pages (tracker_site_id, month_start, page_path, page_title, page_views, users, entrances, exits, exit_rate, average_engagement_seconds, average_load_time_ms, conversions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', page_path, max(page_title), sum(page_views), sum(users), sum(entrances), sum(exits), round(sum(exit_rate * page_views) / nullif(sum(page_views), 0), 2), round(sum(average_engagement_seconds * users) / nullif(sum(users), 0), 2), round(sum(average_load_time_ms * page_views) / nullif(sum(page_views), 0), 2), sum(conversions)
    from daily_pages where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), page_path
    on conflict(tracker_site_id, month_start, page_path) do update set page_title=excluded.page_title, page_views=excluded.page_views, users=excluded.users, entrances=excluded.entrances, exits=excluded.exits, exit_rate=excluded.exit_rate, average_engagement_seconds=excluded.average_engagement_seconds, average_load_time_ms=excluded.average_load_time_ms, conversions=excluded.conversions`, dailyCutoff)
  add(`insert into monthly_source_pages (tracker_site_id, month_start, source, page_path, page_views, users)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', source, page_path, sum(page_views), sum(users)
    from daily_source_pages where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), source, page_path
    on conflict(tracker_site_id, month_start, source, page_path) do update set page_views=excluded.page_views, users=excluded.users`, dailyCutoff)
  add(`insert into monthly_button_clicks (tracker_site_id, month_start, page_path, button_label, button_id, destination, contact_intent, is_contact_lead, clicks, sessions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', page_path, button_label, button_id, destination, contact_intent, is_contact_lead, sum(clicks), sum(sessions)
    from daily_button_clicks where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), page_path, button_label, button_id, destination, contact_intent, is_contact_lead
    on conflict(tracker_site_id, month_start, page_path, button_label, button_id, destination, contact_intent, is_contact_lead) do update set clicks=excluded.clicks, sessions=excluded.sessions`, dailyCutoff)
  add(`insert into monthly_contacts (tracker_site_id, month_start, contact_type, page_path, contacts)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', contact_type, page_path, sum(contacts)
    from daily_contacts where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), contact_type, page_path
    on conflict(tracker_site_id, month_start, contact_type, page_path) do update set contacts=excluded.contacts`, dailyCutoff)
  add(`insert into monthly_locations (tracker_site_id, month_start, country, region, city, page_views, users, sessions, conversions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', country, region, city, sum(page_views), sum(users), sum(sessions), sum(conversions)
    from daily_locations where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), country, region, city
    on conflict(tracker_site_id, month_start, country, region, city) do update set page_views=excluded.page_views, users=excluded.users, sessions=excluded.sessions, conversions=excluded.conversions`, dailyCutoff)
  add(`insert into monthly_devices (tracker_site_id, month_start, device_type, browser, sessions, users, new_users, page_views, conversions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', device_type, browser, sum(sessions), sum(users), sum(new_users), sum(page_views), sum(conversions)
    from daily_devices where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), device_type, browser
    on conflict(tracker_site_id, month_start, device_type, browser) do update set sessions=excluded.sessions, users=excluded.users, new_users=excluded.new_users, page_views=excluded.page_views, conversions=excluded.conversions`, dailyCutoff)
  add(`insert into monthly_source_medium_results (tracker_site_id, month_start, source, medium, campaign, device_type, browser, page_path, sessions, page_views, users, new_users, general_clicks, contact_clicks, whatsapp_clicks, sign_ups, form_submits, logins, conversions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', source, medium, campaign, device_type, browser, page_path, sum(sessions), sum(page_views), sum(users), sum(new_users), sum(general_clicks), sum(contact_clicks), sum(whatsapp_clicks), sum(sign_ups), sum(form_submits), sum(logins), sum(conversions)
    from daily_source_medium_results where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), source, medium, campaign, device_type, browser, page_path
    on conflict(tracker_site_id, month_start, source, medium, campaign, device_type, browser, page_path) do update set sessions=excluded.sessions, page_views=excluded.page_views, users=excluded.users, new_users=excluded.new_users, general_clicks=excluded.general_clicks, contact_clicks=excluded.contact_clicks, whatsapp_clicks=excluded.whatsapp_clicks, sign_ups=excluded.sign_ups, form_submits=excluded.form_submits, logins=excluded.logins, conversions=excluded.conversions`, dailyCutoff)
  add(`insert into monthly_conversion_events (tracker_site_id, month_start, source, medium, campaign, device_type, browser, page_path, conversion_type, conversion_name, conversion_stage, conversions, sessions)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', source, medium, campaign, device_type, browser, page_path, conversion_type, conversion_name, conversion_stage, sum(conversions), sum(sessions)
    from daily_conversion_events where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), source, medium, campaign, device_type, browser, page_path, conversion_type, conversion_name, conversion_stage
    on conflict(tracker_site_id, month_start, source, medium, campaign, device_type, browser, page_path, conversion_type, conversion_name, conversion_stage) do update set conversions=excluded.conversions, sessions=excluded.sessions`, dailyCutoff)
  add(`insert into monthly_page_scroll (tracker_site_id, month_start, page_path, device_type, depth_bracket, visitors)
    select tracker_site_id, substr(metric_date, 1, 7) || '-01', page_path, device_type, depth_bracket, sum(visitors)
    from daily_page_scroll where metric_date < ? group by tracker_site_id, substr(metric_date, 1, 7), page_path, device_type, depth_bracket
    on conflict(tracker_site_id, month_start, page_path, device_type, depth_bracket) do update set visitors=excluded.visitors`, dailyCutoff)

  // GA4: mesmas famílias de dados, com médias ponderadas quando a soma
  // simples produziria distorção (duração média e bounce rate).
  add(`insert into ga4_monthly_metrics (supabase_site_id, property_id, month_start, sessions, users, new_users, page_views, key_events, average_session_duration)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', sum(sessions), sum(users), sum(new_users), sum(page_views), sum(key_events), round(sum(average_session_duration * sessions) / nullif(sum(sessions), 0), 2)
    from ga4_daily_metrics where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7)
    on conflict(supabase_site_id, property_id, month_start) do update set sessions=excluded.sessions, users=excluded.users, new_users=excluded.new_users, page_views=excluded.page_views, key_events=excluded.key_events, average_session_duration=excluded.average_session_duration`, dailyCutoff)
  add(`insert into ga4_monthly_source_medium_results (supabase_site_id, property_id, month_start, source, medium, campaign, sessions, page_views, users, new_users, key_events, general_clicks, contact_clicks, whatsapp_clicks, sign_ups, logins, conversions)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', source, medium, campaign, sum(sessions), sum(page_views), sum(users), sum(new_users), sum(key_events), sum(general_clicks), sum(contact_clicks), sum(whatsapp_clicks), sum(sign_ups), sum(logins), sum(conversions)
    from ga4_daily_source_medium_results where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), source, medium, campaign
    on conflict(supabase_site_id, property_id, month_start, source, medium, campaign) do update set sessions=excluded.sessions, page_views=excluded.page_views, users=excluded.users, new_users=excluded.new_users, key_events=excluded.key_events, general_clicks=excluded.general_clicks, contact_clicks=excluded.contact_clicks, whatsapp_clicks=excluded.whatsapp_clicks, sign_ups=excluded.sign_ups, logins=excluded.logins, conversions=excluded.conversions`, dailyCutoff)
  add(`insert into ga4_monthly_pages (supabase_site_id, property_id, month_start, page_path, page_views, users, sessions, key_events, bounce_rate, average_session_duration)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', page_path, sum(page_views), sum(users), sum(sessions), sum(key_events), round(sum(bounce_rate * sessions) / nullif(sum(sessions), 0), 2), round(sum(average_session_duration * sessions) / nullif(sum(sessions), 0), 2)
    from ga4_daily_pages where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), page_path
    on conflict(supabase_site_id, property_id, month_start, page_path) do update set page_views=excluded.page_views, users=excluded.users, sessions=excluded.sessions, key_events=excluded.key_events, bounce_rate=excluded.bounce_rate, average_session_duration=excluded.average_session_duration`, dailyCutoff)
  add(`insert into ga4_monthly_source_pages (supabase_site_id, property_id, month_start, source, landing_page, sessions, users)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', source, landing_page, sum(sessions), sum(users)
    from ga4_daily_source_pages where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), source, landing_page
    on conflict(supabase_site_id, property_id, month_start, source, landing_page) do update set sessions=excluded.sessions, users=excluded.users`, dailyCutoff)
  add(`insert into ga4_monthly_devices (supabase_site_id, property_id, month_start, device_type, browser, sessions, users, new_users, page_views, key_events)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', device_type, browser, sum(sessions), sum(users), sum(new_users), sum(page_views), sum(key_events)
    from ga4_daily_devices where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), device_type, browser
    on conflict(supabase_site_id, property_id, month_start, device_type, browser) do update set sessions=excluded.sessions, users=excluded.users, new_users=excluded.new_users, page_views=excluded.page_views, key_events=excluded.key_events`, dailyCutoff)
  add(`insert into ga4_monthly_locations (supabase_site_id, property_id, month_start, country, region, city, sessions, users, page_views, key_events)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', country, region, city, sum(sessions), sum(users), sum(page_views), sum(key_events)
    from ga4_daily_locations where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), country, region, city
    on conflict(supabase_site_id, property_id, month_start, country, region, city) do update set sessions=excluded.sessions, users=excluded.users, page_views=excluded.page_views, key_events=excluded.key_events`, dailyCutoff)
  add(`insert into ga4_monthly_contacts (supabase_site_id, property_id, month_start, contact_type, page_path, contacts, sessions)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', contact_type, page_path, sum(contacts), sum(sessions)
    from ga4_daily_contacts where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), contact_type, page_path
    on conflict(supabase_site_id, property_id, month_start, contact_type, page_path) do update set contacts=excluded.contacts, sessions=excluded.sessions`, dailyCutoff)
  add(`insert into ga4_monthly_clicks (supabase_site_id, property_id, month_start, dimension_key, page_path, label, button_id, destination, intent, is_contact_lead, clicks, sessions)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', dimension_key, page_path, label, button_id, destination, intent, is_contact_lead, sum(clicks), sum(sessions)
    from ga4_daily_clicks where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), dimension_key
    on conflict(supabase_site_id, property_id, month_start, dimension_key) do update set page_path=excluded.page_path, label=excluded.label, button_id=excluded.button_id, destination=excluded.destination, intent=excluded.intent, is_contact_lead=excluded.is_contact_lead, clicks=excluded.clicks, sessions=excluded.sessions`, dailyCutoff)
  add(`insert into ga4_monthly_conversion_events (supabase_site_id, property_id, month_start, conversion_type, conversion_name, conversion_stage, page_path, conversions, sessions)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', conversion_type, conversion_name, conversion_stage, page_path, sum(conversions), sum(sessions)
    from ga4_daily_conversion_events where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), conversion_type, conversion_name, conversion_stage, page_path
    on conflict(supabase_site_id, property_id, month_start, conversion_type, conversion_name, conversion_stage, page_path) do update set conversions=excluded.conversions, sessions=excluded.sessions`, dailyCutoff)
  add(`insert into ga4_monthly_peak_hours (supabase_site_id, property_id, month_start, day_of_week, hour_of_day, sessions, page_views, key_events)
    select supabase_site_id, property_id, substr(metric_date, 1, 7) || '-01', day_of_week, hour_of_day, sum(sessions), sum(page_views), sum(key_events)
    from ga4_daily_peak_hours where metric_date < ? group by supabase_site_id, property_id, substr(metric_date, 1, 7), day_of_week, hour_of_day
    on conflict(supabase_site_id, property_id, month_start, day_of_week, hour_of_day) do update set sessions=excluded.sessions, page_views=excluded.page_views, key_events=excluded.key_events`, dailyCutoff)

  // Rebuild only months that still have daily source rows. This removes
  // dimensions that disappeared after a reprocess without deleting older
  // monthly history whose daily source rows already expired.
  const monthlyRebuildSpecs: Array<[string, string[]]> = [
    ['monthly_metrics', ['tracker_site_id']],
    ['monthly_sources', ['tracker_site_id']],
    ['monthly_pages', ['tracker_site_id']],
    ['monthly_source_pages', ['tracker_site_id']],
    ['monthly_button_clicks', ['tracker_site_id']],
    ['monthly_contacts', ['tracker_site_id']],
    ['monthly_locations', ['tracker_site_id']],
    ['monthly_devices', ['tracker_site_id']],
    ['monthly_source_medium_results', ['tracker_site_id']],
    ['monthly_conversion_events', ['tracker_site_id']],
    ['monthly_page_scroll', ['tracker_site_id']],
  ]
  for (const [monthlyTable, ownerKeys] of monthlyRebuildSpecs) {
    rebuildAdd(`delete from ${monthlyTable}
      where exists (
        select 1 from daily_metrics d
        where ${ownerKeys.map(key => `d.${key} = ${monthlyTable}.${key}`).join(' and ')}
          and substr(d.metric_date, 1, 7) || '-01' = ${monthlyTable}.month_start
          and d.metric_date < ?
      )`, dailyCutoff)
  }
  const ga4MonthlyRebuildSpecs: Array<[string, string[]]> = [
    ['ga4_monthly_metrics', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_source_medium_results', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_pages', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_source_pages', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_devices', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_locations', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_contacts', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_clicks', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_conversion_events', ['supabase_site_id', 'property_id']],
    ['ga4_monthly_peak_hours', ['supabase_site_id', 'property_id']],
  ]
  for (const [monthlyTable, ownerKeys] of ga4MonthlyRebuildSpecs) {
    rebuildAdd(`delete from ${monthlyTable}
      where exists (
        select 1 from ga4_daily_metrics d
        where ${ownerKeys.map(key => `d.${key} = ${monthlyTable}.${key}`).join(' and ')}
          and substr(d.metric_date, 1, 7) || '-01' = ${monthlyTable}.month_start
          and d.metric_date < ?
      )`, dailyCutoff)
  }

  try {
    await env.ANALIZI_EVENTS.batch([...monthlyRebuildStatements, ...statements])
    const validationSpecs = [
      ['daily_metrics', 'monthly_metrics', ['tracker_site_id']],
      ['daily_sources', 'monthly_sources', ['tracker_site_id', 'source', 'medium', 'campaign']],
      ['daily_pages', 'monthly_pages', ['tracker_site_id', 'page_path']],
      ['daily_source_pages', 'monthly_source_pages', ['tracker_site_id', 'source', 'page_path']],
      ['daily_button_clicks', 'monthly_button_clicks', ['tracker_site_id', 'page_path', 'button_label', 'button_id', 'destination', 'contact_intent', 'is_contact_lead']],
      ['daily_contacts', 'monthly_contacts', ['tracker_site_id', 'contact_type', 'page_path']],
      ['daily_locations', 'monthly_locations', ['tracker_site_id', 'country', 'region', 'city']],
      ['daily_devices', 'monthly_devices', ['tracker_site_id', 'device_type', 'browser']],
      ['daily_source_medium_results', 'monthly_source_medium_results', ['tracker_site_id', 'source', 'medium', 'campaign', 'device_type', 'browser', 'page_path']],
      ['daily_conversion_events', 'monthly_conversion_events', ['tracker_site_id', 'source', 'medium', 'campaign', 'device_type', 'browser', 'page_path', 'conversion_type', 'conversion_name', 'conversion_stage']],
      ['daily_page_scroll', 'monthly_page_scroll', ['tracker_site_id', 'page_path', 'device_type', 'depth_bracket']],
      ['ga4_daily_metrics', 'ga4_monthly_metrics', ['supabase_site_id', 'property_id']],
      ['ga4_daily_source_medium_results', 'ga4_monthly_source_medium_results', ['supabase_site_id', 'property_id', 'source', 'medium', 'campaign']],
      ['ga4_daily_pages', 'ga4_monthly_pages', ['supabase_site_id', 'property_id', 'page_path']],
      ['ga4_daily_source_pages', 'ga4_monthly_source_pages', ['supabase_site_id', 'property_id', 'source', 'landing_page']],
      ['ga4_daily_devices', 'ga4_monthly_devices', ['supabase_site_id', 'property_id', 'device_type', 'browser']],
      ['ga4_daily_locations', 'ga4_monthly_locations', ['supabase_site_id', 'property_id', 'country', 'region', 'city']],
      ['ga4_daily_contacts', 'ga4_monthly_contacts', ['supabase_site_id', 'property_id', 'contact_type', 'page_path']],
      ['ga4_daily_clicks', 'ga4_monthly_clicks', ['supabase_site_id', 'property_id', 'dimension_key']],
      ['ga4_daily_conversion_events', 'ga4_monthly_conversion_events', ['supabase_site_id', 'property_id', 'conversion_type', 'conversion_name', 'conversion_stage', 'page_path']],
      ['ga4_daily_peak_hours', 'ga4_monthly_peak_hours', ['supabase_site_id', 'property_id', 'day_of_week', 'hour_of_day']],
    ] as Array<[string, string, string[]]>
    const validation = await env.ANALIZI_EVENTS.batch(validationSpecs.map(([dailyTable, monthlyTable, keys]) => {
      const keyMatch = keys.map(key => `m.${key}=d.${key}`).join(' and ')
      return env.ANALIZI_EVENTS.prepare(`select count(*) as invalid from ${dailyTable} d where d.metric_date < ? and not exists (select 1 from ${monthlyTable} m where ${keyMatch} and m.month_start=substr(d.metric_date, 1, 7) || '-01')`).bind(dailyCutoff)
    })) as Array<{ results?: Array<{ invalid: number }> }>
    const invalidRows = validation.reduce((sum, result) => sum + Number(result.results?.[0]?.invalid || 0), 0)
    if (invalidRows > 0) throw new Error(`Validação mensal falhou para ${invalidRows} linhas diárias.`)

    const dailyTables = ['daily_metrics', 'daily_sources', 'daily_pages', 'daily_source_pages', 'daily_button_clicks', 'daily_contacts', 'daily_locations', 'daily_devices', 'daily_source_medium_results', 'daily_conversion_events', 'daily_page_scroll']
    const ga4DailyTables = ['ga4_daily_metrics', 'ga4_daily_source_medium_results', 'ga4_daily_pages', 'ga4_daily_source_pages', 'ga4_daily_devices', 'ga4_daily_locations', 'ga4_daily_contacts', 'ga4_daily_clicks', 'ga4_daily_conversion_events', 'ga4_daily_peak_hours']
    await env.ANALIZI_EVENTS.batch([
      ...dailyTables.map(table => env.ANALIZI_EVENTS.prepare(`delete from ${table} where metric_date < ?`).bind(dailyCutoff)),
      ...ga4DailyTables.map(table => env.ANALIZI_EVENTS.prepare(`delete from ${table} where metric_date < ?`).bind(dailyCutoff)),
      env.ANALIZI_EVENTS.prepare('delete from monthly_event_usage where usage_month < ?').bind(monthlyCutoff.slice(0, 7)),
      ...['monthly_metrics', 'monthly_sources', 'monthly_pages', 'monthly_source_pages', 'monthly_button_clicks', 'monthly_contacts', 'monthly_locations', 'monthly_devices', 'monthly_source_medium_results', 'monthly_conversion_events', 'monthly_page_scroll'].map(table => env.ANALIZI_EVENTS.prepare(`delete from ${table} where month_start < ?`).bind(monthlyCutoff)),
      ...['ga4_monthly_metrics', 'ga4_monthly_source_medium_results', 'ga4_monthly_pages', 'ga4_monthly_source_pages', 'ga4_monthly_devices', 'ga4_monthly_locations', 'ga4_monthly_contacts', 'ga4_monthly_clicks', 'ga4_monthly_conversion_events', 'ga4_monthly_peak_hours'].map(table => env.ANALIZI_EVENTS.prepare(`delete from ${table} where month_start < ?`).bind(monthlyCutoff)),
    ])
    console.log('monthly_consolidation_success', JSON.stringify({ dailyCutoff, monthlyCutoff }))
  } catch (error) {
    console.error('monthly_consolidation_failed', error)
  }
}
