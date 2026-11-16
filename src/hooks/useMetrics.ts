import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useFilters, getActiveCategories, channelsKey, classifyUtm, utmOrClause, type SaleCategory } from './useFilters'
import { startOfDayUTC, endOfDayUTC } from '@/lib/dates'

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

/** Valor total + por canal (sem RMKT) */
export interface ChannelSplit {
  total: number
  sms:   number
  email: number
}

/**
 * Chave do lead, a mesma nos dois canais (muitas linhas de SMS não têm e-mail):
 * últimos 10 dígitos do telefone; sem telefone válido, o e-mail.
 */
function leadKey(row: { number?: string | null; email?: string | null }): string | null {
  const digits = String(row.number ?? '').replace(/\D/g, '')
  if (digits.length >= 10) return digits.slice(-10)
  const email = String(row.email ?? '').trim().toLowerCase()
  return email || null
}

const CART_EVENT_SMS   = 'abandoned_cart_01_SMS'
const CART_EVENT_EMAIL = 'abandoned_cart_01_EMAIL'

interface CartRow { Event: string; email: string | null; number: string | null }

/**
 * Linhas do 1º disparo (SMS e e-mail) no período, sem os envios marcados com ignorar_envio.
 * Se a API devolver menos linhas que o total (limite de linhas do servidor), busca o restante em páginas.
 */
async function fetchCartRows(from: string, to: string): Promise<CartRow[]> {
  const query = () =>
    supabase
      .from('tailgrab_nutra_eua_CRM')
      .select('Event, email, number', { count: 'exact' })
      .gte('created_at', from).lte('created_at', to)
      .in('Event', [CART_EVENT_SMS, CART_EVENT_EMAIL])
      .eq('ignorar_envio', false)
      .order('id', { ascending: true })

  const first = await query().limit(50000)
  if (first.error) throw first.error

  const rows  = (first.data ?? []) as CartRow[]
  const total = first.count ?? rows.length
  const page  = rows.length

  while (page > 0 && rows.length < total) {
    const next = await query().range(rows.length, rows.length + page - 1)
    if (next.error) throw next.error
    const chunk = (next.data ?? []) as CartRow[]
    if (chunk.length === 0) break
    rows.push(...chunk)
  }

  return rows
}

export interface DashboardMetrics {
  carrinhosAbandonados: ChannelSplit // leads únicos; ignora RMKT e o filtro de canal
  disparosFeitos:       Breakdown
  vendasRecuperadas:    Breakdown
  taxaConversao:        ChannelSplit // vendas recuperadas / carrinhos abandonados (RMKT não tem base)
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
  disparosFeitos:    zeroBreakdown(),
  vendasRecuperadas: zeroBreakdown(),
  taxaConversao:     { total: 0, sms: 0, email: 0 },
  ticketMedio:       zeroBreakdown(),
  receitaRecuperada: zeroBreakdown(),
  comissaoLumix: 0,
  front: zeroFront(),
}

const CATEGORIES: SaleCategory[] = ['sms', 'email', 'rmktSms', 'rmktEmail']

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
        const from = startOfDayUTC(dateFrom)
        const to   = endOfDayUTC(dateTo)
        const active = getActiveCategories(channels)

        // ignorar_envio = true marca envios do 1º disparo feitos a leads que compraram em até 10 min
        // (período anterior ao atraso de 10 min no n8n). Esses não contam como disparo nem como carrinho.
        const countEvent = (pattern: string) =>
          supabase
            .from('tailgrab_nutra_eua_CRM')
            .select('id', { count: 'exact', head: true })
            .gte('created_at', from).lte('created_at', to)
            .ilike('Event', pattern)
            .eq('ignorar_envio', false)

        // Carrinhos abandonados — leads únicos do 1º disparo (SMS e e-mail). NÃO entra RMKT.
        const cartPromise = fetchCartRows(from, to)

        // Disparos tradicionais (abandoned_cart_XX_SMS / _EMAIL)
        const smsDisparosPromise   = countEvent('%abandoned_cart%SMS%')
        const emailDisparosPromise = countEvent('%abandoned_cart%EMAIL%')

        // Disparos de remarketing (eventos contendo RMKT + canal)
        const rmktSmsDisparosPromise   = countEvent('%RMKT%SMS%')
        const rmktEmailDisparosPromise = countEvent('%RMKT%EMAIL%')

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
          cartRows,
          smsDisRes, emailDisRes, rmktSmsDisRes, rmktEmailDisRes,
          salesRes, frontRes,
        ] = await Promise.all([
          cartPromise,
          smsDisparosPromise, emailDisparosPromise, rmktSmsDisparosPromise, rmktEmailDisparosPromise,
          salesPromise, frontPromise,
        ])

        if (salesRes.error) throw salesRes.error
        if (frontRes.error) throw frontRes.error

        if (cancelled) return

        // Um lead que recebeu SMS e e-mail conta 1 no total, 1 em SMS e 1 em Email
        // (por isso sms + email pode ser maior que o total).
        const cartSmsLeads   = new Set<string>()
        const cartEmailLeads = new Set<string>()
        const cartAllLeads   = new Set<string>()
        cartRows.forEach((r) => {
          const key = leadKey(r)
          if (!key) return
          if (r.Event === CART_EVENT_SMS) cartSmsLeads.add(key)
          else if (r.Event === CART_EVENT_EMAIL) cartEmailLeads.add(key)
          else return
          cartAllLeads.add(key)
        })
        const carrinhosAbandonados: ChannelSplit = {
          total: cartAllLeads.size,
          sms:   cartSmsLeads.size,
          email: cartEmailLeads.size,
        }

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

        setMetrics({
          carrinhosAbandonados,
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
          // Taxa = vendas recuperadas / carrinhos abandonados (leads únicos).
          // Total usa a base do filtro: só SMS → carrinhos SMS; só Email → carrinhos Email; os dois → total.
          // RMKT não parte de carrinho abandonado, então não tem taxa (filtro só RMKT → base 0).
          taxaConversao: {
            total: taxa(
              totalVendas,
              active.has('sms') && active.has('email') ? carrinhosAbandonados.total
                : active.has('sms')   ? carrinhosAbandonados.sms
                : active.has('email') ? carrinhosAbandonados.email
                : 0,
            ),
            sms:   taxa(vendas.sms,   carrinhosAbandonados.sms),
            email: taxa(vendas.email, carrinhosAbandonados.email),
          },
          comissaoLumix: comissao,
          front,
        })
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
