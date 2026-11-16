import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import {
  useFilters, getUtmFilter, getActiveCategories, utmOrClause, classifyUtm, channelsKey,
  type ChannelOption, type SaleCategory,
} from './useFilters'
import { startOfDayUTC, endOfDayUTC } from '@/lib/dates'
import { fetchEventRows, parseRmktEvent, RMKT_EVENTS_LIKE } from '@/lib/leadEvents'

function parseDollar(val: any): number {
  if (val === null || val === undefined || val === '') return 0
  const n = parseFloat(String(val).replace(/[^0-9.]/g, ''))
  return isNaN(n) ? 0 : n
}

export type SequenceChannel = 'SMS' | 'Email'

export interface SequenceRow {
  key:       string
  label:     string
  channel:   SequenceChannel
  /** true nas mensagens de remarketing automático (RMKT SMS 01...) */
  rmkt:      boolean
  /** null = venda sem mensagem identificada ("Sem identificação"), não tem disparo para comparar */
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
  key:      string // igual ao sequence_step da venda (SMS_AC_01)
  event:    string // Event do disparo (abandoned_cart_01_SMS)
  label:    string
  channel:  SequenceChannel
  category: SaleCategory
}

const step = (channel: SequenceChannel, n: number): CartStep => {
  const num  = String(n).padStart(2, '0')
  const code = channel === 'SMS' ? 'SMS' : 'EMAIL'
  return {
    key:      `${code}_AC_${num}`,
    event:    `abandoned_cart_${num}_${code}`,
    label:    `${channel} ${num}`,
    channel,
    category: channel === 'SMS' ? 'sms' : 'email',
  }
}

/** Sequência de carrinho abandonado: sempre aparece, mesmo sem venda */
const CART_STEPS: CartStep[] = [
  step('SMS', 1), step('SMS', 2), step('SMS', 3),
  step('Email', 1), step('Email', 2), step('Email', 3),
]
const CART_STEP_KEYS = new Set(CART_STEPS.map((s) => s.key))

// Ordem dos grupos na tabela: sequência SMS, sequência Email, RMKT SMS, RMKT Email, sem identificação
const GROUP_ORDER: Record<SaleCategory, number> = { sms: 0, email: 1, rmktSms: 2, rmktEmail: 3 }

type Draft = SequenceRow & { group: number; order: number }

const channelOf = (cat: SaleCategory): SequenceChannel =>
  cat === 'sms' || cat === 'rmktSms' ? 'SMS' : 'Email'

/** Linha de uma mensagem de remarketing (SMS_RMKT_01 ↔ Event rmkt_01_SMS), começando zerada */
function rmktDraft(code: 'SMS' | 'EMAIL', num: string): Draft {
  const cat: SaleCategory = code === 'SMS' ? 'rmktSms' : 'rmktEmail'
  const channel = channelOf(cat)
  return {
    key: `${code}_RMKT_${num}`,
    label: `RMKT ${channel} ${num}`,
    channel,
    rmkt: true,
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
 */
function identify(sequenceStep: unknown, cat: SaleCategory): { key: string; code: 'SMS' | 'EMAIL'; num: string } | null {
  const m = String(sequenceStep ?? '').trim().toUpperCase().match(/^(SMS|EMAIL)_(AC|RMKT)_(\d+)/)
  if (!m) return null
  const stepCat: SaleCategory =
    m[2] === 'AC' ? (m[1] === 'SMS' ? 'sms' : 'email') : (m[1] === 'SMS' ? 'rmktSms' : 'rmktEmail')
  if (stepCat !== cat) return null
  const num = m[3].padStart(2, '0')
  const key = `${m[1]}_${m[2]}_${num}`
  // Mensagem de carrinho fora da sequência fixa (ex.: EMAIL_AC_04) também vai para "Sem identificação"
  if (m[2] === 'AC' && !CART_STEP_KEYS.has(key)) return null
  return { key, code: m[1] as 'SMS' | 'EMAIL', num }
}

/** Busca e monta as linhas da tabela "Desempenho por mensagem" para o período e o filtro de canal */
export async function loadSequenceRows(
  dateFrom: string,
  dateTo: string,
  channels: ChannelOption[],
): Promise<{ rows: SequenceRow[]; topKey: string | null }> {
  const from   = startOfDayUTC(dateFrom)
  const to     = endOfDayUTC(dateTo)
  const active = getActiveCategories(channels)
  const keys   = getUtmFilter(channels)

  // Disparos de carrinho: uma contagem por evento (head) para não bater no limite de linhas
  const steps = CART_STEPS.filter((s) => active.has(s.category))
  const countPromises = steps.map((s) =>
    supabase
      .from('tailgrab_nutra_eua_CRM')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', from).lte('created_at', to)
      .eq('Event', s.event)
      .or('ignorar_envio.is.null,ignorar_envio.eq.false'),
  )

  // Disparos de remarketing: traz os Events rmkt_NN_CANAL do período e conta por mensagem
  const rmktAtivo = active.has('rmktSms') || active.has('rmktEmail')
  const rmktPromise = rmktAtivo ? fetchEventRows(from, to, { like: RMKT_EVENTS_LIKE }) : Promise.resolve([])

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
      key: s.key, label: s.label, channel: s.channel, rmkt: false,
      disparos: countRes[i].count ?? 0,
      vendas: 0, conversao: 0, receita: 0, kit1: 0, kit2: 0, kit3: 0,
      group: GROUP_ORDER[s.category], order: i,
    })
  })

  // RMKT SMS 01 é linha fixa (mesmo com 0 disparos e 0 vendas); as demais só entram com disparo ou venda
  if (active.has('rmktSms')) {
    const fixed = rmktDraft('SMS', '01')
    map.set(fixed.key, fixed)
  }
  rmktRows.forEach((r) => {
    const parsed = parseRmktEvent(r.Event)
    if (!parsed || !active.has(parsed.channel === 'SMS' ? 'rmktSms' : 'rmktEmail')) return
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
            rmkt: false,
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

  let topKey: string | null = null
  let topReceita = 0
  drafts.forEach((d) => {
    if (d.disparos !== null) d.conversao = d.disparos > 0 ? (d.vendas / d.disparos) * 100 : 0
    if (d.receita > topReceita) {
      topReceita = d.receita
      topKey = d.key
    }
  })

  return { rows: drafts.map(({ group: _g, order: _o, ...row }) => row), topKey }
}

export function useSequenceMetrics() {
  const { dateFrom, dateTo, channels } = useFilters()
  const chKey = channelsKey(channels)
  const [rows, setRows]       = useState<SequenceRow[]>([])
  const [topKey, setTopKey]   = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const result = await loadSequenceRows(dateFrom, dateTo, channels)
        if (cancelled) return
        setRows(result.rows)
        setTopKey(result.topKey)
      } catch (e: any) {
        if (!cancelled) {
          setError(e.message ?? 'Erro ao buscar dados')
          setRows([])
          setTopKey(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, chKey])

  return { rows, topKey, loading, error }
}
