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
 * sequence_step legível:
 *   SMS_AC_01 → "SMS 01", EMAIL_AC_02 → "Email 02"
 *   SMS_RMKT_01 (ou SMS_RMKT, sem número) → "RMKT SMS" — o remarketing por SMS é um disparo só
 *   EMAIL_RMKT_02 → "RMKT Email 02"
 * Vazio → "—". Valor fora do padrão é mostrado como veio.
 */
export function formatSequenceStep(step: string | null | undefined): string {
  const raw = (step ?? "").trim();
  if (!raw) return "—";
  const m = raw.toUpperCase().match(/^(SMS|EMAIL)_(AC|RMKT)(?:_(\d+))?/);
  if (!m || (m[2] === "AC" && !m[3])) return raw;
  const num = (m[3] ?? "1").padStart(2, "0");
  if (m[2] === "RMKT") {
    if (m[1] === "SMS") return num === "01" ? "RMKT SMS" : `RMKT SMS ${num}`;
    return `RMKT Email ${num}`;
  }
  return `${m[1] === "SMS" ? "SMS" : "Email"} ${num}`;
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
