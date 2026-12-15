// Extrai data local no formato YYYY-MM-DD usando Intl (confiável em qualquer ambiente)
function getLocalDateStr(date: Date): string {
  return new Intl.DateTimeFormat('en-CA').format(date) // en-CA usa YYYY-MM-DD
}

// Converte timestamp UTC do Supabase para data LOCAL do usuário (YYYY-MM-DD)
// Funciona corretamente mesmo com strings "+00:00", "+00" ou "Z"
export function utcToLocalDateStr(utcStr: string): string {
  const date = new Date(utcStr)
  return getLocalDateStr(date)
}

// Data local de hoje (YYYY-MM-DD)
export function todayStr(): string {
  return getLocalDateStr(new Date())
}

// Data local N dias atrás (YYYY-MM-DD), incluindo hoje como dia 0
export function daysAgoStr(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return getLocalDateStr(d)
}

// Primeiro dia do mês atual (YYYY-MM-DD)
export function firstOfMonthStr(): string {
  const d = new Date()
  d.setDate(1)
  return getLocalDateStr(d)
}

// Converte YYYY-MM-DD para ISO UTC início do dia local (para query Supabase)
export function startOfDayUTC(dateStr: string): string {
  return new Date(`${dateStr}T00:00:00`).toISOString() // sem Z = local time
}

// Converte YYYY-MM-DD para ISO UTC fim do dia local (para query Supabase)
export function endOfDayUTC(dateStr: string): string {
  return new Date(`${dateStr}T23:59:59.999`).toISOString() // sem Z = local time
}

// Gera todos os dias do período (inclusive) no formato YYYY-MM-DD
export function getDaysInRange(fromStr: string, toStr: string): string[] {
  const days: string[] = []
  // Usar T12:00:00 evita problemas de DST e mudança de dia na virada de meia-noite
  const cur = new Date(`${fromStr}T12:00:00`)
  const end = new Date(`${toStr}T12:00:00`)
  while (cur <= end) {
    days.push(getLocalDateStr(cur))
    cur.setDate(cur.getDate() + 1)
  }
  return days
}

/**
 * As tabelas do Supabase REC (CRM, sms_US, leads…) gravam created_at com
 * `timezone('America/Sao_Paulo', now())`: é o horário de Brasília com rótulo +00,
 * ou seja, 3h atrás do instante real. Use isto antes de mostrar hora na tela.
 */
export const REC_DB_OFFSET_MS = 3 * 60 * 60 * 1000

export function recDbToDate(ts: string): Date {
  return new Date(new Date(ts).getTime() + REC_DB_OFFSET_MS)
}

/** "15/12 14:03" no fuso do navegador, a partir de um created_at das tabelas REC */
export function formatRecDateTime(ts: string): string {
  const d = recDbToDate(ts)
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${date} ${time}`
}
