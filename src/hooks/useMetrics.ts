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

/** Valor total + por canal, já respeitando o filtro de canal (canal fora do filtro fica 0) */
export interface ChannelSplit {
  total: number
  sms:   number
  email: number
}

/** Métricas do card "Remarketing" (disparos rmkt_NN_CANAL e vendas SMS_RMKT / EMAIL_RMKT) */
export interface RemarketingMetrics {
  disparos:    ChannelSplit
  vendas:      ChannelSplit
  conversao:   ChannelSplit // vendas de remarketing / leads únicos que receberam remarketing (%)
  ticketMedio: ChannelSplit // receita de remarketing / vendas de remarketing
  receita:     ChannelSplit
  leads:       ChannelSplit // leads únicos que receberam remarketing (quem recebeu nos dois canais conta 1 no total)
}

const CART_EVENT_SMS   = 'abandoned_cart_01_SMS'
const CART_EVENT_EMAIL = 'abandoned_cart_01_EMAIL'
/** 1º disparo de carrinho de recompra (cliente que já tinha comprado) — conta como carrinho e disparo do canal */
const RECOMPRA_EVENT_SMS   = 'recompra_01_SMS'
const RECOMPRA_EVENT_EMAIL = 'recompra_01_EMAIL'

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
  disparosFeitos:       ChannelSplit // só disparos de carrinho
  vendasRecuperadas:    Breakdown    // total = carrinho + remarketing
  taxaConversao:        ChannelSplit // vendas de carrinho / carrinhos abandonados (%)
  ticketMedio:          ChannelSplit // só vendas de carrinho
  receitaRecuperada:    Breakdown    // total = carrinho + remarketing
  comissaoLumix:        number // 13% da receita total (recuperada + RMKT)
  front:                FrontRevenue
  remarketing:          RemarketingMetrics
}

const zeroBreakdown = (): Breakdown => ({ total: 0, sms: 0, email: 0, rmktSms: 0, rmktEmail: 0 })
const zeroSplit = (): ChannelSplit => ({ total: 0, sms: 0, email: 0 })

const zeroFront = (): FrontRevenue => ({
  total: 0, recorrencia: 0, novas: 0, semClass: 0,
  totalVendas: 0, recorrenciaVendas: 0, novasVendas: 0, semClassVendas: 0,
  recuperado: 0, pctSobreTotal: 0, pctSobreNovas: 0,
})

const zero: DashboardMetrics = {
  carrinhosAbandonados: zeroSplit(),
  disparosFeitos:    zeroSplit(),
  vendasRecuperadas: zeroBreakdown(),
  taxaConversao:     zeroSplit(),
  ticketMedio:       zeroSplit(),
  receitaRecuperada: zeroBreakdown(),
  comissaoLumix: 0,
  front: zeroFront(),
  remarketing: {
    disparos: zeroSplit(), vendas: zeroSplit(), conversao: zeroSplit(),
    ticketMedio: zeroSplit(), receita: zeroSplit(), leads: zeroSplit(),
  },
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
  const cartPromise = fetchEventRows(from, to, { in: [CART_EVENT_SMS, CART_EVENT_EMAIL, RECOMPRA_EVENT_SMS, RECOMPRA_EVENT_EMAIL] })

  // Leads que receberam o remarketing automático (Event rmkt_NN_CANAL)
  const rmktLeadsPromise = fetchEventRows(from, to, { like: RMKT_EVENTS_LIKE })

  // Disparos tradicionais (abandoned_cart_XX_CANAL) + carrinhos de recompra (recompra_XX_CANAL)
  const smsDisparosPromise   = countBase().or('Event.ilike.*abandoned_cart*SMS*,Event.like.recompra_*_SMS')
  const emailDisparosPromise = countBase().or('Event.ilike.*abandoned_cart*EMAIL*,Event.like.recompra_*_EMAIL')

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
    ev === CART_EVENT_SMS || ev === RECOMPRA_EVENT_SMS ? 'sms'
      : ev === CART_EVENT_EMAIL || ev === RECOMPRA_EVENT_EMAIL ? 'email' : null,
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

  // Vendas Recuperadas e Valor Recuperado somam carrinho + remarketing; os demais cards são só carrinho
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

  // Carrinho e remarketing têm bases diferentes de leads únicos. Com os dois canais no filtro a base é o
  // total (quem recebeu SMS e e-mail conta 1); com um canal só, a base é a daquele canal.
  const smsAtivo   = active.has('sms')
  const emailAtivo = active.has('email')
  const baseDoFiltro = (leads: ChannelSplit) =>
    smsAtivo && emailAtivo ? leads.total : smsAtivo ? leads.sms : emailAtivo ? leads.email : 0

  const vendasCart  = vendas.sms + vendas.email
  const receitaCart = receita.sms + receita.email
  const vendasRmkt  = vendas.rmktSms + vendas.rmktEmail
  const receitaRmkt = receita.rmktSms + receita.rmktEmail

  return {
    carrinhosAbandonados,
    disparosFeitos:    { total: disparos.sms + disparos.email, sms: disparos.sms, email: disparos.email },
    vendasRecuperadas: { total: totalVendas,  ...vendas },
    receitaRecuperada: { total: totalReceita, ...receita },
    // Ticket médio e taxa de conversão: só vendas de carrinho (remarketing tem card próprio)
    ticketMedio: {
      total: ticket(vendasCart,   receitaCart),
      sms:   ticket(vendas.sms,   receita.sms),
      email: ticket(vendas.email, receita.email),
    },
    taxaConversao: {
      total: taxa(vendasCart,   baseDoFiltro(carrinhosAbandonados)),
      sms:   taxa(vendas.sms,   carrinhosAbandonados.sms),
      email: taxa(vendas.email, carrinhosAbandonados.email),
    },
    comissaoLumix: comissao,
    front,
    remarketing: {
      disparos: { total: disparos.rmktSms + disparos.rmktEmail, sms: disparos.rmktSms, email: disparos.rmktEmail },
      vendas:   { total: vendasRmkt,  sms: vendas.rmktSms,  email: vendas.rmktEmail },
      receita:  { total: receitaRmkt, sms: receita.rmktSms, email: receita.rmktEmail },
      conversao: {
        total: taxa(vendasRmkt,       baseDoFiltro(rmktLeads)),
        sms:   taxa(vendas.rmktSms,   rmktLeads.sms),
        email: taxa(vendas.rmktEmail, rmktLeads.email),
      },
      ticketMedio: {
        total: ticket(vendasRmkt,       receitaRmkt),
        sms:   ticket(vendas.rmktSms,   receita.rmktSms),
        email: ticket(vendas.rmktEmail, receita.rmktEmail),
      },
      leads: {
        total: baseDoFiltro(rmktLeads),
        sms:   smsAtivo   ? rmktLeads.sms   : 0,
        email: emailAtivo ? rmktLeads.email : 0,
      },
    },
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
