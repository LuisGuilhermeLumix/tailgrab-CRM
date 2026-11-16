import { supabase } from '@/lib/supabase'

/** Linha de disparo (carrinho abandonado ou remarketing) usada para contar leads únicos */
export interface EventRow {
  Event:  string
  email:  string | null
  number: string | null
}

/**
 * Chave do lead, a mesma nos dois canais (muitas linhas de SMS não têm e-mail):
 * últimos 10 dígitos do telefone; sem telefone válido, o e-mail.
 */
export function leadKey(row: { number?: string | null; email?: string | null }): string | null {
  const digits = String(row.number ?? '').replace(/\D/g, '')
  if (digits.length >= 10) return digits.slice(-10)
  const email = String(row.email ?? '').trim().toLowerCase()
  return email || null
}

/** Filtro da coluna Event: lista exata ou padrão LIKE */
export type EventFilter = { in: string[] } | { like: string }

/**
 * Linhas de disparo do período, sem os envios marcados com ignorar_envio.
 * Se a API devolver menos linhas que o total (limite de linhas do servidor), busca o restante em páginas.
 */
export async function fetchEventRows(from: string, to: string, events: EventFilter): Promise<EventRow[]> {
  const query = () => {
    const base = supabase
      .from('tailgrab_nutra_eua_CRM')
      .select('Event, email, number', { count: 'exact' })
      .gte('created_at', from).lte('created_at', to)
      .eq('ignorar_envio', false)
    const filtered = 'in' in events ? base.in('Event', events.in) : base.like('Event', events.like)
    return filtered.order('id', { ascending: true })
  }

  const first = await query().limit(50000)
  if (first.error) throw first.error

  const rows  = (first.data ?? []) as EventRow[]
  const total = first.count ?? rows.length
  const page  = rows.length

  while (page > 0 && rows.length < total) {
    const next = await query().range(rows.length, rows.length + page - 1)
    if (next.error) throw next.error
    const chunk = (next.data ?? []) as EventRow[]
    if (chunk.length === 0) break
    rows.push(...chunk)
  }

  return rows
}

/** Padrão LIKE de todos os disparos de remarketing automático (rmkt_NN_CANAL) */
export const RMKT_EVENTS_LIKE = 'rmkt_%'

/** Lê um Event de remarketing: rmkt_01_SMS → { num: '01', channel: 'SMS' }. Fora do padrão → null */
export function parseRmktEvent(event: string | null | undefined): { num: string; channel: 'SMS' | 'EMAIL' } | null {
  const m = String(event ?? '').trim().match(/^rmkt_(\d+)_(SMS|EMAIL)$/i)
  if (!m) return null
  return { num: m[1].padStart(2, '0'), channel: m[2].toUpperCase() as 'SMS' | 'EMAIL' }
}
