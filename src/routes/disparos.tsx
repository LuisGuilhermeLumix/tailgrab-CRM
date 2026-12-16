import { createFileRoute } from "@tanstack/react-router";
import { Mail, MessageSquare, Radio, RefreshCw, Repeat, Send, Tag } from "lucide-react";
import { useState } from "react";
import { AppLayout } from "@/components/AppLayout";
import { MetricCard } from "@/components/MetricCard";
import { DisparosTable } from "@/components/DisparosTable";
import { useDisparos, type DisparosLocalFilters } from "@/hooks/useDisparos";
import { formatCurrency, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/disparos")({
  head: () => ({
    meta: [
      { title: "Disparos — Lumix Recovery" },
      { name: "description", content: "Cada mensagem enviada, em tempo real: lead, canal, kit e valor da oferta." },
    ],
  }),
  component: DisparosPage,
});

const INITIAL_FILTERS: DisparosLocalFilters = {
  message: "Todos",
  kit: "Todos",
  product: "Todos",
  origin: "Todos",
  search: "",
};

function DisparosPage() {
  const [filters, setFiltersState] = useState<DisparosLocalFilters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const { rows, filtered, summary, totalPages, loading, lastUpdate, live, refresh } = useDisparos(filters, page);

  const setFilters = (patch: Partial<DisparosLocalFilters>) =>
    setFiltersState((f) => ({ ...f, ...patch }));

  return (
    <AppLayout title="Disparos">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 -mb-2">
          <div className="flex items-center gap-2 text-xs text-[#555]">
            <span className="relative flex h-2 w-2">
              {live && <span className="absolute inline-flex h-full w-full rounded-full bg-[#22c55e] opacity-60 animate-ping" />}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${live ? "bg-[#22c55e]" : "bg-[#444]"}`} />
            </span>
            {live ? "Tempo real ativo" : "Conectando ao tempo real..."}
            {lastUpdate && (
              <span className="text-[#444]">
                · atualizado {lastUpdate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
            )}
          </div>
          <button
            onClick={refresh}
            className="flex items-center gap-1.5 text-xs text-[#666] hover:text-[#80d7f8] transition-colors"
          >
            <RefreshCw size={12} />
            Atualizar
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <MetricCard label="Disparos" icon={Send} loading={loading} value={formatNumber(summary.total)} />
          <MetricCard
            label="SMS"
            icon={MessageSquare}
            loading={loading}
            value={<span className="text-[#80d7f8]">{formatNumber(summary.sms)}</span>}
          />
          <MetricCard
            label="Email"
            icon={Mail}
            loading={loading}
            value={<span className="text-[#e65ff5]">{formatNumber(summary.email)}</span>}
          />
          <MetricCard
            label="Remarketing"
            icon={Radio}
            loading={loading}
            value={formatNumber(summary.rmkt)}
            subInfo={summary.backfill ? `${formatNumber(summary.backfill)} via backfill` : undefined}
          />
          <MetricCard
            label="Recompra"
            icon={Repeat}
            loading={loading}
            value={<span className="text-[#22c55e]">{formatNumber(summary.recompra)}</span>}
            subInfo="Carrinhos de quem já tinha comprado"
          />
          <MetricCard
            label="Valor ofertado"
            icon={Tag}
            loading={loading}
            value={formatCurrency(summary.offered)}
            subInfo="Soma do preço com desconto das ofertas enviadas"
          />
        </div>

        <DisparosTable
          rows={rows}
          allFiltered={filtered}
          totalPages={totalPages}
          page={page}
          setPage={setPage}
          filters={filters}
          setFilters={setFilters}
          loading={loading}
        />
      </div>
    </AppLayout>
  );
}
