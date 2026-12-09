import type { ReactNode } from "react";
import { AlertTriangle, Check, CircleCheck, Info, Octagon, Gauge, X } from "lucide-react";
import type { CongestionLevel, DataSource, Phase } from "../types";
import type { Advice } from "../lib/glosa";

/* ------------------------------------------------------------------ labels */
export const PHASE_LABEL: Record<Phase, string> = { RED: "MERAH", YELLOW: "KUNING", GREEN: "HIJAU" };
export const CONGESTION_LABEL: Record<CongestionLevel, string> = { FREE: "Lancar", MODERATE: "Padat", HEAVY: "Macet" };
export const SOURCE_LABEL: Record<DataSource, string> = { MANUAL: "Manual", SIMULATOR: "Simulator" };

const phaseText: Record<Phase | "UNKNOWN", string> = { RED: "text-red", YELLOW: "text-yellow", GREEN: "text-green", UNKNOWN: "text-unknown" };
const phaseBg: Record<Phase | "UNKNOWN", string> = { RED: "bg-red", YELLOW: "bg-yellow", GREEN: "bg-green", UNKNOWN: "bg-unknown" };
const phaseStroke: Record<Phase | "UNKNOWN", string> = { RED: "stroke-red", YELLOW: "stroke-yellow", GREEN: "stroke-green", UNKNOWN: "stroke-unknown" };
const phaseChip: Record<Phase | "UNKNOWN", string> = {
  RED: "bg-red-container text-red-on", YELLOW: "bg-yellow-container text-yellow-on",
  GREEN: "bg-green-container text-green-on", UNKNOWN: "bg-surface-high text-ink-2",
};

/* ------------------------------------------------------------------ chips */
function Chip({ className, dot, children }: { className: string; dot?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 text-xs font-semibold ${className}`}>
      {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}{children}
    </span>
  );
}
export const PhaseChip = ({ phase }: { phase: Phase | "UNKNOWN" }) =>
  <Chip className={phaseChip[phase]} dot={phaseBg[phase]}>{phase === "UNKNOWN" ? "UNKNOWN" : PHASE_LABEL[phase]}</Chip>;
export const CongestionChip = ({ level }: { level: CongestionLevel }) => {
  const p = { FREE: "GREEN", MODERATE: "YELLOW", HEAVY: "RED" }[level] as Phase;
  return <Chip className={phaseChip[p]} dot={phaseBg[p]}>{CONGESTION_LABEL[level]}</Chip>;
};
export const SourceChip = ({ source }: { source: DataSource }) =>
  <Chip className="bg-surface-high text-ink" dot={source === "MANUAL" ? "bg-src-manual" : "bg-src-simulator"}>{SOURCE_LABEL[source]}</Chip>;

export function FilterChip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={selected}
      className={`inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold ${selected ? "bg-accent-container text-accent-on-container" : "border border-line-strong text-ink-2"}`}>
      {selected && <Check size={14} />}{children}
    </button>
  );
}

/* ----------------------------------------------------------- signal atoms */
export function TrafficLight({ phase, size = "m" }: { phase: Phase | "OFF"; size?: "s" | "m" | "l" }) {
  const dot = { s: "h-3 w-3", m: "h-5 w-5", l: "h-7 w-7" }[size];
  return (
    <span className={`inline-flex shrink-0 flex-col rounded-xl bg-surface-highest ${size === "s" ? "gap-1 p-1" : "gap-1.5 p-1.5"}`} aria-label={`Lampu ${phase}`}>
      {(["RED", "YELLOW", "GREEN"] as Phase[]).map((p) => (
        <span key={p} className={`${dot} rounded-full ${p === phase ? phaseBg[p] : "bg-surface"}`} />
      ))}
    </span>
  );
}

export function Countdown({ seconds, phase, size = "m" }: { seconds: number | null; phase: Phase | "UNKNOWN"; size?: "s" | "m" | "l" }) {
  const num = { s: "text-[28px] leading-8", m: "text-5xl", l: "text-[112px] leading-[100px] tracking-[-.04em]" }[size];
  return (
    <span className={`inline-flex ${size === "s" ? "items-baseline gap-1" : "flex-col items-center"}`}>
      <span className={`font-extrabold tabular ${num} ${phaseText[phase]}`}>{seconds ?? "--"}</span>
      <span className={`font-medium text-ink-2 ${size === "l" ? "text-base" : "text-xs"}`}>detik</span>
    </span>
  );
}

/** Ring showing how much of the current phase remains. `total` is the phase length if known. */
export function PhaseRing({ phase, seconds, total = 60, size = 176 }: { phase: Phase | "UNKNOWN"; seconds: number | null; total?: number; size?: number }) {
  const stroke = 12;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const frac = seconds == null ? 0 : Math.max(0, Math.min(1, seconds / Math.max(total, seconds, 1)));
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-surface-highest" />
        {frac > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} className={`${phaseStroke[phase]} transition-[stroke-dashoffset] duration-1000 ease-linear`} />}
      </svg>
      <span className="absolute flex flex-col items-center">
        <span className={`font-extrabold tabular ${size >= 150 ? "text-5xl" : "text-[28px]"} ${phaseText[phase]}`}>{seconds ?? "--"}</span>
        <span className="text-[11px] font-semibold text-ink-2">{phase === "UNKNOWN" ? "UNKNOWN" : PHASE_LABEL[phase]}</span>
      </span>
    </span>
  );
}

export function ConfidenceMeter({ score }: { score: number }) {
  const level = score >= 0.8 ? 3 : score >= 0.55 ? 2 : 1;
  const color = ["", "bg-red", "bg-yellow", "bg-green"][level];
  const text = ["", "Data terbatas", "Akurasi sedang", "Akurasi tinggi"][level];
  return (
    <span className="inline-flex items-center gap-2" title={`Confidence ${Math.round(score * 100)}%`}>
      <span className="flex items-end gap-[3px]">
        {[8, 12, 16].map((h, i) => <span key={h} className={`w-[5px] rounded-sm ${i < level ? color : "bg-surface-highest"}`} style={{ height: h }} />)}
      </span>
      <span className="text-xs font-medium text-ink-2">{text}</span>
    </span>
  );
}

/* ------------------------------------------------------- speed advice */
const ADVICE_STYLE = {
  Maintain: { color: "text-green", border: "border-green", badge: "bg-green-container", head: "Pertahankan", Icon: Gauge },
  SlowDown: { color: "text-yellow", border: "border-yellow", badge: "bg-yellow-container", head: "Pelankan ke", Icon: Gauge },
  Stop: { color: "text-red", border: "border-red", badge: "bg-red-container", head: "Bersiap berhenti", Icon: Octagon },
  NoData: { color: "text-unknown", border: "border-unknown", badge: "bg-surface-high", head: "Belum ada saran", Icon: Info },
} as const;

export function SpeedAdviceCard({ advice, compact = false }: { advice: Advice; compact?: boolean }) {
  const s = ADVICE_STYLE[advice.state];
  return (
    <section aria-live="polite" className={`flex items-center gap-4 rounded-[20px] border-2 bg-surface-high ${s.border} ${compact ? "px-5 py-3" : "p-5"}`}>
      <span className={`grid shrink-0 place-items-center rounded-full ${s.badge} ${s.color} ${compact ? "h-10 w-10" : "h-14 w-14"}`}><s.Icon size={compact ? 22 : 28} /></span>
      <div className="min-w-0 flex-1">
        <p className={`${compact ? "text-xs" : "text-sm"} font-semibold text-ink-2`}>{s.head}</p>
        {advice.speedKmh != null ? (
          <p className="flex items-baseline gap-1.5"><span className={`font-extrabold tabular ${compact ? "text-[28px]" : "text-5xl leading-[52px]"} ${s.color}`}>{advice.speedKmh}</span><span className="text-base font-semibold text-ink-2">km/h</span></p>
        ) : (
          <p className={`text-xl font-bold ${s.color}`}>{advice.state === "Stop" ? "Kurangi kecepatan" : "—"}</p>
        )}
        {!compact && <p className="text-xs text-ink-3">{advice.reason}</p>}
      </div>
    </section>
  );
}

/* --------------------------------------------------------- feedback UI */
const BANNER = {
  danger: { cls: "bg-red-container border-red", icon: <AlertTriangle size={22} className="text-red" /> },
  warning: { cls: "bg-yellow-container border-yellow", icon: <AlertTriangle size={22} className="text-yellow" /> },
  info: { cls: "bg-accent-container border-accent", icon: <Info size={22} className="text-accent" /> },
  success: { cls: "bg-green-container border-green", icon: <CircleCheck size={22} className="text-green" /> },
};
export function AlertBanner({ kind, title, children, onClose }: { kind: keyof typeof BANNER; title: string; children?: ReactNode; onClose?: () => void }) {
  return (
    <div role={kind === "danger" ? "alert" : "status"} className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${BANNER[kind].cls}`}>
      {BANNER[kind].icon}
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink">{title}</p>{children && <div className="mt-0.5 text-xs text-ink-2">{children}</div>}</div>
      {onClose && <button onClick={onClose} aria-label="Tutup" className="-m-2 grid h-10 w-10 place-items-center text-ink-2"><X size={18} /></button>}
    </div>
  );
}

export function Switch({ value, onChange, label }: { value: boolean; onChange: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={value} aria-label={label} onClick={onChange}
      className={`relative h-8 w-[52px] shrink-0 rounded-full transition ${value ? "bg-accent" : "border-2 border-line-strong bg-surface-highest"}`}>
      <span className={`absolute top-1/2 -translate-y-1/2 rounded-full transition-all ${value ? "left-[24px] h-6 w-6 bg-accent-on" : "left-[6px] h-4 w-4 bg-ink-2"}`} />
    </button>
  );
}

export function Sheet({ children, onClose, title }: { children: ReactNode; onClose: () => void; title?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim/70" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-[430px] overflow-y-auto rounded-t-[28px] bg-surface px-4 pb-6 pt-2.5 shadow-e2">
        <div className="mx-auto mb-3 h-1 w-8 rounded-full bg-line-strong" />
        {title && <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">{title}</h2><button onClick={onClose} className="icon-btn" aria-label="Tutup"><X size={22} /></button></div>}
        {children}
      </section>
    </div>
  );
}

export function StatePlaceholder({ icon, tone = "accent", title, text, action }: { icon: ReactNode; tone?: "accent" | "red" | "yellow"; title: string; text: string; action?: ReactNode }) {
  const t = { accent: "text-accent", red: "text-red", yellow: "text-yellow" }[tone];
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className={`grid h-[72px] w-[72px] place-items-center rounded-full bg-surface-high ${t}`}>{icon}</span>
      <p className="text-xl font-semibold">{title}</p>
      <p className="max-w-[280px] text-sm text-ink-2">{text}</p>
      {action}
    </div>
  );
}

export const Divider = () => <div className="h-px w-full bg-line" />;
