import { Fragment } from "react";
import { Inbox } from "lucide-react";
import { useSequenceMetrics, type SequenceRow } from "@/hooks/useSequenceMetrics";
import { formatCurrencyShort, formatNumber, formatPercent } from "@/lib/format";

const CHANNEL_COLOR = { SMS: "#80d7f8", Email: "#e65ff5" } as const;
const TOP_COLOR = "#22c55e";

const HEADERS = ["Mensagem", "Disparos", "Vendas", "Conversão", "Receita", "Kit 1", "Kit 2", "Kit 3"];

const disparosText = (r: SequenceRow) => (r.disparos === null ? "—" : formatNumber(r.disparos));
const conversaoText = (r: SequenceRow) => (r.conversao === null ? "—" : formatPercent(r.conversao, 1));

/** Separador fino acima da primeira linha de remarketing, quando há linhas de carrinho antes dela */
const startsRmkt = (rows: SequenceRow[], i: number) => rows[i].rmkt && i > 0 && !rows[i - 1].rmkt;

export function SequenceTable() {
  const { rows, topKey, loading, error } = useSequenceMetrics();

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
              rows.map((r, i) => {
                const top = r.key === topKey;
                return (
                  <Fragment key={r.key}>
                    {startsRmkt(rows, i) && (
                      <tr aria-hidden="true">
                        <td colSpan={HEADERS.length} className="p-0">
                          <div className="h-px bg-[#2a2a2a]" />
                        </td>
                      </tr>
                    )}
                    <tr
                      className="border-b border-[#0f0f0f] hover:bg-white/[0.015] transition-colors"
                      style={
                        top
                          ? { backgroundColor: "rgba(34,197,94,0.06)", boxShadow: `inset 2px 0 0 ${TOP_COLOR}` }
                          : undefined
                      }
                    >
                      <td className="px-4 py-3.5">
                        <MessageLabel row={r} top={top} />
                      </td>
                      <Num>{disparosText(r)}</Num>
                      <Num className="text-white font-medium">{formatNumber(r.vendas)}</Num>
                      <Num>{conversaoText(r)}</Num>
                      <Num
                        className="font-semibold"
                        style={{ color: top ? TOP_COLOR : "#fff" }}
                      >
                        {formatCurrencyShort(r.receita)}
                      </Num>
                      <Num>{formatNumber(r.kit1)}</Num>
                      <Num>{formatNumber(r.kit2)}</Num>
                      <Num>{formatNumber(r.kit3)}</Num>
                    </tr>
                  </Fragment>
                );
              })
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
          rows.map((r, i) => {
            const top = r.key === topKey;
            return (
              <div
                key={r.key}
                className="py-4 space-y-3"
                style={{
                  ...(startsRmkt(rows, i) ? { borderTop: "1px solid #2a2a2a" } : {}),
                  ...(top
                    ? {
                        backgroundColor: "rgba(34,197,94,0.06)",
                        boxShadow: `inset 2px 0 0 ${TOP_COLOR}`,
                        paddingLeft: 12,
                        paddingRight: 12,
                      }
                    : {}),
                }}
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
          })
        )}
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
