import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import {
  useFilters, getActiveCategories, channelsKey, classifyUtm, utmOrClause,
  type ChannelOption, type SaleCategory,
} from './useFilters'
import { startOfDayUTC, endOfDayUTC } from '@/lib/dates'
import { fetchEventRows, leadKey, parseRmktEvent, RMKT_EVENTS_LIKE, type EventRow } from '@/lib/leadEvents'

function parseDollar(val: any): number {
  if (val === null || val === undefined || val === '') return 0
  const n = parseFloat(String(val).replace(/[^0-9.]/g, ''))
  return isNaN(n) ? 0 : n
}

export interface Breakdown {
  total:     number
  sms:       number
  email:     number
  rmktSms:   number
  rmktEmail: number
}

/** Faturamento do FRONT no período, separado por order_type, e a recuperação sobre ele */
export interface FrontRevenue {
  total:             number // $ de todas as vendas FRONT
  recorrencia:       number // $ das FRONT com order_type = 'subscription'
  novas:             number // $ das FRONT com order_type = 'new_order'
  semClass:          number // $ das FRONT sem order_type (vendas anteriores a 09/11/2026)
  totalVendas:       number
  recorrenciaVendas: number
  novasVendas:       number
  semClassVendas:    number
  recuperado:        number // receita recuperada (SMS + EMAIL + RMKT) respeitando o filtro de canal
  pctSobreTotal:     number // recuperado / total * 100
  pctSobreNovas:     number // recuperado / novas * 100 (0 quando não há vendas novas)
}

/** Leads únicos: total + por canal. Quem aparece nos dois canais conta 1 no total e 1 em cada canal */
export interface ChannelSplit {
  total: number
  sms:   number
  email: number
}

/** Taxas de conversão do card (em %) */
export interface ConversionRates {
  total:     number // número grande, já na base do filtro de canal
  sms:       number // vendas SMS / carrinhos SMS
  email:     number // vendas Email / carrinhos Email
  rmkt:      number // vendas RMKT / leads que receberam remarketing
  rmktSms:   number // vendas RMKT SMS / leads que receberam remarketing por SMS
  rmktEmail: number // vendas RMKT Email / leads que receberam remarketing por e-mail
}

const CART_EVENT_SMS   = 'abandoned_cart_01_SMS'
const CART_EVENT_EMAIL = 'abandoned_cart_01_EMAIL'

/** Conta leads únicos por canal a partir das linhas de disparo; linhas sem chave ou sem canal são ignoradas */
function countLeads(rows: EventRow[], channelOf: (event: string) => 'sms' | 'email' | null): ChannelSplit {
  const sms   = new Set<string>()
  const email = new Set<string>()
  const all   = new Set<string>()
  rows.forEach((r) => {
    const key     = leadKey(r)
    const channel = channelOf(r.Event)
    if (!key || !channel) return
    ;(channel === 'sms' ? sms : email).add(key)
    all.add(key)
  })
  return { total: all.size, sms: sms.size, email: email.size }
}

export interface DashboardMetrics {
  carrinhosAbandonados: ChannelSplit // leads únicos do 1º disparo; ignora RMKT e o filtro de canal
  rmktLeads:            ChannelSplit // leads únicos que receberam remarketing; ignora o filtro de canal
  disparosFeitos:       Breakdown
  vendasRecuperadas:    Breakdown
  taxaConversao:        ConversionRates
  ticketMedio:          Breakdown
  receitaRecuperada:    Breakdown
  comissaoLumix:        number // 13% da receita total (recuperada + RMKT)
  front:                FrontRevenue
}

const zeroBreakdown = (): Breakdown => ({ total: 0, sms: 0, email: 0, rmktSms: 0, rmktEmail: 0 })

const zeroFront = (): FrontRevenue => ({
  total: 0, recorrencia: 0, novas: 0, semClass: 0,
  totalVendas: 0, recorrenciaVendas: 0, novasVendas: 0, semClassVendas: 0,
  recuperado: 0, pctSobreTotal: 0, pctSobreNovas: 0,
})

const zero: DashboardMetrics = {
  carrinhosAbandonados: { total: 0, sms: 0, email: 0 },
  rmktLeads:            { total: 0, sms: 0, email: 0 },
  disparosFeitos:    zeroBreakdown(),
  vendasRecuperadas: zeroBreakdown(),
  taxaConversao:     { total: 0, sms: 0, email: 0, rmkt: 0, rmktSms: 0, rmktEmail: 0 },
  ticketMedio:       zeroBreakdown(),
  receitaRecuperada: zeroBreakdown(),
  comissaoLumix: 0,
  front: zeroFront(),
}

const CATEGORIES: SaleCategory[] = ['sms', 'email', 'rmktSms', 'rmktEmail']

/** Busca e calcula as métricas dos cards para o período e o filtro de canal */
export async function loadMetrics(
  dateFrom: string,
  dateTo: string,
  channels: ChannelOption[],
): Promise<DashboardMetrics> {
  const from = startOfDayUTC(dateFrom)
  const to   = endOfDayUTC(dateTo)
  const active = getActiveCategories(channels)

  // ignorar_envio = true marca envios do 1º disparo feitos a leads que compraram em até 10 min
  // (período anterior ao atraso de 10 min no n8n). Esses não contam como disparo nem como carrinho.
  const countBase = () =>
    supabase
      .from('tailgrab_nutra_eua_CRM')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', from).lte('created_at', to)
      .eq('ignorar_envio', false)

  // Carrinhos abandonados — leads únicos do 1º disparo (SMS e e-mail). NÃO entra RMKT.
  const cartPromise = fetchEventRows(from, to, { in: [CART_EVENT_SMS, CART_EVENT_EMAIL] })

  // Leads que receberam o remarketing automático (Event rmkt_NN_CANAL)
  const rmktLeadsPromise = fetchEventRows(from, to, { like: RMKT_EVENTS_LIKE })

  // Disparos tradicionais (abandoned_cart_XX_SMS / _EMAIL)
  const smsDisparosPromise   = countBase().ilike('Event', '%abandoned_cart%SMS%')
  const emailDisparosPromise = countBase().ilike('Event', '%abandoned_cart%EMAIL%')

  // Disparos de remarketing automático (rmkt_NN_SMS / rmkt_NN_EMAIL) — não começam com abandoned_cart
  const rmktSmsDisparosPromise   = countBase().like('Event', 'rmkt_%_SMS')
  const rmktEmailDisparosPromise = countBase().like('Event', 'rmkt_%_EMAIL')

  // Vendas: SMS + EMAIL/EMAIL_AC_* + SMS_RMKT + EMAIL_RMKT (sempre busca tudo; o filtro zera o que não é relevante)
  const salesPromise = supabase
    .from('tailgrab_nutra_eua_CRM')
    .select('"($)", utm_source')
    .gte('created_at', from).lte('created_at', to)
    .eq('Event', 'order_paid')
    .or(utmOrClause(['SMS', 'EMAIL_AC', 'SMS_RMKT', 'EMAIL_RMKT']))
    .limit(50000)

  const frontPromise = supabase
    .from('tailgrab_nutra_eua_CRM')
    .select('"($)", order_type')
    .gte('created_at', from).lte('created_at', to)
    .eq('Event', 'order_paid')
    .eq('utm_source', 'FRONT')
    .limit(50000)

  const [
    cartRows, rmktRows,
    smsDisRes, emailDisRes, rmktSmsDisRes, rmktEmailDisRes,
    salesRes, frontRes,
  ] = await Promise.all([
    cartPromise, rmktLeadsPromise,
    smsDisparosPromise, emailDisparosPromise, rmktSmsDisparosPromise, rmktEmailDisparosPromise,
    salesPromise, frontPromise,
  ])

  if (salesRes.error) throw salesRes.error
  if (frontRes.error) throw frontRes.error

  const carrinhosAbandonados = countLeads(cartRows, (ev) =>
    ev === CART_EVENT_SMS ? 'sms' : ev === CART_EVENT_EMAIL ? 'email' : null,
  )
  const rmktLeads = countLeads(rmktRows, (ev) => {
    const parsed = parseRmktEvent(ev)
    return parsed ? (parsed.channel === 'SMS' ? 'sms' : 'email') : null
  })

  // Breakdowns brutos (sempre calculados)
  const disparosRaw: Record<SaleCategory, number> = {
    sms:       (smsDisRes as any).count ?? 0,
    email:     (emailDisRes as any).count ?? 0,
    rmktSms:   (rmktSmsDisRes as any).count ?? 0,
    rmktEmail: (rmktEmailDisRes as any).count ?? 0,
  }

  const vendasRaw:  Record<SaleCategory, number> = { sms: 0, email: 0, rmktSms: 0, rmktEmail: 0 }
  const receitaRaw: Record<SaleCategory, number> = { sms: 0, email: 0, rmktSms: 0, rmktEmail: 0 }
  ;((salesRes.data ?? []) as any[]).forEach((r) => {
    const cat = classifyUtm(r.utm_source)
    if (!cat) return
    vendasRaw[cat]++
    receitaRaw[cat] += parseDollar(r['($)'])
  })

  // Aplica o filtro de canal: categorias inativas viram 0
  const pick = (raw: Record<SaleCategory, number>): Record<SaleCategory, number> => ({
    sms:       active.has('sms')       ? raw.sms       : 0,
    email:     active.has('email')     ? raw.email     : 0,
    rmktSms:   active.has('rmktSms')   ? raw.rmktSms   : 0,
    rmktEmail: active.has('rmktEmail') ? raw.rmktEmail : 0,
  })
  const sum = (b: Record<SaleCategory, number>) => CATEGORIES.reduce((acc, c) => acc + b[c], 0)

  const disparos = pick(disparosRaw)
  const vendas   = pick(vendasRaw)
  const receita  = pick(receitaRaw)

  const totalDisparos = sum(disparos)
  const totalVendas   = sum(vendas)
  const totalReceita  = sum(receita)

  const ticket = (v: number, r: number) => (v > 0 ? r / v : 0)
  const taxa   = (v: number, base: number) => (base > 0 ? (v / base) * 100 : 0)

  // 13% sobre a receita total (recuperada + RMKT) permitida pelo filtro
  const comissao = totalReceita * 0.13

  // FRONT separado por order_type: recorrência (subscription) x vendas novas (new_order).
  // order_type vazio = venda anterior a 09/11/2026, quando o n8n ainda não classificava.
  const front = zeroFront()
  ;((frontRes.data ?? []) as any[]).forEach((r) => {
    const valor = parseDollar(r['($)'])
    const tipo  = String(r.order_type ?? '').trim().toLowerCase()
    front.total += valor
    front.totalVendas++
    if (tipo === 'subscription') {
      front.recorrencia += valor
      front.recorrenciaVendas++
    } else if (tipo === 'new_order') {
      front.novas += valor
      front.novasVendas++
    } else {
      front.semClass += valor
      front.semClassVendas++
    }
  })
  front.recuperado    = totalReceita
  front.pctSobreTotal = front.total > 0 ? (totalReceita / front.total) * 100 : 0
  front.pctSobreNovas = front.novas > 0 ? (totalReceita / front.novas) * 100 : 0

  // Taxa de conversão.
  // Filtro com carrinho (Todos, SMS, Email, SMS + Email): vendas de carrinho (SMS + Email) / carrinhos
  // abandonados, na base do filtro (só SMS → carrinhos SMS; só Email → carrinhos Email; os dois → total).
  // Vendas de remarketing NÃO entram nesse número: no filtro Todos elas aparecem só no rodapé (RMKT: X%).
  // Filtro com Remarketing: vendas de remarketing / leads que receberam o remarketing do canal.
  const cartAtivo  = active.has('sms') || active.has('email')
  const vendasCart = vendas.sms + vendas.email
  const vendasRmkt = vendas.rmktSms + vendas.rmktEmail
  const baseCart =
    active.has('sms') && active.has('email') ? carrinhosAbandonados.total
      : active.has('sms')   ? carrinhosAbandonados.sms
      : active.has('email') ? carrinhosAbandonados.email
      : 0
  const baseRmkt =
    active.has('rmktSms') && active.has('rmktEmail') ? rmktLeads.total
      : active.has('rmktSms')   ? rmktLeads.sms
      : active.has('rmktEmail') ? rmktLeads.email
      : 0

  return {
    carrinhosAbandonados,
    rmktLeads,
    disparosFeitos:    { total: totalDisparos, ...disparos },
    vendasRecuperadas: { total: totalVendas,   ...vendas },
    receitaRecuperada: { total: totalReceita,  ...receita },
    ticketMedio: {
      total:     ticket(totalVendas,      totalReceita),
      sms:       ticket(vendas.sms,       receita.sms),
      email:     ticket(vendas.email,     receita.email),
      rmktSms:   ticket(vendas.rmktSms,   receita.rmktSms),
      rmktEmail: ticket(vendas.rmktEmail, receita.rmktEmail),
    },
    taxaConversao: {
      total:     cartAtivo ? taxa(vendasCart, baseCart) : taxa(vendasRmkt, baseRmkt),
      sms:       taxa(vendas.sms,       carrinhosAbandonados.sms),
      email:     taxa(vendas.email,     carrinhosAbandonados.email),
      rmkt:      taxa(vendasRmkt,       baseRmkt),
      rmktSms:   taxa(vendas.rmktSms,   rmktLeads.sms),
      rmktEmail: taxa(vendas.rmktEmail, rmktLeads.email),
    },
    comissaoLumix: comissao,
    front,
  }
}

export function useMetrics() {
  const { dateFrom, dateTo, channels } = useFilters()
  const chKey = channelsKey(channels)
  const [metrics, setMetrics] = useState<DashboardMetrics>(zero)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const result = await loadMetrics(dateFrom, dateTo, channels)
        if (!cancelled) setMetrics(result)
      } catch (e: any) {
        if (!cancelled) setError(e.message ?? 'Erro ao buscar dados')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, chKey])

  return { metrics, loading, error }
}
