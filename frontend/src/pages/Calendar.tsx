import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, formatDate } from "../api";
import { CalDay, DayDetail, EntryDialog, Legend, daysAway, type CalDayData, type CalInfo, type LegendItem } from "../components/Calendars";
import { HelpTip, Icon, Skeleton } from "../components/ui";

/** The Calendar page: Month, Year and Upcoming views of holidays, weekends and the person's calendars. */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad2 = (n: number) => String(n).padStart(2, "0");
const OFF_KEY = "pd.calendar.off";

function loadOff(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(OFF_KEY) || "[]")); } catch { return new Set(); }
}

function MonthGrid({ days, today, legend, off, weekend, picked, onPick, size, hijri, label }: {
  days: CalDayData[]; today: string; legend: Map<string, string>; off: Set<string>; weekend: number[]; picked?: string;
  onPick?: (d: string) => void; size: "big" | "mini"; hijri?: boolean; label: string;
}) {
  if (!days.length) return null;
  const first = new Date(days[0].date + "T00:00:00");
  const lead = first.getDay(); // Sunday-first grid
  return (
    <div className="ov-cal-grid" role="group" aria-label={`${label} calendar`}>
      {WEEKDAYS.map((w, i) => <div key={w} className={`ov-cal-wd${weekend.includes((i + 6) % 7) ? " wk" : ""}`} aria-hidden="true">{size === "mini" ? w.slice(0, 1) : w}</div>)}
      {Array.from({ length: lead }).map((_, i) => <div key={`e${i}`} />)}
      {days.map((d) => <CalDay key={d.date} d={d} today={today} picked={picked === d.date} onPick={onPick} legend={legend} off={off} size={size} hijri={hijri} />)}
    </div>
  );
}

export default function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const view = (["month", "year", "upcoming"].includes(params.get("view") || "") ? params.get("view") : "month") as "month" | "year" | "upcoming";
  const [todayIso, setTodayIso] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState(0);
  const [monthData, setMonthData] = useState<any>(null);
  const [yearData, setYearData] = useState<any>(null);
  const [upcoming, setUpcoming] = useState<any[] | null>(null);
  const [holidays, setHolidays] = useState<any[] | null>(null);
  const [cals, setCals] = useState<CalInfo[]>([]);
  const [picked, setPicked] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [off, setOff] = useState<Set<string>>(loadOff);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);

  useEffect(() => {
    api<any>("calendar/upcoming?count=30&days=120").then((r) => {
      setUpcoming(r.items);
      if (!todayIso) {
        setTodayIso(r.today);
        setMonth(r.today.slice(0, 7));
        setYear(Number(r.today.slice(0, 4)));
        setPicked(r.today);
      }
    }).catch((e) => setErr(e.message));
    api<{ calendars: CalInfo[] }>("calendar/calendars").then((r) => setCals(r.calendars)).catch(() => setCals([]));
  }, [tick]);
  useEffect(() => {
    if (view === "month" && month) api<any>(`overview/calendar?month=${month}`).then(setMonthData).catch((e) => setErr(e.message));
  }, [view, month, tick]);
  useEffect(() => {
    if (view === "year" && year) api<any>(`calendar/days?year=${year}`).then(setYearData).catch((e) => setErr(e.message));
  }, [view, year, tick]);
  useEffect(() => {
    if (view === "upcoming" && holidays === null) api<any>("overview/holidays?count=12").then((r) => setHolidays(r.holidays)).catch(() => setHolidays([]));
  }, [view]);

  const toggle = (k: string) => {
    const n = new Set(off);
    if (n.has(k)) n.delete(k); else n.add(k);
    setOff(n);
    try { localStorage.setItem(OFF_KEY, JSON.stringify([...n])); } catch { /* private mode */ }
  };
  const src = view === "year" ? yearData : monthData;
  const legendItems: LegendItem[] = src?.legend || [];
  const legend = useMemo(() => new Map(legendItems.map((l) => [l.key, l.color])), [src]);
  const weekend: number[] = src?.weekend || [];
  const shiftMonth = (n: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); setMonth(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`); };
  const setView = (v: string) => { const p = new URLSearchParams(params); p.set("view", v); setParams(p, { replace: true }); };
  const months = useMemo(() => {
    if (!yearData) return [];
    const by: CalDayData[][] = Array.from({ length: 12 }, () => []);
    for (const d of yearData.days as CalDayData[]) by[Number(d.date.slice(5, 7)) - 1].push(d);
    return by;
  }, [yearData]);
  const day = view === "month" ? monthData?.days.find((d: CalDayData) => d.date === picked)
    : view === "year" ? yearData?.days.find((d: CalDayData) => d.date === picked) : undefined;

  if (err) return <div className="alert error">{err}</div>;
  if (!todayIso) return <Skeleton lines={8} />;
  const navLabel = view === "month" ? monthData?.label || month : view === "year" ? String(year) : "Next 120 days";
  return (
    <div className="stack" style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div className="page-head">
        <div><h1>Calendar <HelpTip link="/help/calendar" /></h1><p className="muted">Public holidays, weekends, birthdays and your reminders in one place.</p></div>
        <div className="row">
          <Link className="btn ghost small" to="/settings/account?tab=calendar"><Icon name="settings" size={16} /> My calendars</Link>
          <button className="btn primary" onClick={() => setAdding(picked || todayIso)}><Icon name="plus" /> Add reminder</button>
        </div>
      </div>
      <div className="cal-toolbar">
        <div className="tabs" role="tablist" aria-label="Calendar view">
          {([["month", "Month"], ["year", "Year"], ["upcoming", "Upcoming"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}>{l}</button>)}
        </div>
        {view !== "upcoming" && (
          <div className="row" style={{ flexWrap: "nowrap", gap: ".2rem" }}>
            <button className="btn small ghost icon-only" aria-label={view === "month" ? "Previous month" : "Previous year"} onClick={() => (view === "month" ? shiftMonth(-1) : setYear(year - 1))}><Icon name="left" size={16} /></button>
            <strong style={{ minWidth: "9rem", textAlign: "center" }} aria-live="polite">{navLabel}</strong>
            <button className="btn small ghost icon-only" aria-label={view === "month" ? "Next month" : "Next year"} onClick={() => (view === "month" ? shiftMonth(1) : setYear(year + 1))}><Icon name="right" size={16} /></button>
            <button className="btn small ghost" onClick={() => { setMonth(todayIso.slice(0, 7)); setYear(Number(todayIso.slice(0, 4))); setPicked(todayIso); }}>Today</button>
          </div>
        )}
      </div>
      <div className="cal-page">
        <div className="card stack">
          {view === "month" && (!monthData ? <Skeleton lines={6} /> : <>
            {monthData.hijri_label && <div className="small muted">{monthData.hijri_label}</div>}
            <div className="ov-cal cal-big"><MonthGrid days={monthData.days} today={monthData.today} legend={legend} off={off} weekend={weekend} picked={picked} onPick={setPicked} size="big" hijri label={monthData.label} /></div>
            <DayDetail d={day} />
            {picked && <div><button className="btn small" onClick={() => setAdding(picked)}><Icon name="plus" size={14} /> Add on {formatDate(picked)}</button></div>}
          </>)}
          {view === "year" && (!yearData ? <Skeleton lines={10} /> : <>
            <div className="cal-year">
              {months.map((ds, i) => {
                const label = new Date(year, i, 1).toLocaleDateString(undefined, { month: "long" });
                return <div key={i} className="cal-mini ov-cal"><h3>{label}</h3><MonthGrid days={ds} today={yearData.today} legend={legend} off={off} weekend={weekend} picked={picked} onPick={setPicked} size="mini" label={`${label} ${year}`} /></div>;
              })}
            </div>
            <DayDetail d={day} />
          </>)}
          {view === "upcoming" && <>
            <h2 className="ov-title"><Icon name="gift" size={18} /> Birthdays and reminders</h2>
            {!upcoming ? <Skeleton lines={4} /> : upcoming.length === 0 ? <p className="muted">Nothing in the next 120 days.</p> : (
              <ul className="ov-hols plain-list">
                {upcoming.map((o, i) => (
                  <li key={i}>
                    <span className="cal-ico" data-cal={o.color} aria-hidden="true"><Icon name={o.kind === "birthdays" ? "gift" : "bell"} size={16} /></span>
                    <div className="grow"><div className="ov-hol-name">{o.title}</div><div className="small muted">{formatDate(o.date)}{o.end ? ` – ${formatDate(o.end)}` : ""} · {o.calendar_name}</div></div>
                    <span className={`badge ${o.days_away === 0 ? "soon" : "neutral"}`}>{o.ongoing ? "Now" : daysAway(o.days_away)}</span>
                  </li>
                ))}
              </ul>
            )}
            <h2 className="ov-title"><Icon name="calendar" size={18} /> Public holidays</h2>
            {!holidays ? <Skeleton lines={3} /> : holidays.length === 0 ? <p className="muted small">No public holidays in the next four months.</p> : (
              <ul className="ov-hols plain-list">
                {holidays.map((h, i) => (
                  <li key={i}><span className="ov-flag" aria-label={h.country_name}>{h.flag}</span>
                    <div className="grow"><div className="ov-hol-name">{h.name}</div><div className="small muted">{formatDate(h.date)}{h.end && h.end !== h.date ? ` – ${formatDate(h.end)}` : ""} · {h.country_name}</div></div>
                    <span className="badge neutral">{daysAway(h.days_away)}</span></li>
                ))}
              </ul>
            )}
          </>}
        </div>
        <aside className="cal-side">
          {view !== "upcoming" && legendItems.length > 0 && (
            <div className="card cal-filter"><h2 className="ov-title">Show on the calendar</h2>
              <Legend items={legendItems} off={off} onToggle={toggle} />
              <p className="small muted">Unticked colours are hidden on this device only.</p>
            </div>
          )}
          <div className="card"><h2 className="ov-title">Next up</h2>
            {!upcoming ? <Skeleton lines={3} /> : upcoming.length === 0 ? <p className="small muted">Nothing coming up.</p> : (
              <ul className="ov-hols plain-list compact">
                {upcoming.slice(0, 5).map((o, i) => <li key={i}><i className="cal-sw" data-cal={o.color} /><span className="grow small">{o.title}</span><span className="badge neutral">{o.ongoing ? "Now" : daysAway(o.days_away)}</span></li>)}
              </ul>
            )}
          </div>
        </aside>
      </div>
      {adding !== null && <EntryDialog calendars={cals} date={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); reload(); }} />}
    </div>
  );
}
