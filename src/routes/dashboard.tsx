import { createFileRoute } from "@tanstack/react-router";
import { Send, TrendingUp, Target, Receipt, DollarSign, Wallet, ShoppingCart, BadgeDollarSign } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { MetricCard } from "@/components/MetricCard";
import { RemarketingCard } from "@/components/RemarketingCard";
import { SequenceTable } from "@/components/SequenceTable";
import { RecoveryChart } from "@/components/RecoveryChart";
import { LeadsTable } from "@/components/LeadsTable";
import { useMetrics, type Breakdown, type FrontRevenue } from "@/hooks/useMetrics";
import { useFilters, getActiveCategories } from "@/hooks/useFilters";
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

/** Rodapé "SMS: X | Email: Y" dos cards de carrinho; mostra só os canais do filtro */
function ChannelSub({
  sms,
  email,
  showSms = true,
  showEmail = true,
}: {
  sms: string;
  email: string;
  showSms?: boolean;
  showEmail?: boolean;
}) {
  const line = [showSms ? `SMS: ${sms}` : null, showEmail ? `Email: ${email}` : null]
    .filter(Boolean)
    .join(" | ");
  return line ? <div>{line}</div> : null;
}

/**
 * Rodapé dos cards que somam carrinho + remarketing (Vendas Recuperadas e Valor Recuperado):
 *   SMS: X | Email: Y              ← só carrinho
 *   RMKT SMS: X | RMKT Email: Y    ← remarketing, sempre visível (mesmo zerado)
 */
function RecoveredSub({
  b,
  fmt,
  showSms,
  showEmail,
}: {
  b: Breakdown;
  fmt: (v: number) => string;
  showSms: boolean;
  showEmail: boolean;
}) {
  const rmkt = [
    showSms ? `RMKT SMS: ${fmt(b.rmktSms)}` : null,
    showEmail ? `RMKT Email: ${fmt(b.rmktEmail)}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  return (
    <div className="space-y-0.5">
      <ChannelSub sms={fmt(b.sms)} email={fmt(b.email)} showSms={showSms} showEmail={showEmail} />
      {rmkt && <div>{rmkt}</div>}
    </div>
  );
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

  // O filtro de canal vale para o carrinho e para o remarketing daquele canal
  const showSms = active.has("sms");
  const showEmail = active.has("email");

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
            subInfo={
              <ChannelSub
                sms={formatNumber(m.disparosFeitos.sms)}
                email={formatNumber(m.disparosFeitos.email)}
                showSms={showSms}
                showEmail={showEmail}
              />
            }
          />
          <MetricCard
            label="Vendas Recuperadas"
            icon={TrendingUp}
            variant="brand"
            loading={loading}
            value={formatNumber(m.vendasRecuperadas.total)}
            subInfo={
              <RecoveredSub b={m.vendasRecuperadas} fmt={formatNumber} showSms={showSms} showEmail={showEmail} />
            }
          />
          <MetricCard
            label="Taxa de Conversão"
            icon={Target}
            loading={loading}
            value={pct1(m.taxaConversao.total)}
            subInfo={
              <ChannelSub
                sms={pct1(m.taxaConversao.sms)}
                email={pct1(m.taxaConversao.email)}
                showSms={showSms}
                showEmail={showEmail}
              />
            }
          />
          <MetricCard
            label="Ticket Médio"
            icon={Receipt}
            loading={loading}
            value={formatCurrency(m.ticketMedio.total)}
            subInfo={
              <ChannelSub
                sms={formatCurrency(m.ticketMedio.sms)}
                email={formatCurrency(m.ticketMedio.email)}
                showSms={showSms}
                showEmail={showEmail}
              />
            }
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <MetricCard
            label="Valor Recuperado"
            icon={BadgeDollarSign}
            variant="brand"
            loading={loading}
            value={formatCurrency(m.receitaRecuperada.total)}
            subInfo={
              <RecoveredSub b={m.receitaRecuperada} fmt={formatCurrency} showSms={showSms} showEmail={showEmail} />
            }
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

        <RemarketingCard data={m.remarketing} loading={loading} showSms={showSms} showEmail={showEmail} />
        <SequenceTable />
        <RecoveryChart />
        <LeadsTable />
      </div>
    </AppLayout>
  );
}
