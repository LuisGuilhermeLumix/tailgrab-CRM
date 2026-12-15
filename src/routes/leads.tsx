import { createFileRoute } from "@tanstack/react-router";
import { Mail, MessageSquare, RefreshCw, Repeat, ShoppingCart, Tag, Users } from "lucide-react";
import { useState } from "react";
import { AppLayout } from "@/components/AppLayout";
import { MetricCard } from "@/components/MetricCard";
import { CartLeadsTable } from "@/components/CartLeadsTable";
import { useCartLeads, type CartLeadsLocalFilters } from "@/hooks/useCartLeads";
import { formatCurrency, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/leads")({
  head: () => ({
    meta: [
      { title: "Leads — Lumix Recovery" },
      { name: "description", content: "Leads que caíram no webhook de carrinho da Shopify, em tempo real." },
    ],
  }),
  component: LeadsPage,
});

const INITIAL_FILTERS: CartLeadsLocalFilters = { evento: "Todos", product: "Todos", search: "" };

function LeadsPage() {
  const [filters, setFiltersState] = useState<CartLeadsLocalFilters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const { rows, filtered, summary, totalPages, loading, lastUpdate, live, refresh } = useCartLeads(filters, page);

  const setFilters = (patch: Partial<CartLeadsLocalFilters>) => setFiltersState((f) => ({ ...f, ...patch }));

  return (
    <AppLayout title="Leads">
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
          <button onClick={refresh} className="flex items-center gap-1.5 text-xs text-[#666] hover:text-[#80d7f8] transition-colors">
            <RefreshCw size={12} />
            Atualizar
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <MetricCard label="Leads" icon={Users} loading={loading} value={formatNumber(summary.total)} subInfo="Hora em que caíram no webhook" />
          <MetricCard label="Carrinhos" icon={ShoppingCart} loading={loading} value={formatNumber(summary.carrinhos)} />
          <MetricCard
            label="Recompras"
            icon={Repeat}
            loading={loading}
            value={<span className="text-[#22c55e]">{formatNumber(summary.recompras)}</span>}
            subInfo="Clientes que já tinham comprado"
          />
          <MetricCard label="SMS" icon={MessageSquare} loading={loading} value={<span className="text-[#80d7f8]">{formatNumber(summary.sms)}</span>} />
          <MetricCard label="Email" icon={Mail} loading={loading} value={<span className="text-[#e65ff5]">{formatNumber(summary.email)}</span>} />
          <MetricCard label="Valor em carrinho" icon={Tag} loading={loading} value={formatCurrency(summary.valor)} subInfo="Soma do total dos carrinhos" />
        </div>

        <CartLeadsTable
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
