import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Inbox, Search } from "lucide-react";
import type { DisparoRow, DisparosLocalFilters } from "@/hooks/useDisparos";
import { MESSAGE_OPTIONS } from "@/lib/offers";
import { formatCurrency } from "@/lib/format";
import { formatRecDateTime, recDbToDate } from "@/lib/dates";

const HEADERS = ["Data / hora", "Lead", "Canal", "Mensagem", "Produto", "Kit", "Desconto", "Valor da oferta"];

const CHANNEL_COLOR = { SMS: "#80d7f8", EMAIL: "#e65ff5" } as const;

const formatDateTime = formatRecDateTime;

function formatPhone(n: string) {
  const d = n.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return n;
}

export function ChannelBadge({ channel }: { channel: "SMS" | "EMAIL" }) {
  const color = CHANNEL_COLOR[channel];
  return (
    <span
      className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold"
      style={{ color, backgroundColor: `${color}1a` }}
    >
      {channel === "SMS" ? "SMS" : "Email"}
    </span>
  );
}

function MessageBadge({ row }: { row: DisparoRow }) {
  const rmkt = row.parsed.kind === "RMKT";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={[
          "inline-block rounded px-2 py-0.5 text-[11px] font-semibold border",
          rmkt ? "border-[#e65ff5]/40 text-[#e65ff5]" : "border-[#2a2a2a] text-[#ccc]",
        ].join(" ")}
      >
        {row.parsed.label}
      </span>
      {row.recompra !== null && (
        <span
          className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold text-[#22c55e] bg-[#22c55e]/10"
          title="Carrinho de cliente que já tinha comprado"
        >
          Recompra #{row.recompra}
        </span>
      )}
      {row.status === "backfill" && (
        <span
          className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold text-[#f5a524] bg-[#f5a524]/10"
          title="Enviado por workflow de backfill, fora do fluxo normal"
        >
          Backfill
        </span>
      )}
    </span>
  );
}

function OfferCell({ row }: { row: DisparoRow }) {
  if (row.offerPrice === null) return <span className="text-[#444]">—</span>;
  return (
    <div className="leading-tight">
      <div className="text-[13px] font-semibold text-white">{formatCurrency(row.offerPrice)}</div>
      {row.basePrice !== null && row.discountPct ? (
        <div className="text-[11px] text-[#555] line-through">{formatCurrency(row.basePrice)}</div>
      ) : null}
    </div>
  );
}

function DiscountCell({ row }: { row: DisparoRow }) {
  if (row.discountPct === null) return <span className="text-[#444]">—</span>;
  if (row.discountPct === 0) return <span className="text-[#666] text-xs">sem desconto</span>;
  return <span className="text-[#22c55e] text-xs font-semibold">{row.discountPct}% OFF</span>;
}

/** Dropdown simples no padrão do filtro de evento do Tracking */
function Select({
  label,
  value,
  options,
  onChange,
  width = "w-44",
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  width?: string;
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
          active
            ? "bg-[rgba(128,215,248,0.12)] border-[#80d7f8] text-[#80d7f8]"
            : "bg-[#0f0f0f] border-[#1e1e1e] text-[#ccc] hover:bg-[#161616]",
        ].join(" ")}
      >
        <span className={active ? "text-[#80d7f8]/70 text-xs" : "text-[#666] text-xs"}>{label}:</span>
        <span className="text-xs whitespace-nowrap">{current}</span>
        <ChevronDown size={14} className={active ? "text-[#80d7f8]/70" : "text-[#666]"} />
      </button>
      {open && (
        <div className={`absolute right-0 mt-1.5 ${width} rounded-lg bg-[#0f0f0f] border border-[#1e1e1e] py-1 shadow-lg z-20 max-h-72 overflow-y-auto`}>
          {options.map((opt) => (
            <button
              key={opt.value}
              onClick={() => { onChange(opt.value); setOpen(false); }}
              className={[
                "w-full text-left px-3 py-1.5 text-sm transition-colors hover:bg-[#161616]",
                opt.value === value ? "text-[#80d7f8]" : "text-[#ccc]",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const KIT_OPTIONS = [
  { value: "Todos", label: "Todos" },
  { value: "1", label: "Kit 1" },
  { value: "2", label: "Kit 2" },
  { value: "3", label: "Kit 3" },
];
const PRODUCT_OPTIONS = [
  { value: "Todos", label: "Todos" },
  { value: "TMC", label: "TMC" },
  { value: "UBP", label: "UBP" },
];
const ORIGIN_OPTIONS = [
  { value: "Todos", label: "Todos" },
  { value: "normal", label: "Fluxo normal" },
  { value: "backfill", label: "Backfill" },
];

function exportCsv(rows: DisparoRow[]) {
  const head = ["data_hora", "nome", "telefone", "email", "canal", "mensagem", "recompra", "origem", "evento", "produto", "kit", "desconto_pct", "preco_base", "valor_oferta"];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      recDbToDate(r.date).toLocaleString("pt-BR"),
      r.name, r.number, r.email,
      r.parsed.channel === "SMS" ? "SMS" : "Email",
      r.parsed.label, r.recompra ?? "", r.status ?? "normal", r.event, r.product, r.kit ?? "",
      r.discountPct ?? "", r.basePrice ?? "", r.offerPrice ?? "",
    ].map(esc).join(";"),
  );
  const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `disparos-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

interface DisparosTableProps {
  rows: DisparoRow[];
  allFiltered: DisparoRow[];
  totalPages: number;
  page: number;
  setPage: (updater: number | ((p: number) => number)) => void;
  filters: DisparosLocalFilters;
  setFilters: (patch: Partial<DisparosLocalFilters>) => void;
  loading: boolean;
}

export function DisparosTable({
  rows,
  allFiltered,
  totalPages,
  page,
  setPage,
  filters,
  setFilters,
  loading,
}: DisparosTableProps) {
  const messageOptions = MESSAGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }));

  return (
    <div className="surface-panel p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-sm font-semibold text-white">
          Todos os disparos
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
          <Select label="Mensagem" value={filters.message} options={messageOptions} onChange={(v) => { setFilters({ message: v }); setPage(1); }} width="w-52" />
          <Select label="Kit" value={filters.kit} options={KIT_OPTIONS} onChange={(v) => { setFilters({ kit: v as DisparosLocalFilters["kit"] }); setPage(1); }} width="w-32" />
          <Select label="Produto" value={filters.product} options={PRODUCT_OPTIONS} onChange={(v) => { setFilters({ product: v as DisparosLocalFilters["product"] }); setPage(1); }} width="w-32" />
          <Select label="Origem" value={filters.origin} options={ORIGIN_OPTIONS} onChange={(v) => { setFilters({ origin: v as DisparosLocalFilters["origin"] }); setPage(1); }} width="w-40" />
          <button
            onClick={() => exportCsv(allFiltered)}
            disabled={allFiltered.length === 0}
            className="h-9 flex items-center gap-1.5 rounded-lg bg-[#0f0f0f] border border-[#1e1e1e] px-3 text-xs text-[#aaa] hover:bg-[#161616] hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title="Exportar os disparos filtrados em CSV"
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
                <th key={h} className="text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-[#555] px-4 py-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 10 }).map((_, i) => (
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
                  <Inbox size={48} className="mx-auto text-[#333] mb-3" />
                  <div className="text-sm text-[#444]">Nenhum disparo encontrado</div>
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-[#0f0f0f] hover:bg-white/[0.015] transition-colors">
                  <td className="px-4 py-3.5 text-[#888] text-xs whitespace-nowrap">{formatDateTime(row.date)}</td>
                  <td className="px-4 py-3.5">
                    <div className="text-[13px] text-white leading-tight">{row.name}</div>
                    <div className="text-[11px] text-[#666] font-mono leading-tight mt-0.5">
                      {row.parsed.channel === "SMS"
                        ? (row.number ? formatPhone(row.number) : row.email || "—")
                        : (row.email || (row.number ? formatPhone(row.number) : "—"))}
                    </div>
                  </td>
                  <td className="px-4 py-3.5"><ChannelBadge channel={row.parsed.channel} /></td>
                  <td className="px-4 py-3.5"><MessageBadge row={row} /></td>
                  <td className="px-4 py-3.5 text-[#aaa] text-sm">{row.product}</td>
                  <td className="px-4 py-3.5 text-[#ddd] text-sm">{row.kit ?? "—"}</td>
                  <td className="px-4 py-3.5"><DiscountCell row={row} /></td>
                  <td className="px-4 py-3.5"><OfferCell row={row} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Cards mobile */}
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
            <div className="text-sm text-[#444]">Nenhum disparo encontrado</div>
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-white truncate">{row.name}</span>
                <div className="flex items-center gap-1.5">
                  <ChannelBadge channel={row.parsed.channel} />
                  <MessageBadge row={row} />
                </div>
              </div>
              <div className="text-xs text-[#888] font-mono truncate">
                {row.parsed.channel === "SMS" ? (row.number ? formatPhone(row.number) : row.email) : (row.email || row.number)}
              </div>
              <div className="text-xs text-[#666]">
                {row.product} · Kit <span className="text-[#aaa]">{row.kit ?? "—"}</span>
                {row.discountPct ? <> · <span className="text-[#22c55e]">{row.discountPct}% OFF</span></> : null}
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-[#555]">{formatDateTime(row.date)}</span>
                <OfferCell row={row} />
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
