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

export interface DashboardMetrics {
  carrinhosAbandonados: number // ignora RMKT
  disparosFeitos:       Breakdown
  vendasRecuperadas:    Breakdown
  taxaConversao:        Breakdown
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
  carrinhosAbandonados: 0,
  disparosFeitos:    zeroBreakdown(),
  vendasRecuperadas: zeroBreakdown(),
  taxaConversao:     zeroBreakdown(),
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

        // Carrinhos abandonados — apenas primeiro disparo SMS (evita duplicidade). NÃO entra RMKT.
        const cartPromise = supabase
          .from('tailgrab_nutra_eua_CRM')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', from).lte('created_at', to)
          .eq('Event', 'abandoned_cart_01_SMS')
          .eq('ignorar_envio', false)

        const cartEmailPromise = supabase
          .from('tailgrab_nutra_eua_CRM')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', from).lte('created_at', to)
          .eq('Event', 'abandoned_cart_01_EMAIL')
          .eq('ignorar_envio', false)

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
          cartRes, cartEmailRes,
          smsDisRes, emailDisRes, rmktSmsDisRes, rmktEmailDisRes,
          salesRes, frontRes,
        ] = await Promise.all([
          cartPromise, cartEmailPromise,
          smsDisparosPromise, emailDisparosPromise, rmktSmsDisparosPromise, rmktEmailDisparosPromise,
          salesPromise, frontPromise,
        ])

        if (salesRes.error) throw salesRes.error
        if (frontRes.error) throw frontRes.error

        if (cancelled) return

        const carrinhosAbandonados = (cartRes as any).count ?? 0
        const cartSms   = carrinhosAbandonados
        const cartEmail = (cartEmailRes as any).count ?? 0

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
          // Base da taxa: carrinhos abandonados do canal (RMKT reaborda os mesmos leads)
          // Total = média ponderada dos canais ativos: vendas totais / (carrinhos SMS + carrinhos e-mail)
          taxaConversao: {
            total:     taxa(totalVendas, (active.has('sms') || active.has('rmktSms') ? cartSms : 0) + (active.has('email') || active.has('rmktEmail') ? cartEmail : 0)),
            sms:       taxa(vendas.sms,       cartSms),
            email:     taxa(vendas.email,     cartEmail),
            rmktSms:   taxa(vendas.rmktSms,   cartSms),
            rmktEmail: taxa(vendas.rmktEmail, cartEmail),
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
