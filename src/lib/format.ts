import { normalizeStep, stepLabel } from "@/lib/sources";
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Moeda sem centavos ($42,761) — usada em breakdowns e tabelas compactas */
export function formatCurrencyShort(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * sequence_step legível (formato novo SMS_REC_LUMIX_01 / EMAIL_REC_REPO_LUMIX_02 / EMAIL_REC_ACT_LUMIX_01
 * e antigo SMS_AC_01 / EMAIL_AC_02):
 *   "SMS 01", "Email 02" (Reportana), "Email AC 01" (ActiveCampaign)
 *   SMS_RMKT_LUMIX_01 (ou SMS_RMKT, sem número) → "RMKT SMS" — o remarketing por SMS é um disparo só
 *   EMAIL_RMKT_REPO_LUMIX_02 → "RMKT Email 02"
 * Vazio → "—". Valor fora do padrão é mostrado como veio.
 */
export function formatSequenceStep(step: string | null | undefined): string {
  const raw = (step ?? "").trim();
  if (!raw) return "—";
  const n = normalizeStep(raw);
  return n ? stepLabel(n) : raw;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatPercent(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function formatDateShort(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", { month: "short", day: "2-digit" });
}

export function formatDateLong(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
}
