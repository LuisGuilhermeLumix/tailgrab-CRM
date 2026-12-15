import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import {
  useFilters, getUtmFilter, getActiveCategories, utmOrClause, classifyUtm, channelsKey,
  type ChannelOption, type SaleCategory,
} from './useFilters'
import { startOfDayUTC, endOfDayUTC } from '@/lib/dates'
import { fetchEventRows, parseRmktEvent, RMKT_EVENTS_LIKE } from '@/lib/leadEvents'
import { normalizeStep } from '@/lib/sources'

function parseDollar(val: any): number {
  if (val === null || val === undefined || val === '') return 0
  const n = parseFloat(String(val).replace(/[^0-9.]/g, ''))
  return isNaN(n) ? 0 : n
}

export type SequenceChannel = 'SMS' | 'Email'

/**
 * cart    = mensagem da sequência de carrinho abandonado (sempre visível)
 * rmkt    = mensagem de remarketing automático (fica no grupo recolhível "Remarketing")
 * unknown = vendas sem mensagem identificada ("Sem identificação")
 */
export type SequenceKind = 'cart' | 'rmkt' | 'unknown'

export interface SequenceRow {
  key:       string
  label:     string
  channel:   SequenceChannel
  kind:      SequenceKind
  /** null = venda sem mensagem identificada, não tem disparo para comparar */
  disparos:  number | null
  vendas:    number
  /** vendas ÷ disparos × 100; null quando não há disparo para comparar */
  conversao: number | null
  receita:   number
  kit1:      number
  kit2:      number
  kit3:      number
}

interface CartStep {
  key:      string // chave canônica do sequence_step (SMS_AC_01, EMAIL_AC_02, EMAIL_ACT_01) — ver lib/sources.ts
  event:    string | null // Event do disparo (abandoned_cart_01_SMS); null = disparo fora do n8n (ActiveCampaign)
  label:    string
  channel:  SequenceChannel
  category: SaleCategory
}

const step = (channel: SequenceChannel, n: number, platform: 'REPO' | 'ACT' = 'REPO'): CartStep => {
  const num  = String(n).padStart(2, '0')
  const code = channel === 'SMS' ? 'SMS' : 'EMAIL'
  const act  = channel === 'Email' && platform === 'ACT'
  return {
    key:      act ? `EMAIL_ACT_${num}` : `${code}_AC_${num}`,
    event:    act ? null : `abandoned_cart_${num}_${code}`,
    label:    act ? `Email AC ${num}` : `${channel} ${num}`,
    channel,
    category: channel === 'SMS' ? 'sms' : 'email',
  }
}

/** Sequência de carrinho abandonado: sempre aparece, mesmo sem venda (e-mail Reportana e e-mail ActiveCampaign separados) */
const CART_STEPS: CartStep[] = [
  step('SMS', 1), step('SMS', 2), step('SMS', 3),
  step('Email', 1), step('Email', 2), step('Email', 3),
  step('Email', 1, 'ACT'), step('Email', 2, 'ACT'), step('Email', 3, 'ACT'),
]
const CART_STEP_KEYS = new Set(CART_STEPS.map((s) => s.key))

/** Mensagens de remarketing que sempre aparecem no grupo, mesmo zeradas: 1 SMS e 3 e-mails */
const RMKT_FIXED: { code: 'SMS' | 'EMAIL'; num: string }[] = [
  { code: 'SMS',   num: '01' },
  { code: 'EMAIL', num: '01' },
  { code: 'EMAIL', num: '02' },
  { code: 'EMAIL', num: '03' },
]
const RMKT_SMS_UNICO = 'SMS_RMKT_01'

// Ordem dos grupos na tabela: sequência SMS, sequência Email, RMKT SMS, RMKT Email, sem identificação
const GROUP_ORDER: Record<SaleCategory, number> = { sms: 0, email: 1, rmktSms: 2, rmktEmail: 3 }

type Draft = SequenceRow & { group: number; order: number }

const channelOf = (cat: SaleCategory): SequenceChannel =>
  cat === 'sms' || cat === 'rmktSms' ? 'SMS' : 'Email'

const rmktCategory = (code: 'SMS' | 'EMAIL'): SaleCategory => (code === 'SMS' ? 'rmktSms' : 'rmktEmail')

/** Linha de uma mensagem de remarketing (SMS_RMKT_01 ↔ Event rmkt_01_SMS), começando zerada */
function rmktDraft(code: 'SMS' | 'EMAIL', num: string): Draft {
  const cat     = rmktCategory(code)
  const channel = channelOf(cat)
  return {
    key: `${code}_RMKT_${num}`,
    label: `RMKT ${channel} ${num}`,
    channel,
    kind: 'rmkt',
    disparos: 0,
    vendas: 0, conversao: 0, receita: 0, kit1: 0, kit2: 0, kit3: 0,
    group: GROUP_ORDER[cat],
    order: parseInt(num, 10),
  }
}

/**
 * Identifica a mensagem a partir do sequence_step. Só vale quando bate com o canal da venda
 * (utm_source); senão a venda cai em "Sem identificação" do próprio canal — assim a soma de
 * vendas é sempre igual à do card "Vendas Recuperadas".
 * Remarketing sem número (SMS_RMKT) conta como a mensagem 01.
 */
function identify(sequenceStep: unknown, cat: SaleCategory): { key: string; code: 'SMS' | 'EMAIL'; num: string } | null {
  const n = normalizeStep(String(sequenceStep ?? ''))
  if (!n) return null
  const stepCat: SaleCategory =
    n.kind === 'AC' ? (n.channel === 'SMS' ? 'sms' : 'email') : (n.channel === 'SMS' ? 'rmktSms' : 'rmktEmail')
  if (stepCat !== cat) return null
  // Mensagem de carrinho fora da sequência fixa (ex.: EMAIL_AC_04) também vai para "Sem identificação"
  if (n.kind === 'AC' && !CART_STEP_KEYS.has(n.key)) return null
  return { key: n.key, code: n.channel, num: n.num }
}

/** Busca e monta as linhas da tabela "Desempenho por mensagem" para o período e o filtro de canal */
export async function loadSequenceRows(
  dateFrom: string,
  dateTo: string,
  channels: ChannelOption[],
): Promise<SequenceRow[]> {
  const from   = startOfDayUTC(dateFrom)
  const to     = endOfDayUTC(dateTo)
  const active = getActiveCategories(channels)
  const keys   = getUtmFilter(channels)

  // Disparos de carrinho: uma contagem por evento (head) para não bater no limite de linhas
  const steps = CART_STEPS.filter((s) => active.has(s.category))
  const countPromises = steps.map((s) =>
    s.event === null
      ? Promise.resolve({ count: null as number | null, error: null })
      : supabase
          .from('tailgrab_nutra_eua_CRM')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', from).lte('created_at', to)
          // carrinho normal + carrinho de recompra da mesma mensagem (recompra_01_SMS)
          .in('Event', [s.event, s.event.replace('abandoned_cart_', 'recompra_')])
          .or('ignorar_envio.is.null,ignorar_envio.eq.false'),
  )

  // Disparos de remarketing: traz os Events rmkt_NN_CANAL do período e conta por mensagem
  const rmktPromise = fetchEventRows(from, to, { like: RMKT_EVENTS_LIKE })

  const salesPromise = keys.length
    ? supabase
        .from('tailgrab_nutra_eua_CRM')
        .select('utm_source, sequence_step, kit, "($)"')
        .gte('created_at', from).lte('created_at', to)
        .eq('Event', 'order_paid')
        .or(utmOrClause(keys))
        .limit(50000)
    : Promise.resolve({ data: [] as any[], error: null })

  const [salesRes, rmktRows, ...countRes] = await Promise.all([salesPromise, rmktPromise, ...countPromises])

  if (salesRes.error) throw salesRes.error
  countRes.forEach((r) => { if (r.error) throw r.error })

  const map = new Map<string, Draft>()
  steps.forEach((s, i) => {
    map.set(s.key, {
      key: s.key, label: s.label, channel: s.channel, kind: 'cart',
      // disparo feito fora do n8n (ActiveCampaign) não tem contagem: fica "—"
      disparos: s.event === null ? null : (countRes[i].count ?? 0),
      vendas: 0, conversao: 0, receita: 0, kit1: 0, kit2: 0, kit3: 0,
      group: GROUP_ORDER[s.category], order: i,
    })
  })

  // Linhas fixas de remarketing (mesmo zeradas); as demais só entram com disparo ou venda
  RMKT_FIXED.forEach(({ code, num }) => {
    if (!active.has(rmktCategory(code))) return
    const fixed = rmktDraft(code, num)
    map.set(fixed.key, fixed)
  })
  rmktRows.forEach((r) => {
    const parsed = parseRmktEvent(r.Event)
    if (!parsed || !active.has(rmktCategory(parsed.channel))) return
    const draft = rmktDraft(parsed.channel, parsed.num)
    const row   = map.get(draft.key) ?? draft
    row.disparos = (row.disparos ?? 0) + 1
    map.set(row.key, row)
  })

  ;((salesRes.data ?? []) as any[]).forEach((r) => {
    const cat = classifyUtm(r.utm_source)
    if (!cat || !active.has(cat)) return

    const channel = channelOf(cat)
    const id      = identify(r.sequence_step, cat)
    const key     = id ? id.key : `UNKNOWN_${channel}`

    let row = map.get(key)
    if (!row) {
      // Só chega aqui: mensagem RMKT sem disparo no período, ou venda sem mensagem identificada
      row = id
        ? rmktDraft(id.code, id.num)
        : {
            key,
            label: `Sem identificação (${channel})`,
            channel,
            kind: 'unknown',
            disparos: null,
            vendas: 0, conversao: null, receita: 0, kit1: 0, kit2: 0, kit3: 0,
            group: 4,
            order: channel === 'SMS' ? 0 : 1,
          }
      map.set(key, row)
    }

    row.vendas++
    row.receita += parseDollar(r['($)'])
    const kit = Number(r.kit)
    if (kit === 1) row.kit1++
    else if (kit === 2) row.kit2++
    else if (kit === 3) row.kit3++
  })

  const drafts = Array.from(map.values()).sort((a, b) => a.group - b.group || a.order - b.order)

  // O remarketing por SMS é um disparo só: sem número enquanto não existir outro (rmkt_02_SMS...)
  const rmktSms = drafts.filter((d) => d.kind === 'rmkt' && d.channel === 'SMS')
  if (rmktSms.length === 1 && rmktSms[0].key === RMKT_SMS_UNICO) rmktSms[0].label = 'RMKT SMS'

  drafts.forEach((d) => {
    if (d.disparos !== null) d.conversao = d.disparos > 0 ? (d.vendas / d.disparos) * 100 : 0
  })

  return drafts.map(({ group: _g, order: _o, ...row }) => row)
}

/** Totais de um conjunto de linhas (cabeçalho do grupo "Remarketing"): conversão = vendas ÷ disparos */
export function summarizeRows(rows: SequenceRow[]): { disparos: number; vendas: number; conversao: number; receita: number } {
  const disparos = rows.reduce((acc, r) => acc + (r.disparos ?? 0), 0)
  const vendas   = rows.reduce((acc, r) => acc + r.vendas, 0)
  const receita  = rows.reduce((acc, r) => acc + r.receita, 0)
  return { disparos, vendas, receita, conversao: disparos > 0 ? (vendas / disparos) * 100 : 0 }
}

/** Linha de maior receita entre as informadas (as visíveis na tabela); null se nenhuma tem receita */
export function topRevenueKey(rows: SequenceRow[]): string | null {
  let key: string | null = null
  let max = 0
  rows.forEach((r) => {
    if (r.receita > max) {
      max = r.receita
      key = r.key
    }
  })
  return key
}

export function useSequenceMetrics() {
  const { dateFrom, dateTo, channels } = useFilters()
  const chKey = channelsKey(channels)
  const [rows, setRows]       = useState<SequenceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const result = await loadSequenceRows(dateFrom, dateTo, channels)
        if (!cancelled) setRows(result)
      } catch (e: any) {
        if (!cancelled) {
          setError(e.message ?? 'Erro ao buscar dados')
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, chKey])

  return { rows, loading, error }
}
