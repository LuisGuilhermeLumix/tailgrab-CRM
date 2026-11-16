import { createFileRoute } from "@tanstack/react-router";
import { Send, TrendingUp, Target, Receipt, DollarSign, Wallet, ShoppingCart, BadgeDollarSign } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { MetricCard } from "@/components/MetricCard";
import { SequenceTable } from "@/components/SequenceTable";
import { RecoveryChart } from "@/components/RecoveryChart";
import { LeadsTable } from "@/components/LeadsTable";
import { useMetrics, type Breakdown, type FrontRevenue } from "@/hooks/useMetrics";
import { useFilters, getActiveCategories, type SaleCategory } from "@/hooks/useFilters";
import { formatCurrency, formatCurrencyShort, formatNumber, formatPercent } from "@/lib/format";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Lumix Recovery" },
      { name: "description", content: "Métricas de recuperação de vendas em tempo real." },
    ],
  }),
  component: DashboardPage,
});

/**
 * Sub-linhas de breakdown de um card:
 *   SMS: X | Email: Y
 *   RMKT — SMS: X | Email: Y
 * Uma linha é ocultada quando todos os seus valores são 0 ou quando é irrelevante pro filtro.
 */
function BreakdownSub({
  b,
  active,
  fmt,
}: {
  b: Breakdown;
  active: Set<SaleCategory>;
  fmt: (v: number) => string;
}) {
  const rel1 = active.has("sms") || active.has("email");
  const rel2 = active.has("rmktSms") || active.has("rmktEmail");
  const has1 = b.sms > 0 || b.email > 0;
  const has2 = b.rmktSms > 0 || b.rmktEmail > 0;

  // Se nenhuma linha tem valores, mostra as relevantes (zeradas) pra não deixar o card vazio
  const show1 = rel1 && (has1 || !has2);
  const show2 = rel2 && (has2 || !has1);

  const line1 = [
    active.has("sms")   ? `SMS: ${fmt(b.sms)}`     : null,
    active.has("email") ? `Email: ${fmt(b.email)}` : null,
  ].filter(Boolean).join(" | ");

  const line2 = [
    active.has("rmktSms")   ? `SMS: ${fmt(b.rmktSms)}`     : null,
    active.has("rmktEmail") ? `Email: ${fmt(b.rmktEmail)}` : null,
  ].filter(Boolean).join(" | ");

  if (!show1 && !show2) return null;

  return (
    <div className="space-y-0.5">
      {show1 && <div>{line1}</div>}
      {show2 && <div>RMKT — {line2}</div>}
    </div>
  );
}

/**
 * Rodapé "SMS: X | Email: Y" dos cards que não usam o Breakdown completo
 * (carrinhos abandonados e taxa de conversão). `prefix` vira "RMKT — SMS: X | Email: Y".
 */
function ChannelSub({
  sms,
  email,
  showSms = true,
  showEmail = true,
  prefix = "",
}: {
  sms: string;
  email: string;
  showSms?: boolean;
  showEmail?: boolean;
  prefix?: string;
}) {
  const line = [showSms ? `SMS: ${sms}` : null, showEmail ? `Email: ${email}` : null]
    .filter(Boolean)
    .join(" | ");
  return line ? <div>{prefix}{line}</div> : null;
}

/**
 * Rodapé do card "Faturamento do Front":
 *   Recorrência: $X (n) | Novas: $Y (n)
 *   $Z sem classificação (...)          ← só quando há vendas sem order_type no período
 *   RECUPERAÇÃO SOBRE O FRONT
 *   1.55% do total   4.18% das vendas novas
 */
function FrontSub({ f }: { f: FrontRevenue }) {
  return (
    <div>
      <div>
        Recorrência: {formatCurrencyShort(f.recorrencia)} ({formatNumber(f.recorrenciaVendas)}) | Novas:{" "}
        {formatCurrencyShort(f.novas)} ({formatNumber(f.novasVendas)})
      </div>
      {f.semClass > 0 && (
        <div className="mt-0.5 text-[11px]">
          {formatCurrencyShort(f.semClass)} sem classificação (vendas anteriores a 09/11/2026)
        </div>
      )}

      <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#777]">
        Recuperação sobre o front
      </div>
      <div className="mt-1.5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-6">
        <div>
          <span className="text-lg font-bold tracking-[-0.02em] text-white">
            {formatPercent(f.pctSobreTotal, 2)}
          </span>{" "}
          do total
        </div>
        <div>
          <span className="text-lg font-bold tracking-[-0.02em] text-[#80d7f8]">
            {f.novas > 0 ? formatPercent(f.pctSobreNovas, 2) : "—"}
          </span>{" "}
          das vendas novas
        </div>
      </div>
    </div>
  );
}

function DashboardPage() {
  const { metrics: m, loading } = useMetrics();
  const { channels } = useFilters();
  const active = getActiveCategories(channels);

  const pct1 = (v: number) => formatPercent(v, 1);

  // Taxa de conversão: filtros com carrinho (Todos, SMS, Email) usam carrinhos abandonados como base;
  // filtros com Remarketing usam os leads que receberam o remarketing.
  const taxaSms = active.has("sms");
  const taxaEmail = active.has("email");
  const taxaRmktSms = active.has("rmktSms");
  const taxaRmktEmail = active.has("rmktEmail");

  return (
    <AppLayout title="Dashboard">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          <MetricCard
            label="Carrinhos Abandonados"
            icon={ShoppingCart}
            loading={loading}
            value={formatNumber(m.carrinhosAbandonados.total)}
            subInfo={
              <ChannelSub
                sms={formatNumber(m.carrinhosAbandonados.sms)}
                email={formatNumber(m.carrinhosAbandonados.email)}
              />
            }
          />
          <MetricCard
            label="Disparos Feitos"
            icon={Send}
            loading={loading}
            value={formatNumber(m.disparosFeitos.total)}
            subInfo={<BreakdownSub b={m.disparosFeitos} active={active} fmt={formatNumber} />}
          />
          <MetricCard
            label="Vendas Recuperadas"
            icon={TrendingUp}
            variant="brand"
            loading={loading}
            value={formatNumber(m.vendasRecuperadas.total)}
            subInfo={<BreakdownSub b={m.vendasRecuperadas} active={active} fmt={formatNumber} />}
          />
          <MetricCard
            label="Taxa de Conversão"
            icon={Target}
            loading={loading}
            value={pct1(m.taxaConversao.total)}
            subInfo={
              taxaSms || taxaEmail ? (
                <div className="space-y-0.5">
                  <ChannelSub
                    sms={pct1(m.taxaConversao.sms)}
                    email={pct1(m.taxaConversao.email)}
                    showSms={taxaSms}
                    showEmail={taxaEmail}
                  />
                  {(taxaRmktSms || taxaRmktEmail) && m.rmktLeads.total > 0 && (
                    <div>RMKT: {pct1(m.taxaConversao.rmkt)}</div>
                  )}
                </div>
              ) : (
                <ChannelSub
                  prefix="RMKT — "
                  sms={pct1(m.taxaConversao.rmktSms)}
                  email={pct1(m.taxaConversao.rmktEmail)}
                  showSms={taxaRmktSms}
                  showEmail={taxaRmktEmail}
                />
              )
            }
          />
          <MetricCard
            label="Ticket Médio"
            icon={Receipt}
            loading={loading}
            value={formatCurrency(m.ticketMedio.total)}
            subInfo={<BreakdownSub b={m.ticketMedio} active={active} fmt={formatCurrency} />}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <MetricCard
            label="Valor Recuperado"
            icon={BadgeDollarSign}
            variant="brand"
            loading={loading}
            value={formatCurrency(m.receitaRecuperada.total)}
            subInfo={<BreakdownSub b={m.receitaRecuperada} active={active} fmt={formatCurrency} />}
          />
          <MetricCard
            label="Comissão Lumix"
            icon={DollarSign}
            variant="brand2"
            loading={loading}
            value={formatCurrency(m.comissaoLumix)}
            subInfo="13% sobre receita recuperada + remarketing no período"
          />
          <MetricCard
            label="Faturamento do Front"
            icon={Wallet}
            loading={loading}
            value={formatCurrency(m.front.total)}
            subInfo={<FrontSub f={m.front} />}
          />
        </div>

        <SequenceTable />
        <RecoveryChart />
        <LeadsTable />
      </div>
    </AppLayout>
  );
}
