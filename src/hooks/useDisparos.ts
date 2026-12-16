import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useFilters, channelsKey } from './useFilters'
import { startOfDayUTC, endOfDayUTC } from '@/lib/dates'
import {
  kitFrom,
  MESSAGE_OPTIONS,
  offerValue,
  parseEvent,
  productKey,
  productLabel,
  type ParsedEvent,
  type ProductKey,
} from '@/lib/offers'

/** Linha crua da tabela CRM (só o que a página usa) */
interface RawRow {
  id: number
  created_at: string
  Event: string | null
  name: string | null
  number: string | null
  email: string | null
  product: string | null
  amount: string | null
  kit: number | null
  ignorar_envio: boolean | null
  recompra: number | null
  status: string | null
}

export interface DisparoRow {
  id: number
  date: string
  name: string
  number: string
  email: string
  event: string
  parsed: ParsedEvent
  productKey: ProductKey
  product: string
  kit: number | null
  /** Nº da recompra (1, 2, 3…) quando o disparo é de carrinho de cliente que já comprou; null nos demais */
  recompra: number | null
  /** 'backfill' quando o disparo foi enviado por um workflow de backfill (fora do fluxo normal); null nos demais */
  status: string | null
  discountPct: number | null
  basePrice: number | null
  offerPrice: number | null
}

export interface DisparosSummary {
  total: number
  sms: number
  email: number
  rmkt: number
  /** Disparos de carrinho de recompra (já contados em sms/email) */
  recompra: number
  /** Disparos enviados por backfill (já contados em sms/email/rmkt) */
  backfill: number
  /** Soma do valor ofertado nos disparos listados (só os que têm preço) */
  offered: number
}

export interface DisparosLocalFilters {
  message: string
  kit: 'Todos' | '1' | '2' | '3'
  product: 'Todos' | 'TMC' | 'UBP'
  origin: 'Todos' | 'normal' | 'backfill'
  search: string
}

export const PER_PAGE = 25
const CHUNK = 1000
const MAX_ROWS = 50000
const SELECT = 'id, created_at, Event, name, number, email, product, amount, kit, ignorar_envio, recompra, status'

function toRow(r: RawRow): DisparoRow | null {
  const parsed = parseEvent(r.Event)
  if (!parsed) return null
  const pk = productKey(r.product)
  const kit = kitFrom(r.amount, r.kit)
  const ov = offerValue(parsed, pk, kit, r.created_at)
  return {
    id: r.id,
    date: r.created_at,
    name: (r.name ?? '').trim() || '—',
    number: (r.number ?? '').trim(),
    email: (r.email ?? '').trim(),
    event: r.Event ?? '',
    parsed,
    productKey: pk,
    product: productLabel(pk, r.product),
    kit,
    recompra: parsed.recompra ? (r.recompra ?? 1) : null,
    status: (r.status ?? '').trim().toLowerCase() || null,
    discountPct: ov.discountPct,
    basePrice: ov.basePrice,
    offerPrice: ov.offerPrice,
  }
}

/**
 * Disparos (carrinho + remarketing) do período, em tempo real.
 *
 * Busca todas as linhas do período (paginando a API) e filtra/pagina no cliente,
 * para busca e troca de filtro serem instantâneas. Novas linhas chegam por
 * Supabase Realtime (INSERT na tabela CRM); um refetch a cada 60s cobre falhas do canal.
 */
export function useDisparos(local: DisparosLocalFilters, page: number) {
  const { dateFrom, dateTo, channels } = useFilters()
  const chKey = channelsKey(channels)

  const [all, setAll] = useState<DisparoRow[]>([])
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

      const rows: RawRow[] = []
      for (let offset = 0; offset < MAX_ROWS; offset += CHUNK) {
        const { data, error } = await supabase
          .from('tailgrab_nutra_eua_CRM')
          .select(SELECT)
          .gte('created_at', from)
          .lte('created_at', to)
          .neq('Event', 'order_paid')
          .eq('ignorar_envio', false)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + CHUNK - 1)
        if (error) throw error
        const chunk = (data ?? []) as RawRow[]
        rows.push(...chunk)
        if (chunk.length < CHUNK) break
      }

      setAll(rows.map(toRow).filter((r): r is DisparoRow => r !== null))
      setLastUpdate(new Date())
    } catch (e) {
      console.error(e)
      if (!silent) setAll([])
    } finally {
      if (!silent) setLoading(false)
    }
  }, [dateFrom, dateTo])

  // Carga inicial + a cada mudança de período
  useEffect(() => { load() }, [load])

  // Realtime: INSERT na tabela CRM → entra na lista se for disparo dentro do período
  useEffect(() => {
    const channel = supabase
      .channel('disparos-crm')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'tailgrab_nutra_eua_CRM' },
        (payload) => {
          const r = payload.new as RawRow
          if (!r || r.Event === 'order_paid' || r.ignorar_envio) return
          const { from, to } = rangeRef.current
          if (r.created_at < from || r.created_at > to) return
          const row = toRow(r)
          if (!row) return
          setAll((prev) => (prev.some((p) => p.id === row.id) ? prev : [row, ...prev]))
          setLastUpdate(new Date())
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tailgrab_nutra_eua_CRM' },
        (payload) => {
          // ignorar_envio marcado depois do disparo → some da lista
          const r = payload.new as RawRow
          if (r?.ignorar_envio) setAll((prev) => prev.filter((p) => p.id !== r.id))
        },
      )
      .subscribe((status) => setLive(status === 'SUBSCRIBED'))

    return () => { supabase.removeChannel(channel) }
  }, [])

  // Fallback: refetch silencioso a cada 60s
  useEffect(() => {
    const t = setInterval(() => load(true), 60_000)
    return () => clearInterval(t)
  }, [load])

  // ── Filtros locais ──
  const filtered = useMemo(() => {
    const sms = channels.includes('SMS')
    const email = channels.includes('Email')
    const allChannels = !sms && !email
    const msg = MESSAGE_OPTIONS.find((o) => o.value === local.message)
    const events = msg && msg.events.length ? new Set(msg.events) : null
    const q = local.search.trim().toLowerCase()
    const qDigits = q.replace(/\D/g, '')

    return all.filter((r) => {
      if (!allChannels) {
        if (r.parsed.channel === 'SMS' && !sms) return false
        if (r.parsed.channel === 'EMAIL' && !email) return false
      }
      if (events && !events.has(r.event)) return false
      if (msg?.recompra && !r.parsed.recompra) return false
      if (local.kit !== 'Todos' && String(r.kit ?? '') !== local.kit) return false
      if (local.product !== 'Todos' && r.productKey !== local.product) return false
      if (local.origin === 'backfill' && r.status !== 'backfill') return false
      if (local.origin === 'normal' && r.status === 'backfill') return false
      if (q) {
        const hitText =
          r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
        const hitPhone = qDigits.length >= 3 && r.number.replace(/\D/g, '').includes(qDigits)
        if (!hitText && !hitPhone) return false
      }
      return true
    })
  }, [all, chKey, local.message, local.kit, local.product, local.origin, local.search]) // eslint-disable-line react-hooks/exhaustive-deps

  const summary = useMemo<DisparosSummary>(() => {
    let sms = 0, email = 0, rmkt = 0, recompra = 0, backfill = 0, offered = 0
    for (const r of filtered) {
      if (r.parsed.kind === 'RMKT') rmkt++
      else if (r.parsed.channel === 'SMS') sms++
      else email++
      if (r.parsed.recompra) recompra++
      if (r.status === 'backfill') backfill++
      if (r.offerPrice) offered += r.offerPrice
    }
    return { total: filtered.length, sms, email, rmkt, recompra, backfill, offered }
  }, [filtered])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
  const rows = useMemo(
    () => filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    [filtered, page],
  )

  return { rows, filtered, summary, totalPages, loading, lastUpdate, live, refresh: () => load(true) }
}
