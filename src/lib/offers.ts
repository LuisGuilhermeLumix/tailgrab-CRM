/**
 * Valor da oferta de cada disparo.
 *
 * A tabela CRM guarda, no disparo, só o kit ("3 Pouches"). O valor exibido na página
 * de Disparos é calculado aqui: preço base do kit x (1 - desconto da mensagem).
 *
 * >>> Para mudar preços ou descontos, edite só este arquivo. <<<
 */

export type Channel = 'SMS' | 'EMAIL'

/** Mensagem lida a partir do Event da linha de disparo */
export interface ParsedEvent {
  channel: Channel
  /** 'AC' = sequência de carrinho abandonado, 'RMKT' = remarketing de 7 dias */
  kind: 'AC' | 'RMKT'
  /** '01', '02', '03'... */
  num: string
  /** Rótulo curto: "SMS 01", "Email 02", "RMKT SMS", "RMKT Email 02" */
  label: string
  /** true quando o disparo é de carrinho de recompra (Event recompra_0N_CANAL) */
  recompra: boolean
}

/**
 * abandoned_cart_01_SMS → SMS 01 · recompra_02_SMS → SMS 02 (recompra) · rmkt_02_EMAIL → RMKT Email 02.
 * Fora do padrão → null. A recompra usa os mesmos links e descontos da sequência de carrinho.
 */
export function parseEvent(event: string | null | undefined): ParsedEvent | null {
  const raw = String(event ?? '').trim()
  let m = raw.match(/^(abandoned_cart|recompra)_(\d+)_(SMS|EMAIL)$/i)
  if (m) {
    const num = m[2].padStart(2, '0')
    const channel = m[3].toUpperCase() as Channel
    const recompra = m[1].toLowerCase() === 'recompra'
    return { channel, kind: 'AC', num, label: `${channel === 'SMS' ? 'SMS' : 'Email'} ${num}`, recompra }
  }
  m = raw.match(/^rmkt_(\d+)_(SMS|EMAIL)$/i)
  if (m) {
    const num = m[1].padStart(2, '0')
    const channel = m[2].toUpperCase() as Channel
    const label =
      channel === 'SMS' ? (num === '01' ? 'RMKT SMS' : `RMKT SMS ${num}`) : `RMKT Email ${num}`
    return { channel, kind: 'RMKT', num, label, recompra: false }
  }
  return null
}

/** Produto normalizado a partir do texto da coluna product */
export type ProductKey = 'TMC' | 'UBP' | 'OTHER'

export function productKey(product: string | null | undefined): ProductKey {
  const p = String(product ?? '').toLowerCase()
  if (p.includes('mushroom coffee') || p.includes('tmc')) return 'TMC'
  if (p.includes('brain pump') || p.includes('ultimate') || p.includes('ubp')) return 'UBP'
  return 'OTHER'
}

export function productLabel(key: ProductKey, raw?: string | null): string {
  if (key === 'TMC') return 'TMC'
  if (key === 'UBP') return 'UBP'
  return raw?.trim() || '—'
}

/** Kit (1, 2 ou 3) a partir de "3 Pouches" / "2 Bottles" / coluna kit */
export function kitFrom(amount: string | null | undefined, kit?: number | null): number | null {
  if (kit && kit >= 1 && kit <= 9) return kit
  const m = String(amount ?? '').match(/([1-9])/)
  return m ? Number(m[1]) : null
}

/** Preço base (cheio) por produto e kit, em dólares */
const BASE_PRICE: Record<ProductKey, Record<number, number>> = {
  TMC: { 1: 54, 2: 88, 3: 117 },
  UBP: {}, // sem tabela de preço cadastrada → valor fica "—"
  OTHER: {},
}

/** Grade de desconto por mensagem: % por kit (índice 1..3) */
type Grid = Record<string, Record<number, number>>

/**
 * Grade em vigor a partir de 14/12/2026 (checkout novo em checkout.tryballsnbrains.com).
 * Chave = `${kind}_${channel}_${num}` (ex.: AC_SMS_01, AC_EMAIL_03, RMKT_SMS_01).
 */
const GRID_FROM_2026_12_14: Grid = {
  AC_SMS_01:   { 1: 20, 2: 20, 3: 20 },
  AC_SMS_02:   { 1: 25, 2: 25, 3: 30 },
  AC_SMS_03:   { 1: 25, 2: 25, 3: 35 },
  AC_EMAIL_01: { 1: 20, 2: 20, 3: 20 },
  AC_EMAIL_02: { 1: 25, 2: 25, 3: 30 },
  AC_EMAIL_03: { 1: 25, 2: 25, 3: 35 },
  RMKT_SMS_01:   { 1: 40, 2: 40, 3: 40 },
  RMKT_EMAIL_01: { 1: 40, 2: 40, 3: 40 },
  RMKT_EMAIL_02: { 1: 40, 2: 40, 3: 40 },
  RMKT_EMAIL_03: { 1: 40, 2: 40, 3: 40 },
}

/** Grade anterior (links curtos / checkouts/cn), até 13/12/2026 */
const GRID_BEFORE: Grid = {
  AC_SMS_01:   { 1: 10, 2: 10, 3: 10 },
  AC_SMS_02:   { 1: 10, 2: 10, 3: 15 },
  AC_SMS_03:   { 1: 15, 2: 15, 3: 20 },
  AC_EMAIL_01: { 1: 0,  2: 0,  3: 0  },
  AC_EMAIL_02: { 1: 10, 2: 10, 3: 10 },
  AC_EMAIL_03: { 1: 34, 2: 34, 3: 34 },
  AC_EMAIL_04: { 1: 10, 2: 10, 3: 10 },
  RMKT_SMS_01:   { 1: 40, 2: 40, 3: 40 },
  RMKT_EMAIL_01: { 1: 40, 2: 40, 3: 40 },
  RMKT_EMAIL_02: { 1: 40, 2: 40, 3: 40 },
  RMKT_EMAIL_03: { 1: 40, 2: 40, 3: 40 },
}

/** Início da grade nova: 00:00 de 14/12/2026 em Brasília */
const NEW_GRID_FROM = new Date('2026-12-14T03:00:00Z').getTime()

export interface OfferValue {
  /** Desconto aplicado na mensagem, em % (0 quando não há) */
  discountPct: number | null
  /** Preço cheio do kit */
  basePrice: number | null
  /** Preço com o desconto da mensagem */
  offerPrice: number | null
}

/** Valor da oferta de um disparo. Campos null quando não há tabela para o produto/kit. */
export function offerValue(
  parsed: ParsedEvent | null,
  product: ProductKey,
  kit: number | null,
  createdAt: string,
): OfferValue {
  const none: OfferValue = { discountPct: null, basePrice: null, offerPrice: null }
  if (!parsed || !kit) return none

  const base = BASE_PRICE[product]?.[kit]
  if (base === undefined) return none

  const grid = new Date(createdAt).getTime() >= NEW_GRID_FROM ? GRID_FROM_2026_12_14 : GRID_BEFORE
  const key = `${parsed.kind}_${parsed.channel}_${parsed.num}`
  const pct = grid[key]?.[kit]
  if (pct === undefined) return { discountPct: null, basePrice: base, offerPrice: null }

  const offer = Math.round(base * (1 - pct / 100) * 100) / 100
  return { discountPct: pct, basePrice: base, offerPrice: offer }
}

/**
 * Opções fixas do filtro "Mensagem" da página de Disparos, na ordem de exibição.
 * `events` vazio = todas; `recompra: true` = só disparos de carrinho de recompra.
 */
export const MESSAGE_OPTIONS: { value: string; label: string; events: string[]; recompra?: boolean }[] = [
  { value: 'Todos',      label: 'Todas as mensagens', events: [] },
  { value: 'RECOMPRA',   label: 'Recompra (todas)',   events: [], recompra: true },
  { value: 'SMS_01',     label: 'SMS 01',        events: ['abandoned_cart_01_SMS', 'recompra_01_SMS'] },
  { value: 'SMS_02',     label: 'SMS 02',        events: ['abandoned_cart_02_SMS', 'recompra_02_SMS'] },
  { value: 'SMS_03',     label: 'SMS 03',        events: ['abandoned_cart_03_SMS', 'recompra_03_SMS'] },
  { value: 'EMAIL_01',   label: 'Email 01',      events: ['abandoned_cart_01_EMAIL'] },
  { value: 'EMAIL_02',   label: 'Email 02',      events: ['abandoned_cart_02_EMAIL'] },
  { value: 'EMAIL_03',   label: 'Email 03',      events: ['abandoned_cart_03_EMAIL'] },
  { value: 'EMAIL_04',   label: 'Email 04',      events: ['abandoned_cart_04_EMAIL'] },
  { value: 'RMKT_SMS',   label: 'RMKT SMS',      events: ['rmkt_01_SMS'] },
  { value: 'RMKT_EMAIL', label: 'RMKT Email',    events: ['rmkt_01_EMAIL', 'rmkt_02_EMAIL', 'rmkt_03_EMAIL'] },
]
