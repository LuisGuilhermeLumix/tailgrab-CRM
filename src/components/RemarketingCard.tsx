import { ChevronDown } from "lucide-react";
import type { ChannelSplit, RemarketingMetrics } from "@/hooks/useMetrics";
import { usePersistedToggle } from "@/hooks/usePersistedToggle";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";

interface RemarketingCardProps {
  data: RemarketingMetrics;
  loading?: boolean;
  /** Canais do filtro global: definem o que aparece no rodapé "SMS: X | Email: Y" */
  showSms: boolean;
  showEmail: boolean;
}

const PANEL_ID = "remarketing-card-panel";
const pct1 = (v: number) => formatPercent(v, 1);

/**
 * Card recolhível com todas as métricas de remarketing (fechado por padrão).
 * Fechado é só a barra com o título; aberto mostra 5 mini-métricas lado a lado.
 */
export function RemarketingCard({ data, loading, showSms, showEmail }: RemarketingCardProps) {
  const [open, toggle] = usePersistedToggle("tailgrab:remarketing-card-open");

  const metrics: { label: string; split: ChannelSplit; fmt: (v: number) => string; accent?: boolean }[] = [
    { label: "Disparos", split: data.disparos, fmt: formatNumber },
    { label: "Vendas", split: data.vendas, fmt: formatNumber },
    { label: "Conversão", split: data.conversao, fmt: pct1 },
    { label: "Ticket Médio", split: data.ticketMedio, fmt: formatCurrency },
    { label: "Valor Recuperado", split: data.receita, fmt: formatCurrency, accent: true },
  ];

  return (
    <div
      className="overflow-hidden rounded-xl border border-[#1e1e1e] bg-[#101010]"
      style={{ boxShadow: "inset 2px 0 0 rgba(230,95,245,0.55), 0 1px 3px rgba(0,0,0,0.6)" }}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={PANEL_ID}
        className="flex w-full items-center justify-between gap-4 px-[22px] py-3.5 text-left transition-colors hover:bg-white/[0.015]"
      >
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#777]">
          Remarketing
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-[#555] transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </button>

      {/* grid 0fr → 1fr anima a altura sem precisar medir o conteúdo */}
      <div
        id={PANEL_ID}
        aria-hidden={!open}
        className="grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden">
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 border-t border-[#1a1a1a] px-[22px] py-4 lg:grid-cols-5 lg:gap-x-0 lg:gap-y-0">
            {metrics.map((mt, i) => (
              <div
                key={mt.label}
                className={`min-w-0 ${i > 0 ? "lg:border-l lg:border-[#1e1e1e] lg:pl-5" : ""} lg:pr-5`}
              >
                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555]">
                  {mt.label}
                </div>
                {loading ? (
                  <>
                    <div className="mt-2 h-6 w-20 rounded animate-pulse bg-white/[0.04]" />
                    <div className="mt-2 h-3 w-28 rounded animate-pulse bg-white/[0.04]" />
                  </>
                ) : (
                  <>
                    <div
                      className={`mt-1 text-xl font-bold leading-tight tracking-[-0.02em] tabular-nums ${mt.accent ? "text-[#80d7f8]" : "text-white"}`}
                    >
                      {mt.fmt(mt.split.total)}
                    </div>
                    <div className="mt-1 text-xs text-[#555]">
                      {[
                        showSms ? `SMS: ${mt.fmt(mt.split.sms)}` : null,
                        showEmail ? `Email: ${mt.fmt(mt.split.email)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" | ")}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
