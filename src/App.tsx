import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ExternalLink, Lock, MapPin, Moon, Navigation, Pencil, Plus, RefreshCw,
  KeyRound, Route, Search, Settings2, Sun, TrafficCone, Trash2, Vibrate, Volume2, WifiOff, X,
} from "lucide-react";
import * as api from "./api/signals";
import { API_BASE_URL } from "./config";
import { buildGoogleMapsLink } from "./lib/maps";
import { haversineM, speedAdvice } from "./lib/glosa";
import { buzz, loadPrefs, savePrefs, speak } from "./lib/feedback";
import { MOCK_SIGNALS } from "./mockData";
import { LogoFull } from "./components/Logo";
import {
  AlertBanner, CongestionChip, ConfidenceMeter, Countdown, Divider, FilterChip, PHASE_LABEL, PhaseChip,
  PhaseRing, Sheet, SourceChip, SpeedAdviceCard, StatePlaceholder, Switch, TrafficLight,
} from "./components/ui";
import type { CongestionLevel, DataSource, Phase, SignalInput, TrafficSignal } from "./types";

type Tab = "trip" | "drive" | "signals" | "admin";
type Toast = { id: number; kind: "ok" | "error"; text: string };
const PHASES: Phase[] = ["RED", "YELLOW", "GREEN"];
const CONGESTION: CongestionLevel[] = ["FREE", "MODERATE", "HEAVY"];
/** Demo distances along the Tugu → Kraton route, used when the browser has no GPS fix nearby. */
const DEMO_DISTANCE_M = [350, 650, 1000, 1400, 1800];
/** API data older than this is treated as stale (the simulator writes on every phase change). */
const STALE_AFTER_MS = 5 * 60_000;

// New signals created by an operator are manual entries; the simulator writes its own records.
const emptySignal: SignalInput = {
  signal_id: "", location: "", latitude: -7.79, longitude: 110.367,
  current_phase: "RED", remaining_seconds: 20, confidence_score: 0.9,
  congestion_level: "MODERATE", detour: null, data_source: "MANUAL",
};

function secondsLeft(signal: TrafficSignal, now: number) {
  // API data: count down to the absolute phase end time, so the value stays correct between refreshes.
  if (signal.phase_ends_at) return Math.max(0, Math.ceil((new Date(signal.phase_ends_at).getTime() - now) / 1000));
  // Mock data: remaining_seconds was valid at updated_at.
  return Math.max(0, signal.remaining_seconds - Math.floor((now - new Date(signal.updated_at).getTime()) / 1000));
}

function age(date: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(date).getTime()) / 1000));
  return s < 60 ? `${s} dtk lalu` : s < 3600 ? `${Math.floor(s / 60)} mnt lalu` : `${Math.floor(s / 3600)} jam lalu`;
}

/**
 * Route order for the demo route Tugu → Kraton. The API returns a DynamoDB scan (unordered),
 * so signals are sorted by `demo_route.signal_order` from simulator/signals_seed.json;
 * any other signal follows, north → south (descending latitude).
 */
const ROUTE_ORDER = ["YK-TUGU-01", "YK-PSKM-02", "YK-NOLKM-03", "YK-GDMN-04", "YK-NGBN-05"];
const rank = (s: TrafficSignal) => { const i = ROUTE_ORDER.indexOf(s.signal_id); return i < 0 ? ROUTE_ORDER.length : i; };
const byRoute = (a: TrafficSignal, b: TrafficSignal) => rank(a) - rank(b) || b.latitude - a.latitude;

function openMaps(signals: TrafficSignal[], waypoint?: { lat: number; lng: number } | null) {
  if (signals.length < 2) return;
  window.open(buildGoogleMapsLink(
    { lat: signals[0].latitude, lng: signals[0].longitude },
    { lat: signals[signals.length - 1].latitude, lng: signals[signals.length - 1].longitude },
    waypoint,
  ), "_blank", "noopener,noreferrer");
}

/* ---------------------------------------------------------------- GPS */
function usePosition(enabled: boolean) {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!enabled || !("geolocation" in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setPos(null),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [enabled]);
  return pos;
}

/* ------------------------------------------------------------- header */
function Header({ title, dark, setDark, mock }: { title: string; dark: boolean; setDark: () => void; mock: boolean }) {
  return (
    <header className="sticky top-0 z-30 bg-canvas/95 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl">
      <div className="mb-2 flex items-center justify-between">
        <LogoFull size={30} />
        <div className="flex items-center gap-1">
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold tracking-[.08em] ${mock ? "bg-yellow-container text-yellow-on" : "bg-accent-container text-accent-on-container"}`}>
            {mock ? "DATA DEMO" : "LIVE · SIMULATOR"}
          </span>
          <button onClick={setDark} className="icon-btn" aria-label="Ganti tema">{dark ? <Sun size={20} /> : <Moon size={20} />}</button>
        </div>
      </div>
      <h1 className="text-[28px] font-bold leading-9">{title}</h1>
    </header>
  );
}

/* ------------------------------------------------------------- items */
function SignalListItem({ signal, now, onClick }: { signal: TrafficSignal; now: number; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="flex min-h-[72px] w-full items-center gap-3 py-3 text-left">
      <TrafficLight phase={signal.current_phase} size="s" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold">{signal.location}</p>
        <p className="truncate font-mono text-[11px] text-ink-3">{signal.signal_id} · update {age(signal.updated_at, now)}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5"><PhaseChip phase={signal.current_phase} /><CongestionChip level={signal.congestion_level} /></div>
      </div>
      <Countdown size="s" phase={signal.current_phase} seconds={secondsLeft(signal, now)} />
    </button>
  );
}

function TimelineItem({ signal, now, last, distance }: { signal: TrafficSignal; now: number; last: boolean; distance: number }) {
  const color = { RED: "bg-red", YELLOW: "bg-yellow", GREEN: "bg-green" }[signal.current_phase];
  return (
    <div className="flex gap-3">
      <div className="flex w-6 flex-col items-center">
        <span className={`mt-1 h-3.5 w-3.5 rounded-full ring-[3px] ring-surface ${color}`} />
        {!last && <span className="w-0.5 flex-1 bg-line-strong" />}
      </div>
      <div className="min-w-0 flex-1 pb-4">
        <p className="truncate text-sm font-semibold">{signal.location}</p>
        <p className="text-xs text-ink-3">{(distance / 1000).toFixed(1).replace(".", ",")} km · {PHASE_LABEL[signal.current_phase]} sekarang · <CongestionText level={signal.congestion_level} /></p>
      </div>
      <Countdown size="s" phase={signal.current_phase} seconds={secondsLeft(signal, now)} />
    </div>
  );
}
const CongestionText = ({ level }: { level: CongestionLevel }) => <>{({ FREE: "lancar", MODERATE: "padat", HEAVY: "macet" })[level]}</>;

/* ------------------------------------------------------------ screens */
function TripScreen({ signals, now, onDrive }: { signals: TrafficSignal[]; now: number; onDrive: () => void }) {
  const red = signals.filter((s) => s.current_phase === "RED").length;
  const heavy = signals.filter((s) => s.congestion_level === "HEAVY").length;
  const worst: CongestionLevel = heavy ? "HEAVY" : signals.some((s) => s.congestion_level === "MODERATE") ? "MODERATE" : "FREE";
  const seg = { RED: "bg-red", YELLOW: "bg-yellow", GREEN: "bg-green" };
  return (
    <div className="space-y-4 px-4 pb-6">
      <section className="card p-4">
        <p className="label-caps mb-3">Rute demo</p>
        <div className="relative space-y-2 pl-7">
          <span className="absolute left-[7px] top-6 h-[calc(100%-48px)] w-0.5 bg-line-strong" />
          <span className="absolute left-0 top-[18px] h-4 w-4 rounded-full border-4 border-accent bg-surface" />
          <span className="absolute bottom-[18px] left-0.5 h-3 w-3 rounded-sm bg-red" />
          <input className="field" defaultValue="Tugu Yogyakarta" aria-label="Asal" />
          <input className="field" defaultValue="Kraton Yogyakarta" aria-label="Tujuan" />
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <p className="flex items-baseline gap-2"><span className="text-[28px] font-bold">18 mnt</span><span className="text-base text-ink-2">· 4,2 km</span></p>
        <p className="text-sm text-ink-2">Via Jl. Malioboro · {signals.length} lampu di rute</p>
        <div className="flex gap-[3px]">{signals.map((s) => <span key={s.signal_id} className={`h-2 flex-1 rounded-full ${seg[s.current_phase]}`} />)}</div>
        <div className="flex flex-wrap items-center gap-2"><CongestionChip level={worst} /><span className="text-xs text-ink-3">{red} merah sekarang · {heavy} simpang macet</span></div>
      </section>

      <div className="flex items-center justify-between"><h2 className="text-base font-semibold">Lampu di rutemu</h2><span className="text-xs text-ink-3">urut sesuai rute</span></div>
      <section className="card px-4 pt-4">
        {signals.map((s, i) => <TimelineItem key={s.signal_id} signal={s} now={now} last={i === signals.length - 1} distance={DEMO_DISTANCE_M[i] ?? (i + 1) * 400} />)}
        {!signals.length && <StatePlaceholder icon={<TrafficCone size={32} />} title="Belum ada sinyal" text="Tambahkan sinyal di tab Operator atau jalankan simulator." />}
      </section>
      <button onClick={onDrive} disabled={!signals.length} className="btn-primary btn-lg w-full"><Navigation size={20} /> Mulai Drive</button>
      <button onClick={() => openMaps(signals)} disabled={signals.length < 2} className="btn-outlined btn-lg w-full"><ExternalLink size={18} /> Buka di Google Maps</button>
    </div>
  );
}

function DriveScreen({ signals, now, mock }: { signals: TrafficSignal[]; now: number; mock: boolean }) {
  const [prefs, setPrefs] = useState(loadPrefs);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const position = usePosition(signals.length > 0);
  const next = signals[0];
  const after = signals[1];

  // Real GPS distance when the user is near the route (< 5 km); otherwise the demo distance.
  const gpsDistance = next && position ? haversineM(position, { lat: next.latitude, lng: next.longitude }) : null;
  const usingGps = gpsDistance != null && gpsDistance < 5000;
  const distance = usingGps ? gpsDistance! : DEMO_DISTANCE_M[0];
  const left = next ? secondsLeft(next, now) : 0;
  const stale = !!next && !mock && now - new Date(next.updated_at).getTime() > STALE_AFTER_MS;
  const advice = next ? speedAdvice({ distanceM: distance, phase: next.current_phase, secondsLeft: left, location: next.location, stale }) : null;
  const alert = !!next && next.current_phase === "RED" && next.congestion_level === "HEAVY" && dismissed !== next.signal_id;

  // Speak / vibrate only when the advice or phase actually changes, not every second.
  const cue = next && advice ? `${next.signal_id}|${next.current_phase}|${advice.state}|${alert}` : "";
  const lastCue = useRef("");
  useEffect(() => {
    if (!cue || cue === lastCue.current || !advice || !next) return;
    lastCue.current = cue;
    if (prefs.voice) {
      const line = alert ? `Awas, ${next.location} merah dan macet. Ada rute alternatif.`
        : advice.state === "Maintain" ? `Pertahankan ${advice.speedKmh} kilometer per jam.`
        : advice.state === "SlowDown" ? `Pelankan ke ${advice.speedKmh} kilometer per jam.`
        : advice.state === "Stop" ? "Bersiap berhenti." : "";
      if (line) speak(line);
    }
    if (prefs.vibrate) buzz(alert ? "alert" : advice.state === "Stop" ? "stop" : "go");
  }, [cue, advice, alert, next, prefs]);

  const toggle = (k: "voice" | "vibrate") => setPrefs((p) => { const n = { ...p, [k]: !p[k] }; savePrefs(n); return n; });

  if (!next || !advice) return <StatePlaceholder icon={<Route size={32} />} title="Belum ada rute" text="Pilih rute di tab Rute untuk mulai Drive." />;
  return (
    <div className="space-y-3 px-4 pb-6">
      <p className="flex items-center gap-2 text-sm text-ink-2"><Navigation size={16} className="text-accent" /> Menuju Kraton · {usingGps ? "jarak dari GPS" : "jarak demo"}</p>
      {alert && (
        <>
          <AlertBanner kind="danger" title="MERAH + MACET di depan" onClose={() => setDismissed(next.signal_id)}>{next.location} macet. {next.detour ? "Ada rute alternatif." : "Pertimbangkan jalan lain."}</AlertBanner>
          {next.detour && (
            <section className="card-high space-y-3 border-[1.5px] border-accent p-5">
              <p className="flex items-center gap-2 font-semibold"><Route size={20} className="text-accent" /> Rute alternatif</p>
              <p className="text-sm text-ink-2">{next.detour.label}</p>
              <div className="flex justify-end gap-2"><button className="btn-text" onClick={() => setDismissed(next.signal_id)}>Abaikan</button><button className="btn-primary" onClick={() => openMaps(signals, next.detour)}>Ambil rute</button></div>
            </section>
          )}
        </>
      )}
      <SpeedAdviceCard advice={advice} />
      <section className="card flex items-center gap-4 p-4">
        <PhaseRing phase={next.current_phase} seconds={left} total={Math.max(left, next.remaining_seconds, 30)} size={alert ? 124 : 156} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="label-caps">Lampu berikutnya</p>
          <p className="text-xl font-semibold leading-6">{next.location}</p>
          <p className="text-2xl font-semibold text-ink-2">{Math.round(distance)} m</p>
          <ConfidenceMeter score={next.confidence_score} />
        </div>
      </section>
      {after && (
        <section className="card p-4">
          <p className="label-caps mb-2">Setelahnya</p>
          <div className="flex items-center gap-3"><TrafficLight phase={after.current_phase} size="s" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{after.location}</p><p className="text-xs text-ink-3">{PHASE_LABEL[after.current_phase]} sekarang</p></div><Countdown size="s" phase={after.current_phase} seconds={secondsLeft(after, now)} /></div>
        </section>
      )}
      <section className="card divide-y divide-line">
        <div className="flex min-h-16 items-center gap-4 px-4"><Volume2 size={22} className="text-ink-2" /><div className="flex-1"><p className="text-base">Peringatan suara</p><p className="text-xs text-ink-3">Bacakan saran kecepatan</p></div><Switch value={prefs.voice} onChange={() => toggle("voice")} label="Peringatan suara" /></div>
        <div className="flex min-h-16 items-center gap-4 px-4"><Vibrate size={22} className="text-ink-2" /><div className="flex-1"><p className="text-base">Getar</p><p className="text-xs text-ink-3">Pola beda untuk hijau / berhenti</p></div><Switch value={prefs.vibrate} onChange={() => toggle("vibrate")} label="Getar" /></div>
      </section>
    </div>
  );
}

type SignalFilter = "ALL" | Phase | "HEAVY";
function SignalsScreen({ signals, now, onSelect }: { signals: TrafficSignal[]; now: number; onSelect: (s: TrafficSignal) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SignalFilter>("ALL");
  const filtered = signals.filter((s) =>
    `${s.signal_id} ${s.location}`.toLowerCase().includes(query.toLowerCase()) &&
    (filter === "ALL" || (filter === "HEAVY" ? s.congestion_level === "HEAVY" : s.current_phase === filter)));
  const filters: [SignalFilter, string][] = [["ALL", "Semua"], ["RED", "Merah"], ["YELLOW", "Kuning"], ["GREEN", "Hijau"], ["HEAVY", "Macet"]];
  return (
    <div className="px-4 pb-6">
      <div className="mb-3 flex h-14 items-center gap-3 rounded-full bg-surface-high px-4">
        <Search size={22} className="text-ink-2" />
        <input className="h-full flex-1 bg-transparent text-base outline-none placeholder:text-ink-3" placeholder="Cari simpang atau ID sinyal…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cari sinyal" />
        {query && <button onClick={() => setQuery("")} aria-label="Hapus pencarian" className="text-ink-2"><X size={20} /></button>}
      </div>
      <div className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1">{filters.map(([k, l]) => <FilterChip key={k} selected={filter === k} onClick={() => setFilter(k)}>{l}</FilterChip>)}</div>
      <p className="mb-1 text-xs text-ink-3">{filtered.length} sinyal · auto-refresh</p>
      <div className="divide-y divide-line">{filtered.map((s) => <SignalListItem key={s.signal_id} signal={s} now={now} onClick={() => onSelect(s)} />)}</div>
      {!filtered.length && <StatePlaceholder icon={<TrafficCone size={32} />} title="Sinyal tidak ditemukan" text="Coba kata kunci atau filter lain." />}
    </div>
  );
}

function AdminScreen({ signals, mock, setMock, onAdd, onEdit, onDelete }: {
  signals: TrafficSignal[]; mock: boolean; setMock: () => void; onAdd: () => void;
  onEdit: (s: TrafficSignal) => void; onDelete: (s: TrafficSignal) => void;
}) {
  return (
    <div className="pb-28">
      <div className="mb-3 flex items-center gap-2 bg-yellow-container px-4 py-2 text-[11px] font-semibold text-yellow-on"><Lock size={14} /> OPERATOR MODE · perubahan langsung ke DynamoDB{mock ? " (nonaktif saat data demo)" : ""}</div>
      {!mock && <OperatorKeyCard />}
      <section className="mx-4 mb-4 flex min-h-16 items-center gap-4 rounded-2xl bg-surface px-4">
        <Settings2 size={22} className="text-ink-2" />
        <div className="flex-1"><p className="text-base">Pakai data demo</p><p className="text-xs text-ink-3">{API_BASE_URL ? "Matikan untuk memakai API AWS" : "VITE_API_BASE_URL belum diatur"}</p></div>
        <Switch value={mock} onChange={setMock} label="Pakai data demo" />
      </section>
      <div className="mb-1 flex items-center justify-between px-4"><p className="label-caps">Registry sinyal</p><span className="text-xs text-ink-3">{signals.length} total</span></div>
      <div className="divide-y divide-line">
        {signals.map((s) => (
          <div key={s.signal_id} className="flex items-center gap-3 py-2 pl-4 pr-1">
            <TrafficLight phase={s.current_phase} size="s" />
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{s.location}</p><div className="mt-1 flex items-center gap-2"><span className="font-mono text-[11px] text-ink-3">{s.signal_id}</span><SourceChip source={s.data_source} /></div></div>
            <button onClick={() => onEdit(s)} className="icon-btn" aria-label={`Edit ${s.signal_id}`}><Pencil size={20} /></button>
            <button onClick={() => onDelete(s)} className="icon-btn text-red" aria-label={`Hapus ${s.signal_id}`}><Trash2 size={20} /></button>
          </div>
        ))}
      </div>
      {!signals.length && <StatePlaceholder icon={<TrafficCone size={32} />} title="Belum ada sinyal" text="Tambahkan sinyal untuk mulai memantau." />}
      <button onClick={onAdd} className="fixed bottom-[96px] right-[max(16px,calc((100vw-430px)/2+16px))] z-30 flex h-14 items-center gap-3 rounded-2xl bg-accent px-5 font-semibold text-accent-on shadow-e3"><Plus size={22} /> Tambah sinyal</button>
    </div>
  );
}

function OperatorKeyCard() {
  const [saved, setSaved] = useState(api.getOperatorKey());
  const [draft, setDraft] = useState("");
  return (
    <section className="mx-4 mb-3 rounded-2xl bg-surface p-4">
      <div className="flex items-center gap-3">
        <KeyRound size={22} className={saved ? "text-green" : "text-yellow"} />
        <div className="flex-1"><p className="text-base">Operator key</p><p className="text-xs text-ink-3">{saved ? "Tersimpan untuk sesi ini saja" : "Wajib untuk tambah / edit / hapus"}</p></div>
        {saved && <button className="btn-text" onClick={() => { api.setOperatorKey(""); setSaved(""); }}>Keluar</button>}
      </div>
      {!saved && (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); api.setOperatorKey(draft.trim()); setSaved(draft.trim()); setDraft(""); }}>
          <input className="field !h-12 flex-1 font-mono" type="password" autoComplete="off" placeholder="Tempel key dari deploy.sh" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Operator key" />
          <button className="btn-primary" disabled={draft.trim().length < 16}>Simpan</button>
        </form>
      )}
    </section>
  );
}

function DetailSheet({ signal, signals, now, onClose }: { signal: TrafficSignal; signals: TrafficSignal[]; now: number; onClose: () => void }) {
  const left = secondsLeft(signal, now);
  return (
    <Sheet onClose={onClose}>
      <div className="mb-4 flex items-start gap-2">
        <div className="min-w-0 flex-1"><h2 className="text-2xl font-semibold">{signal.location}</h2><p className="text-xs text-ink-3">{signal.latitude.toFixed(4)}, {signal.longitude.toFixed(4)}</p></div>
        <button onClick={onClose} className="icon-btn" aria-label="Tutup"><X size={22} /></button>
      </div>
      <div className="mb-5 flex items-center gap-5">
        <TrafficLight phase={signal.current_phase} size="l" />
        <Countdown size="l" phase={signal.current_phase} seconds={left} />
        <div className="flex flex-col items-start gap-2"><PhaseChip phase={signal.current_phase} /><CongestionChip level={signal.congestion_level} /><ConfidenceMeter score={signal.confidence_score} /></div>
      </div>
      <div className="mb-4 divide-y divide-line rounded-2xl bg-surface-high">
        {[["Sumber data", <SourceChip key="s" source={signal.data_source} />], ["Update terakhir", age(signal.updated_at, now)], ["ID sinyal", <span key="i" className="font-mono text-xs">{signal.signal_id}</span>]].map(([k, v]) => (
          <div key={String(k)} className="flex min-h-12 items-center justify-between px-4 text-sm"><span className="text-ink-2">{k}</span><span>{v}</span></div>
        ))}
      </div>
      {signal.detour && <div className="mb-4"><AlertBanner kind="info" title="Rute alternatif tersedia">{signal.detour.label}</AlertBanner></div>}
      <button onClick={() => openMaps([signal, ...signals.filter((s) => s.signal_id !== signal.signal_id).slice(-1)])} className="btn-primary btn-lg w-full"><MapPin size={18} /> Rute ke sini (Google Maps)</button>
    </Sheet>
  );
}

function SignalForm({ editing, onClose, onSave }: { editing: TrafficSignal | null; onClose: () => void; onSave: (v: SignalInput) => Promise<void> }) {
  const [form, setForm] = useState<SignalInput>(editing ? { ...editing } : emptySignal);
  const [detour, setDetour] = useState(!!editing?.detour);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof SignalInput>(key: K, value: SignalInput[K]) => setForm((old) => ({ ...old, [key]: value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!form.signal_id.trim()) err.signal_id = "ID wajib diisi";
    if (!form.location.trim()) err.location = "Lokasi wajib diisi";
    if (form.latitude < -90 || form.latitude > 90) err.latitude = "Harus −90 sampai 90";
    if (form.longitude < -180 || form.longitude > 180) err.longitude = "Harus −180 sampai 180";
    if (form.remaining_seconds < 0) err.remaining_seconds = "Minimal 0";
    if (form.confidence_score < 0 || form.confidence_score > 1) err.confidence_score = "Harus 0 sampai 1";
    if (detour && !form.detour?.label?.trim()) err.detour = "Keterangan rute alternatif wajib diisi";
    if (detour && form.detour && (form.detour.lat < -90 || form.detour.lat > 90 || form.detour.lng < -180 || form.detour.lng > 180)) err.detour = "Koordinat rute alternatif di luar jangkauan";
    setErrors(err);
    if (Object.keys(err).length) return;
    setSaving(true);
    try { await onSave({ ...form, detour: detour ? form.detour ?? { label: "", lat: form.latitude, lng: form.longitude } : null }); }
    finally { setSaving(false); }
  };
  const updateDetour = (key: "label" | "lat" | "lng", value: string | number) => set("detour", { label: form.detour?.label ?? "", lat: form.detour?.lat ?? form.latitude, lng: form.detour?.lng ?? form.longitude, [key]: value });
  return (
    <Sheet onClose={onClose} title={editing ? "Edit sinyal" : "Tambah sinyal"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="ID sinyal" error={errors.signal_id} help={editing ? "ID tidak bisa diubah" : "Contoh: YK-TUGU-01"}><input className="field font-mono disabled:opacity-60" disabled={!!editing} value={form.signal_id} onChange={(e) => set("signal_id", e.target.value.toUpperCase())} /></Field>
        <Field label="Nama simpang" error={errors.location}><input className="field" value={form.location} onChange={(e) => set("location", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Latitude" error={errors.latitude}><input className="field" type="number" step=".0001" value={form.latitude} onChange={(e) => set("latitude", Number(e.target.value))} /></Field>
          <Field label="Longitude" error={errors.longitude}><input className="field" type="number" step=".0001" value={form.longitude} onChange={(e) => set("longitude", Number(e.target.value))} /></Field>
        </div>
        <Segments label="Fase sekarang" values={PHASES} value={form.current_phase} onChange={(v) => set("current_phase", v)} render={(v) => PHASE_LABEL[v]} />
        <Field label="Sisa waktu fase (detik)" error={errors.remaining_seconds}><input className="field" type="number" min="0" value={form.remaining_seconds} onChange={(e) => set("remaining_seconds", Number(e.target.value))} /></Field>
        <Field label={`Confidence · ${Math.round(form.confidence_score * 100)}%`} error={errors.confidence_score}><input className="h-12 w-full accent-[rgb(var(--accent))]" type="range" min="0" max="1" step=".01" value={form.confidence_score} onChange={(e) => set("confidence_score", Number(e.target.value))} /></Field>
        <Segments label="Kepadatan" values={CONGESTION} value={form.congestion_level} onChange={(v) => set("congestion_level", v)} render={(v) => ({ FREE: "Lancar", MODERATE: "Padat", HEAVY: "Macet" })[v]} />
        <Segments label="Sumber data" values={["MANUAL", "SIMULATOR"] as DataSource[]} value={form.data_source} onChange={(v) => set("data_source", v)} render={(v) => (v === "MANUAL" ? "Manual" : "Simulator")} />
        <div className="rounded-2xl bg-surface-high p-4">
          <div className="flex min-h-12 items-center gap-3"><div className="flex-1"><p className="text-sm font-semibold">Rute alternatif (opsional)</p><p className="text-xs text-ink-3">Disarankan saat MERAH + MACET</p></div><Switch value={detour} onChange={() => setDetour(!detour)} label="Rute alternatif" /></div>
          {detour && <div className="mt-3 space-y-3">
            <input className="field" placeholder="Contoh: Belok kiri lewat Jl. Pringgokusuman" value={form.detour?.label ?? ""} onChange={(e) => updateDetour("label", e.target.value)} />
            {errors.detour && <p className="text-xs text-red">{errors.detour}</p>}
            <div className="grid grid-cols-2 gap-3"><input className="field" type="number" step=".0001" aria-label="Latitude rute alternatif" value={form.detour?.lat ?? form.latitude} onChange={(e) => updateDetour("lat", Number(e.target.value))} /><input className="field" type="number" step=".0001" aria-label="Longitude rute alternatif" value={form.detour?.lng ?? form.longitude} onChange={(e) => updateDetour("lng", Number(e.target.value))} /></div>
          </div>}
        </div>
        <div className="flex gap-2"><button type="button" onClick={onClose} className="btn-outlined btn-lg flex-1">Batal</button><button disabled={saving} className="btn-primary btn-lg flex-1">{saving ? "Menyimpan…" : editing ? "Simpan" : "Tambah"}</button></div>
      </form>
    </Sheet>
  );
}

function Field({ label, error, help, children }: { label: string; error?: string; help?: string; children: React.ReactNode }) {
  return <label className="block"><span className={`mb-1.5 block text-xs font-semibold ${error ? "text-red" : "text-ink-2"}`}>{label}</span>{children}{(error || help) && <span className={`mt-1 block text-xs ${error ? "text-red" : "text-ink-3"}`}>{error ?? help}</span>}</label>;
}

function Segments<T extends string>({ label, values, value, onChange, render }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void; render: (v: T) => string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-semibold text-ink-2">{label}</legend>
      <div className="flex overflow-hidden rounded-full border border-line-strong">
        {values.map((v) => <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v} className={`min-h-11 flex-1 border-l border-line-strong px-2 text-sm font-semibold first:border-l-0 ${value === v ? "bg-accent-container text-accent-on-container" : "text-ink-2"}`}>{render(v)}</button>)}
      </div>
    </fieldset>
  );
}

/* --------------------------------------------------------------- app */
function App() {
  const [tab, setTab] = useState<Tab>("trip");
  const [signals, setSignals] = useState<TrafficSignal[]>([]);
  // Use the live API whenever it is configured; demo data is the fallback.
  const [mock, setMock] = useState(!API_BASE_URL);
  const [dark, setDark] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [detail, setDetail] = useState<TrafficSignal | null>(null);
  const [editing, setEditing] = useState<TrafficSignal | "new" | null>(null);
  const [deleting, setDeleting] = useState<TrafficSignal | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = (kind: Toast["kind"], text: string) => { const id = Date.now(); setToasts((v) => [...v, { id, kind, text }]); window.setTimeout(() => setToasts((v) => v.filter((t) => t.id !== id)), 3500); };
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError("");
    try {
      if (mock) { await new Promise((r) => setTimeout(r, 400)); setSignals(MOCK_SIGNALS); }
      else setSignals(await api.listSignals());
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Tidak bisa terhubung"); }
    finally { if (!silent) setLoading(false); }
  }, [mock]);
  useEffect(() => { void load(); }, [load]);
  // API mode: refresh every 15 s in the background (the simulator writes on every phase change).
  useEffect(() => {
    if (mock) return;
    const timer = window.setInterval(() => { void load(true); }, 15000);
    return () => clearInterval(timer);
  }, [mock, load]);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  // When a phase runs out, fetch right away instead of showing "0" until the next 15 s poll.
  const lastFetch = useRef(0);
  useEffect(() => {
    if (mock || loading || !signals.some((s) => secondsLeft(s, now) === 0)) return;
    if (now - lastFetch.current < 3000) return;
    lastFetch.current = now;
    void load(true);
  }, [now, mock, loading, signals, load]);
  const route = useMemo(() => [...signals].sort(byRoute), [signals]);
  const title = { trip: "Rencanakan rute", drive: "Drive", signals: "Sinyal", admin: "Operator" }[tab];
  const save = async (body: SignalInput) => {
    try {
      if (editing && editing !== "new") {
        const updated = mock ? { ...body, updated_at: new Date().toISOString() } : await api.updateSignal(editing.signal_id, body);
        setSignals((v) => v.map((s) => s.signal_id === updated.signal_id ? updated : s)); toast("ok", "Sinyal diperbarui");
      } else {
        const created = mock ? { ...body, updated_at: new Date().toISOString() } : await api.createSignal(body);
        setSignals((v) => [...v, created]); toast("ok", "Sinyal ditambahkan");
      }
      setEditing(null);
    } catch (e) { toast("error", e instanceof Error ? e.message : "Gagal menyimpan sinyal"); }
  };
  const remove = async () => {
    if (!deleting) return;
    try { if (!mock) await api.deleteSignal(deleting.signal_id); setSignals((v) => v.filter((s) => s.signal_id !== deleting.signal_id)); setDeleting(null); toast("ok", "Sinyal dihapus"); }
    catch (e) { toast("error", e instanceof Error ? e.message : "Gagal menghapus sinyal"); }
  };
  const nav = [
    { id: "trip" as const, label: "Rute", icon: Route }, { id: "drive" as const, label: "Drive", icon: Navigation },
    { id: "signals" as const, label: "Sinyal", icon: TrafficCone }, { id: "admin" as const, label: "Operator", icon: Settings2 },
  ];
  return (
    <div className="min-h-screen">
      <div className="relative mx-auto min-h-screen w-full max-w-[430px] overflow-x-hidden bg-canvas pb-[calc(88px+env(safe-area-inset-bottom))] text-ink shadow-2xl">
        <Header title={title} dark={dark} setDark={() => setDark(!dark)} mock={mock} />
        {loading ? (
          <div className="space-y-3 px-4">{[1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3 py-3"><div className="h-12 w-5 animate-pulse rounded-lg bg-surface-high" /><div className="flex-1 space-y-2"><div className="h-3 w-40 animate-pulse rounded bg-surface-high" /><div className="h-3 w-28 animate-pulse rounded bg-surface-high" /></div><div className="h-7 w-10 animate-pulse rounded bg-surface-high" /></div>)}</div>
        ) : error && !signals.length ? (
          <StatePlaceholder icon={<WifiOff size={32} />} tone="yellow" title="Tidak bisa terhubung" text={error}
            action={<div className="flex flex-col gap-2"><button onClick={() => void load()} className="btn-tonal"><RefreshCw size={18} /> Coba lagi</button>{!mock && <button onClick={() => setMock(true)} className="btn-text">Pakai data demo</button>}</div>} />
        ) : <>
          {error && <div className="mx-4 mb-3"><AlertBanner kind="warning" title="Koneksi terputus">Menampilkan data terakhir. Countdown mungkin tidak akurat. ({error})</AlertBanner></div>}
          {tab === "trip" && <TripScreen signals={route} now={now} onDrive={() => setTab("drive")} />}
          {tab === "drive" && <DriveScreen signals={route} now={now} mock={mock} />}
          {tab === "signals" && <SignalsScreen signals={route} now={now} onSelect={setDetail} />}
          {tab === "admin" && <AdminScreen signals={route} mock={mock} setMock={() => setMock(!mock)} onAdd={() => setEditing("new")} onEdit={setEditing} onDelete={setDeleting} />}
        </>}
        <nav className="fixed bottom-0 z-40 flex w-full max-w-[430px] justify-between bg-surface px-1 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
          {nav.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} className="flex flex-1 flex-col items-center gap-1">
              <span className={`grid h-8 w-16 place-items-center rounded-full transition ${tab === id ? "bg-accent-container text-accent" : "text-ink-2"}`}><Icon size={22} /></span>
              <span className={`text-xs font-medium ${tab === id ? "text-ink" : "text-ink-2"}`}>{label}</span>
            </button>
          ))}
        </nav>
      </div>
      {detail && <DetailSheet signal={signals.find((s) => s.signal_id === detail.signal_id) ?? detail} signals={route} now={now} onClose={() => setDetail(null)} />}
      {editing && <SignalForm editing={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSave={save} />}
      {deleting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-scrim/70 px-6" onMouseDown={(e) => e.target === e.currentTarget && setDeleting(null)}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="del-title" className="w-full max-w-[312px] space-y-4 rounded-[28px] bg-surface-highest p-6">
            <Trash2 size={24} className="text-red" />
            <h2 id="del-title" className="text-2xl font-semibold">Hapus sinyal ini?</h2>
            <p className="text-sm text-ink-2">“{deleting.location}” (<span className="font-mono">{deleting.signal_id}</span>) akan dihapus{mock ? " dari data demo" : " dari DynamoDB"}. Tindakan ini tidak bisa dibatalkan.</p>
            <div className="flex justify-end gap-2"><button onClick={() => setDeleting(null)} className="btn-text">Batal</button><button onClick={() => void remove()} className="btn-danger">Hapus</button></div>
          </section>
        </div>
      )}
      <div className="fixed bottom-[104px] left-1/2 z-[70] w-[min(400px,calc(100vw-32px))] -translate-x-1/2 space-y-2">
        {toasts.map((t) => <div key={t.id} role="status" className={`flex min-h-12 items-center gap-3 rounded-lg px-4 py-3 text-sm shadow-e3 ${t.kind === "ok" ? "bg-inverse text-ink-inverse" : "bg-red text-ink-inverse"}`}>{t.kind === "error" && <AlertTriangle size={18} />}{t.text}</div>)}
      </div>
    </div>
  );
}

export default App;
