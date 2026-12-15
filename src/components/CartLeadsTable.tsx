import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Inbox, Search } from "lucide-react";
import type { CartLeadRow, CartLeadsLocalFilters } from "@/hooks/useCartLeads";
import { formatCurrency } from "@/lib/format";
import { formatRecDateTime, recDbToDate } from "@/lib/dates";

const HEADERS = ["Data / hora", "Lead", "Canal", "Evento", "Produto", "Kit", "Valor do carrinho"];

const SMS_COLOR = "#80d7f8";
const EMAIL_COLOR = "#e65ff5";

function formatPhone(n: string) {
  const d = n.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return n;
}

function Chip({ label, color }: { label: string; color: string }) {
  return (
    <span className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold" style={{ color, backgroundColor: `${color}1a` }}>
      {label}
    </span>
  );
}

function CanalBadge({ canal }: { canal: CartLeadRow["canal"] }) {
  return (
    <span className="inline-flex items-center gap-1">
      {canal !== "EMAIL" && <Chip label="SMS" color={SMS_COLOR} />}
      {canal !== "SMS" && <Chip label="Email" color={EMAIL_COLOR} />}
    </span>
  );
}

function EventoBadge({ row }: { row: CartLeadRow }) {
  if (row.evento === "recompra") {
    return (
      <span
        className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold text-[#22c55e] bg-[#22c55e]/10"
        title="Cliente que já tinha comprado e voltou a fazer carrinho"
      >
        Recompra #{row.recompra ?? 1}
      </span>
    );
  }
  return <span className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold border border-[#2a2a2a] text-[#ccc]">Carrinho abandonado</span>;
}

function Select({
  label, value, options, onChange, width = "w-44",
}: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const current = options.find((o) => o.value === value)?.label ?? value;
  const active = value !== "Todos";
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className={[
          "h-9 flex items-center gap-2 rounded-lg border px-3.5 text-sm transition-colors",
          active ? "bg-[rgba(128,215,248,0.12)] border-[#80d7f8] text-[#80d7f8]" : "bg-[#0f0f0f] border-[#1e1e1e] text-[#ccc] hover:bg-[#161616]",
        ].join(" ")}
      >
        <span className={active ? "text-[#80d7f8]/70 text-xs" : "text-[#666] text-xs"}>{label}:</span>
        <span className="text-xs whitespace-nowrap">{current}</span>
        <ChevronDown size={14} className={active ? "text-[#80d7f8]/70" : "text-[#666]"} />
      </button>
      {open && (
        <div className={`absolute right-0 mt-1.5 ${width} rounded-lg bg-[#0f0f0f] border border-[#1e1e1e] py-1 shadow-lg z-20`}>
          {options.map((opt) => (
            <button
              key={opt.value}
              onClick={() => { onChange(opt.value); setOpen(false); }}
              className={["w-full text-left px-3 py-1.5 text-sm transition-colors hover:bg-[#161616]", opt.value === value ? "text-[#80d7f8]" : "text-[#ccc]"].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const EVENTO_OPTIONS = [
  { value: "Todos", label: "Todos" },
  { value: "carrinho_abandonado", label: "Carrinho abandonado" },
  { value: "recompra", label: "Recompra" },
];
const PRODUCT_OPTIONS = [
  { value: "Todos", label: "Todos" },
  { value: "TMC", label: "TMC" },
  { value: "UBP", label: "UBP" },
];

function exportCsv(rows: CartLeadRow[]) {
  const head = ["data_hora", "nome", "telefone", "email", "canal", "evento", "recompra", "produto", "variante", "kit", "valor_carrinho"];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      recDbToDate(r.date).toLocaleString("pt-BR"),
      r.name, r.number, r.email, r.canal,
      r.evento === "recompra" ? "Recompra" : "Carrinho abandonado",
      r.recompra ?? "", r.product, r.amount, r.kit ?? "", r.valor ?? "",
    ].map(esc).join(";"),
  );
  const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

interface Props {
  rows: CartLeadRow[];
  allFiltered: CartLeadRow[];
  totalPages: number;
  page: number;
  setPage: (updater: number | ((p: number) => number)) => void;
  filters: CartLeadsLocalFilters;
  setFilters: (patch: Partial<CartLeadsLocalFilters>) => void;
  loading: boolean;
}

export function CartLeadsTable({ rows, allFiltered, totalPages, page, setPage, filters, setFilters, loading }: Props) {
  return (
    <div className="surface-panel p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-sm font-semibold text-white">
          Leads do webhook
          <span className="ml-2 text-xs font-normal text-[#555]">{allFiltered.length} no período</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#444]" />
            <input
              value={filters.search}
              onChange={(e) => { setFilters({ search: e.target.value }); setPage(1); }}
              placeholder="Nome, telefone ou e-mail..."
              className="h-9 w-60 rounded-lg bg-[#0a0a0a] border border-[#1e1e1e] pl-9 pr-3 text-sm text-white placeholder-[#444] focus:border-[#80d7f8] transition-colors outline-none"
            />
          </div>
          <Select label="Evento" value={filters.evento} options={EVENTO_OPTIONS} onChange={(v) => { setFilters({ evento: v as CartLeadsLocalFilters["evento"] }); setPage(1); }} width="w-48" />
          <Select label="Produto" value={filters.product} options={PRODUCT_OPTIONS} onChange={(v) => { setFilters({ product: v as CartLeadsLocalFilters["product"] }); setPage(1); }} width="w-32" />
          <button
            onClick={() => exportCsv(allFiltered)}
            disabled={allFiltered.length === 0}
            className="h-9 flex items-center gap-1.5 rounded-lg bg-[#0f0f0f] border border-[#1e1e1e] px-3 text-xs text-[#aaa] hover:bg-[#161616] hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title="Exportar os leads filtrados em CSV"
          >
            <Download size={13} />
            CSV
          </button>
        </div>
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#0a0a0a]">
              {HEADERS.map((h) => (
                <th key={h} className="text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-[#555] px-4 py-3">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 10 }).map((_, i) => (
                <tr key={i} className="border-b border-[#0f0f0f]">
                  {HEADERS.map((h) => (
                    <td key={h} className="px-4 py-3.5"><div className="h-4 rounded animate-pulse bg-white/[0.04]" /></td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={HEADERS.length} className="py-16 text-center">
                  <Inbox size={48} className="mx-auto text-[#333] mb-3" />
                  <div className="text-sm text-[#444]">Nenhum lead no período</div>
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-[#0f0f0f] hover:bg-white/[0.015] transition-colors">
                  <td className="px-4 py-3.5 text-[#888] text-xs whitespace-nowrap">{formatRecDateTime(row.date)}</td>
                  <td className="px-4 py-3.5">
                    <div className="text-[13px] text-white leading-tight">{row.name}</div>
                    <div className="text-[11px] text-[#666] font-mono leading-tight mt-0.5">{row.email || "—"}</div>
                    {row.number && <div className="text-[11px] text-[#555] font-mono leading-tight">{formatPhone(row.number)}</div>}
                  </td>
                  <td className="px-4 py-3.5"><CanalBadge canal={row.canal} /></td>
                  <td className="px-4 py-3.5"><EventoBadge row={row} /></td>
                  <td className="px-4 py-3.5 text-[#aaa] text-sm" title={row.amount}>{row.product}</td>
                  <td className="px-4 py-3.5 text-[#ddd] text-sm" title={row.amount}>{row.kit ?? "—"}</td>
                  <td className="px-4 py-3.5 text-[13px] font-semibold text-white">{row.valor !== null ? formatCurrency(row.valor) : <span className="text-[#444] font-normal">—</span>}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex md:hidden flex-col divide-y divide-[#0f0f0f]">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="p-4 space-y-2">
              <div className="h-4 w-48 rounded animate-pulse bg-white/[0.04]" />
              <div className="h-3 w-32 rounded animate-pulse bg-white/[0.03]" />
            </div>
          ))
        ) : rows.length === 0 ? (
          <div className="py-16 text-center">
            <Inbox size={40} className="mx-auto text-[#333] mb-3" />
            <div className="text-sm text-[#444]">Nenhum lead no período</div>
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-white truncate">{row.name}</span>
                <CanalBadge canal={row.canal} />
              </div>
              <div className="text-xs text-[#888] font-mono truncate">{row.email || formatPhone(row.number)}</div>
              <div className="flex items-center gap-2 text-xs text-[#666]">
                <EventoBadge row={row} />
                <span>{row.product} · Kit <span className="text-[#aaa]">{row.kit ?? "—"}</span></span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-[#555]">{formatRecDateTime(row.date)}</span>
                <span className="text-[13px] font-semibold text-white">{row.valor !== null ? formatCurrency(row.valor) : "—"}</span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-end gap-3 mt-4 pt-3">
        <span className="text-xs text-[#555]">Página {page} de {totalPages}</span>
        <button
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={page === 1}
          className="h-8 w-8 flex items-center justify-center rounded-md bg-[#111] border border-[#1e1e1e] text-[#888] transition-colors hover:border-[#80d7f8] hover:text-[#80d7f8] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft size={14} />
        </button>
        <button
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          disabled={page >= totalPages}
          className="h-8 w-8 flex items-center justify-center rounded-md bg-[#111] border border-[#1e1e1e] text-[#888] transition-colors hover:border-[#80d7f8] hover:text-[#80d7f8] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
