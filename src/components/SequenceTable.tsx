import { ChevronRight, Inbox } from "lucide-react";
import {
  useSequenceMetrics, summarizeRows, topRevenueKey,
  type SequenceRow,
} from "@/hooks/useSequenceMetrics";
import { usePersistedToggle } from "@/hooks/usePersistedToggle";
import { formatCurrencyShort, formatNumber, formatPercent } from "@/lib/format";

const CHANNEL_COLOR = { SMS: "#80d7f8", Email: "#e65ff5" } as const;
const TOP_COLOR = "#22c55e";

const HEADERS = ["Mensagem", "Disparos", "Vendas", "Conversão", "Receita", "Kit 1", "Kit 2", "Kit 3"];

const disparosText = (r: SequenceRow) => (r.disparos === null ? "—" : formatNumber(r.disparos));
const conversaoText = (r: SequenceRow) => (r.conversao === null ? "—" : formatPercent(r.conversao, 1));
const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;

export function SequenceTable() {
  const { rows, loading, error } = useSequenceMetrics();
  const [rmktOpen, toggleRmkt] = usePersistedToggle("tailgrab:sequence-rmkt-open");

  // Carrinho sempre visível; remarketing num grupo recolhível; "Sem identificação" fora do grupo
  const cart = rows.filter((r) => r.kind === "cart");
  const rmkt = rows.filter((r) => r.kind === "rmkt");
  const unknown = rows.filter((r) => r.kind === "unknown");

  const rmktTotals = summarizeRows(rmkt);
  // "Maior receita" considera só as linhas visíveis (com o grupo fechado, as RMKT não concorrem)
  const topKey = topRevenueKey([...cart, ...(rmktOpen ? rmkt : []), ...unknown]);

  return (
    <div className="surface-panel p-6">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-white">Desempenho por mensagem</h2>
        <p className="text-xs text-[#555] mt-1">
          Disparos, vendas e kits de cada mensagem da sequência no período
        </p>
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#0a0a0a]">
              {HEADERS.map((h, i) => (
                <th
                  key={h}
                  className={`text-[11px] font-semibold uppercase tracking-[0.08em] text-[#555] px-4 py-3 ${i === 0 ? "text-left" : "text-right"}`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 7 }).map((_, i) => (
                <tr key={i} className="border-b border-[#0f0f0f]">
                  {HEADERS.map((h) => (
                    <td key={h} className="px-4 py-3.5">
                      <div className="h-4 rounded animate-pulse bg-white/[0.04]" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={HEADERS.length} className="py-16 text-center">
                  <EmptyState error={error} size={48} />
                </td>
              </tr>
            ) : (
              <>
                {cart.map((r) => (
                  <DataRow key={r.key} row={r} top={r.key === topKey} />
                ))}

                {rmkt.length > 0 && (
                  <tr
                    onClick={toggleRmkt}
                    className="cursor-pointer border-b border-[#0f0f0f] bg-white/[0.02] transition-colors hover:bg-white/[0.035]"
                  >
                    <td className="px-4 py-2.5">
                      <GroupToggle open={rmktOpen} onToggle={toggleRmkt} />
                    </td>
                    <Num className="text-[#666]">{formatNumber(rmktTotals.disparos)}</Num>
                    <Num className="text-[#666]">{formatNumber(rmktTotals.vendas)}</Num>
                    <Num className="text-[#666]">{formatPercent(rmktTotals.conversao, 1)}</Num>
                    <Num className="text-[#666]">{formatCurrencyShort(rmktTotals.receita)}</Num>
                    <td colSpan={3} />
                  </tr>
                )}
                {rmktOpen &&
                  rmkt.map((r) => <DataRow key={r.key} row={r} top={r.key === topKey} indent />)}

                {unknown.map((r) => (
                  <DataRow key={r.key} row={r} top={r.key === topKey} />
                ))}
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Cards mobile */}
      <div className="flex md:hidden flex-col divide-y divide-[#0f0f0f]">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="py-4 space-y-2">
              <div className="h-4 w-40 rounded animate-pulse bg-white/[0.04]" />
              <div className="h-3 w-full rounded animate-pulse bg-white/[0.03]" />
              <div className="h-3 w-2/3 rounded animate-pulse bg-white/[0.03]" />
            </div>
          ))
        ) : rows.length === 0 ? (
          <div className="py-16 text-center">
            <EmptyState error={error} size={40} />
          </div>
        ) : (
          <>
            {cart.map((r) => (
              <DataCard key={r.key} row={r} top={r.key === topKey} />
            ))}

            {rmkt.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
                <GroupToggle open={rmktOpen} onToggle={toggleRmkt} />
                <span className="text-[11px] text-[#666] tabular-nums">
                  {plural(rmktTotals.disparos, "disparo", "disparos")} ·{" "}
                  {plural(rmktTotals.vendas, "venda", "vendas")} ·{" "}
                  {formatPercent(rmktTotals.conversao, 1)} · {formatCurrencyShort(rmktTotals.receita)}
                </span>
              </div>
            )}
            {rmktOpen && rmkt.map((r) => <DataCard key={r.key} row={r} top={r.key === topKey} />)}

            {unknown.map((r) => (
              <DataCard key={r.key} row={r} top={r.key === topKey} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

/** Botão do cabeçalho recolhível "Remarketing" (chevron + texto) */
function GroupToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation(); // na tabela a linha inteira também alterna
        onToggle();
      }}
      className="flex items-center gap-2 text-[#999] transition-colors hover:text-white"
    >
      <ChevronRight
        size={14}
        className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
      />
      <span className="text-[11px] font-semibold uppercase tracking-[0.08em]">Remarketing</span>
    </button>
  );
}

function DataRow({ row: r, top, indent }: { row: SequenceRow; top: boolean; indent?: boolean }) {
  return (
    <tr
      className="border-b border-[#0f0f0f] hover:bg-white/[0.015] transition-colors"
      style={
        top
          ? { backgroundColor: "rgba(34,197,94,0.06)", boxShadow: `inset 2px 0 0 ${TOP_COLOR}` }
          : undefined
      }
    >
      <td className={`py-3.5 pr-4 ${indent ? "pl-10" : "pl-4"}`}>
        <MessageLabel row={r} top={top} />
      </td>
      <Num>{disparosText(r)}</Num>
      <Num className="text-white font-medium">{formatNumber(r.vendas)}</Num>
      <Num>{conversaoText(r)}</Num>
      <Num className="font-semibold" style={{ color: top ? TOP_COLOR : "#fff" }}>
        {formatCurrencyShort(r.receita)}
      </Num>
      <Num>{formatNumber(r.kit1)}</Num>
      <Num>{formatNumber(r.kit2)}</Num>
      <Num>{formatNumber(r.kit3)}</Num>
    </tr>
  );
}

function DataCard({ row: r, top }: { row: SequenceRow; top: boolean }) {
  return (
    <div
      className="py-4 space-y-3"
      style={
        top
          ? {
              backgroundColor: "rgba(34,197,94,0.06)",
              boxShadow: `inset 2px 0 0 ${TOP_COLOR}`,
              paddingLeft: 12,
              paddingRight: 12,
            }
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-2">
        <MessageLabel row={r} top={top} />
        <span
          className="text-[13px] font-semibold tabular-nums"
          style={{ color: top ? TOP_COLOR : "#fff" }}
        >
          {formatCurrencyShort(r.receita)}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-x-3 gap-y-2">
        <Stat label="Disparos" value={disparosText(r)} />
        <Stat label="Vendas" value={formatNumber(r.vendas)} strong />
        <Stat label="Conversão" value={conversaoText(r)} />
        <Stat label="Kit 1" value={formatNumber(r.kit1)} />
        <Stat label="Kit 2" value={formatNumber(r.kit2)} />
        <Stat label="Kit 3" value={formatNumber(r.kit3)} />
      </div>
    </div>
  );
}

function MessageLabel({ row, top }: { row: SequenceRow; top: boolean }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <span
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ background: CHANNEL_COLOR[row.channel] }}
      />
      <span className="text-[#ddd] font-medium truncate">{row.label}</span>
      {top && (
        <span
          className="inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold"
          style={{ backgroundColor: "rgba(34,197,94,0.10)", color: TOP_COLOR }}
        >
          Maior receita
        </span>
      )}
    </div>
  );
}

function Num({
  children,
  className = "text-[#aaa]",
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <td className={`px-4 py-3.5 text-right tabular-nums ${className}`} style={style}>
      {children}
    </td>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555]">{label}</div>
      <div className={`text-[13px] tabular-nums ${strong ? "text-white font-medium" : "text-[#aaa]"}`}>
        {value}
      </div>
    </div>
  );
}

function EmptyState({ error, size }: { error: string | null; size: number }) {
  return (
    <>
      <Inbox size={size} className="mx-auto text-[#333] mb-3" />
      <div className="text-sm text-[#444]">
        {error ? "Erro ao carregar o desempenho por mensagem" : "Nenhuma mensagem com venda no período"}
      </div>
    </>
  );
}
