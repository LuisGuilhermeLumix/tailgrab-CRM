/**
 * Sources (utm / sequence_step) das vendas recuperadas.
 *
 * Formato novo (dez/2026), um por plataforma:
 *   SMS_REC_LUMIX_01            → SMS, mensagem 01
 *   EMAIL_REC_REPO_LUMIX_02     → e-mail pela Reportana, mensagem 02
 *   EMAIL_REC_ACT_LUMIX_01      → e-mail pelo ActiveCampaign, mensagem 01
 *   SMS_RMKT_LUMIX_01           → remarketing por SMS
 *   EMAIL_RMKT_REPO_LUMIX_02    → remarketing por e-mail (Reportana), mensagem 02
 *
 * Formato antigo (links ainda em circulação): SMS_AC_01, EMAIL_AC_02, SMS_RMKT_01, EMAIL_RMKT_02.
 *
 * utm_source gravado no CRM pelo ORDER PAID: SMS | EMAIL (Reportana) | EMAIL_ACT (ActiveCampaign) | SMS_RMKT | EMAIL_RMKT
 */

export type SourceChannel = 'SMS' | 'EMAIL'
export type SourceKind = 'AC' | 'RMKT'
export type SourcePlatform = 'REPO' | 'ACT' | null

export interface NormalizedStep {
  channel: SourceChannel
  kind: SourceKind
  /** '01', '02'… (remarketing sem número = '01') */
  num: string
  platform: SourcePlatform
  /**
   * Chave canônica usada nas tabelas do CRM, igual para o formato novo e o antigo:
   *   SMS_AC_01 · EMAIL_AC_02 (Reportana) · EMAIL_ACT_01 (ActiveCampaign) · SMS_RMKT_01 · EMAIL_RMKT_02
   */
  key: string
}

const NEW_RE = /^(SMS|EMAIL)_(REC|RMKT)_(?:(REPO|ACT)_)?LUMIX(?:_(\d+))?$/
const OLD_RE = /^(SMS|EMAIL)_(AC|RMKT)(?:_(\d+))?$/

/** Lê um sequence_step (novo ou antigo). Fora do padrão → null. */
export function normalizeStep(step: string | null | undefined): NormalizedStep | null {
  const raw = String(step ?? '').trim().toUpperCase()
  if (!raw) return null

  let channel: SourceChannel, kind: SourceKind, platform: SourcePlatform, numRaw: string | undefined
  let m = raw.match(NEW_RE)
  if (m) {
    channel = m[1] as SourceChannel
    kind = m[2] === 'REC' ? 'AC' : 'RMKT'
    platform = (m[3] as SourcePlatform) ?? null
    numRaw = m[4]
  } else {
    m = raw.match(OLD_RE)
    if (!m) return null
    channel = m[1] as SourceChannel
    kind = m[2] as SourceKind
    platform = null
    numRaw = m[3]
  }
  // Sequência de carrinho sem número não identifica a mensagem
  if (kind === 'AC' && !numRaw) return null
  const num = (numRaw ?? '1').padStart(2, '0')
  const isAct = channel === 'EMAIL' && kind === 'AC' && platform === 'ACT'
  const key = `${channel}_${isAct ? 'ACT' : kind}_${num}`
  return { channel, kind, num, platform, key }
}

/** Rótulo curto: "SMS 01", "Email 02", "Email AC 01", "RMKT SMS", "RMKT Email 02" */
export function stepLabel(n: NormalizedStep): string {
  if (n.kind === 'RMKT') {
    if (n.channel === 'SMS') return n.num === '01' ? 'RMKT SMS' : `RMKT SMS ${n.num}`
    return `RMKT Email ${n.num}`
  }
  if (n.channel === 'SMS') return `SMS ${n.num}`
  return n.platform === 'ACT' ? `Email AC ${n.num}` : `Email ${n.num}`
}
