import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useFilters, channelsKey } from './useFilters'
import { startOfDayUTC, endOfDayUTC } from '@/lib/dates'
import { kitFrom, productKey, productLabel, type ProductKey } from '@/lib/offers'

/**
 * Leads que caíram no webhook de carrinho da Shopify (tabela tailgrab_nutra_eua_leads).
 * Uma linha por carrinho que entrou na recuperação; o mesmo cliente só repete quando
 * volta a fazer carrinho depois de ter comprado (evento "recompra").
 */

export type CartLeadEvento = 'carrinho_abandonado' | 'recompra'
export type CartLeadCanal = 'SMS' | 'EMAIL' | 'SMS + EMAIL'

interface RawLead {
  id: number
  created_at: string
  name: string | null
  number: string | null
  email: string | null
  product: string | null
  amount: string | null
  kit: number | null
  valor: number | string | null
  evento: string | null
  recompra: number | null
  canal: string | null
  checkout_token: string | null
}

export interface CartLeadRow {
  id: number
  /** created_at da tabela (convenção REC: horário de Brasília com rótulo +00) */
  date: string
  name: string
  number: string
  email: string
  productKey: ProductKey
  product: string
  /** Variante original do carrinho (ex.: "6 Pouches - $162 - T1GF | Subscribe") */
  amount: string
  kit: number | null
  /** Valor total do carrinho na Shopify */
  valor: number | null
  evento: CartLeadEvento
  recompra: number | null
  canal: CartLeadCanal
}

export interface CartLeadsSummary {
  total: number
  carrinhos: number
  recompras: number
  sms: number
  email: number
  /** Soma do valor dos carrinhos listados */
  valor: number
}

export interface CartLeadsLocalFilters {
  evento: 'Todos' | 'carrinho_abandonado' | 'recompra'
  product: 'Todos' | 'TMC' | 'UBP'
  search: string
}

export const PER_PAGE = 25
const CHUNK = 1000
const MAX_ROWS = 50000
const SELECT = 'id, created_at, name, number, email, product, amount, kit, valor, evento, recompra, canal, checkout_token'

function toCanal(v: string | null): CartLeadCanal {
  const s = String(v ?? '').toUpperCase()
  const sms = s.includes('SMS')
  const email = s.includes('EMAIL')
  if (sms && email) return 'SMS + EMAIL'
  if (email) return 'EMAIL'
  return 'SMS'
}

function toRow(r: RawLead): CartLeadRow {
  const pk = productKey(r.product)
  const valor = r.valor === null || r.valor === undefined || r.valor === '' ? null : Number(r.valor)
  return {
    id: r.id,
    date: r.created_at,
    name: (r.name ?? '').trim() || '—',
    number: (r.number ?? '').trim(),
    email: (r.email ?? '').trim(),
    productKey: pk,
    product: productLabel(pk, r.product),
    amount: (r.amount ?? '').trim(),
    kit: kitFrom(r.amount, r.kit),
    valor: valor !== null && Number.isFinite(valor) ? valor : null,
    evento: r.evento === 'recompra' ? 'recompra' : 'carrinho_abandonado',
    recompra: r.evento === 'recompra' ? (r.recompra ?? 1) : null,
    canal: toCanal(r.canal),
  }
}

export function useCartLeads(local: CartLeadsLocalFilters, page: number) {
  const { dateFrom, dateTo, channels } = useFilters()
  const chKey = channelsKey(channels)

  const [all, setAll] = useState<CartLeadRow[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [live, setLive] = useState(false)

  const rangeRef = useRef({ from: startOfDayUTC(dateFrom), to: endOfDayUTC(dateTo) })

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const from = startOfDayUTC(dateFrom)
      const to = endOfDayUTC(dateTo)
      rangeRef.current = { from, to }

      const rows: RawLead[] = []
      for (let offset = 0; offset < MAX_ROWS; offset += CHUNK) {
        const { data, error } = await supabase
          .from('tailgrab_nutra_eua_leads')
          .select(SELECT)
          .gte('created_at', from)
          .lte('created_at', to)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + CHUNK - 1)
        if (error) throw error
        const chunk = (data ?? []) as RawLead[]
        rows.push(...chunk)
        if (chunk.length < CHUNK) break
      }

      setAll(rows.map(toRow))
      setLastUpdate(new Date())
    } catch (e) {
      console.error(e)
      if (!silent) setAll([])
    } finally {
      if (!silent) setLoading(false)
    }
  }, [dateFrom, dateTo])

  useEffect(() => { load() }, [load])

  // Realtime: lead novo entra na hora; UPDATE (ex.: canal passou a "SMS + EMAIL") atualiza a linha
  useEffect(() => {
    const channel = supabase
      .channel('leads-crm')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'tailgrab_nutra_eua_leads' },
        (payload) => {
          const r = payload.new as RawLead
          if (!r) return
          const { from, to } = rangeRef.current
          if (r.created_at < from || r.created_at > to) return
          const row = toRow(r)
          setAll((prev) => (prev.some((p) => p.id === row.id) ? prev : [row, ...prev]))
          setLastUpdate(new Date())
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tailgrab_nutra_eua_leads' },
        (payload) => {
          const r = payload.new as RawLead
          if (!r) return
          const row = toRow(r)
          setAll((prev) => prev.map((p) => (p.id === row.id ? row : p)))
        },
      )
      .subscribe((status) => setLive(status === 'SUBSCRIBED'))

    return () => { supabase.removeChannel(channel) }
  }, [])

  useEffect(() => {
    const t = setInterval(() => load(true), 60_000)
    return () => clearInterval(t)
  }, [load])

  const filtered = useMemo(() => {
    const sms = channels.includes('SMS')
    const email = channels.includes('Email')
    const allChannels = !sms && !email
    const q = local.search.trim().toLowerCase()
    const qDigits = q.replace(/\D/g, '')

    return all.filter((r) => {
      if (!allChannels) {
        const hasSms = r.canal !== 'EMAIL'
        const hasEmail = r.canal !== 'SMS'
        if (!((sms && hasSms) || (email && hasEmail))) return false
      }
      if (local.evento !== 'Todos' && r.evento !== local.evento) return false
      if (local.product !== 'Todos' && r.productKey !== local.product) return false
      if (q) {
        const hitText = r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
        const hitPhone = qDigits.length >= 3 && r.number.replace(/\D/g, '').includes(qDigits)
        if (!hitText && !hitPhone) return false
      }
      return true
    })
  }, [all, chKey, local.evento, local.product, local.search]) // eslint-disable-line react-hooks/exhaustive-deps

  const summary = useMemo<CartLeadsSummary>(() => {
    let carrinhos = 0, recompras = 0, sms = 0, email = 0, valor = 0
    for (const r of filtered) {
      if (r.evento === 'recompra') recompras++
      else carrinhos++
      if (r.canal !== 'EMAIL') sms++
      if (r.canal !== 'SMS') email++
      if (r.valor) valor += r.valor
    }
    return { total: filtered.length, carrinhos, recompras, sms, email, valor }
  }, [filtered])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
  const rows = useMemo(
    () => filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    [filtered, page],
  )

  return { rows, filtered, summary, totalPages, loading, lastUpdate, live, refresh: () => load(true) }
}
