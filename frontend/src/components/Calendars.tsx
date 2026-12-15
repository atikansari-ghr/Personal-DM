import { useEffect, useState } from "react";
import { api, formatDate } from "../api";
import { Confirm, Icon, Modal, Skeleton, useToast } from "./ui";

/** Shared calendar pieces: the coloured day cell (fill + bars), entry and calendar dialogs and the entries list. */

export interface CalInfo {
  id: number; name: string; kind: "events" | "birthdays"; color: string; description: string; remind: number[];
  member_birthdays: boolean; family: boolean; entries: number; can_edit?: boolean; hidden?: boolean; members?: number;
}
export interface CalEntry { id: number; calendar: number; title: string; start: string; end: string | null; repeat: "none" | "yearly"; remind: number[] | null; note: string }
export interface LegendItem { key: string; label: string; color: string; flag?: string; family?: boolean }
export interface DayEntry { title: string; calendar: number; entry?: number | null; calendar_name: string; color: string; kind: string; note: string }
export interface CalDayData { date: string; day: number; weekday?: number; hijri?: number; holidays: any[]; cats?: string[]; entries?: DayEntry[]; weekend?: boolean; fill?: string; bars?: string[] }

export const REMIND_CHOICES = [7, 3, 1, 0];
export const remindLabel = (n: number) => (n === 0 ? "On the day" : n === 1 ? "1 day before" : `${n} days before`);
export const remindSummary = (r: number[] | null | undefined) => (!r || !r.length ? "No reminder" : [...r].sort((a, b) => b - a).map(remindLabel).join(" + "));
export const daysAway = (n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : `${n} days`);
export const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const COLOR_NAMES: Record<string, string> = {
  violet: "Violet", rose: "Rose", teal: "Teal", sky: "Sky", lime: "Lime", peach: "Peach", sand: "Sand", slate: "Slate",
};

/** Fill colour and up to three bars for a day, leaving out the legend keys the person switched off. */
export function dayColors(d: CalDayData, legend: Map<string, string>, off?: Set<string>): { fill: string; bars: string[] } {
  if (!off || off.size === 0 || !d.cats) return { fill: d.fill || "", bars: d.bars || [] };
  const keys: string[] = [];
  for (const k of d.cats) {
    if (off.has(k)) continue;
    const c = legend.get(k);
    if (c && !keys.includes(c)) keys.push(c);
  }
  return { fill: keys[0] || "", bars: keys.slice(1, 4) };
}

export function dayLabel(d: CalDayData) {
  const parts = [
    ...d.holidays.map((h: any) => `${h.flag} ${h.name}${h.status === "provisional" ? " (provisional)" : ""}`),
    ...(d.entries || []).map((e) => e.title),
  ];
  if (d.weekend) parts.push("Weekend");
  return parts.join(", ");
}

/** One day button. `size` picks the widget, big (Month page) or mini (Year page) look. */
export function CalDay({ d, today, picked, onPick, legend, off, size = "widget", hijri }: {
  d: CalDayData; today: string; picked?: boolean; onPick?: (date: string) => void; legend: Map<string, string>; off?: Set<string>;
  size?: "widget" | "big" | "mini"; hijri?: boolean;
}) {
  const { fill, bars } = dayColors(d, legend, off);
  const isToday = d.date === today;
  const names = dayLabel(d);
  return (
    <button type="button" aria-pressed={picked} aria-current={isToday ? "date" : undefined} data-cal={fill || undefined} data-date={d.date}
      className={`ov-cal-day${isToday ? " today" : ""}${picked ? " picked" : ""}${d.holidays.length ? " has-hol" : ""}`}
      aria-label={`${formatDate(d.date)}${names ? `: ${names}` : ""}`} title={names || undefined} onClick={() => onPick?.(d.date)}>
      <span>{d.day}</span>
      {hijri && d.hijri ? <small className="ov-cal-hijri">{d.hijri}</small> : null}
      {size === "big" && (
        <>
          {d.holidays.slice(0, 2).map((h: any, i: number) => <span key={`h${i}`} className="cal-chip" data-cal={legend.get(`hol:${h.country}`)}>{h.name}</span>)}
          {(d.entries || []).filter((e) => !off?.has(`cal:${e.calendar}`)).slice(0, 2).map((e, i) => <span key={`e${i}`} className="cal-chip" data-cal={e.color}>{e.title}</span>)}
        </>
      )}
      {bars.length > 0 && <span className="cal-bars" aria-hidden="true">{bars.map((b) => <i key={b} data-cal={b} />)}</span>}
    </button>
  );
}

export function Legend({ items, off, onToggle }: { items: LegendItem[]; off?: Set<string>; onToggle?: (key: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="ov-legend small" aria-label="Colour key">
      {items.map((l) => onToggle ? (
        <label key={l.key} className="check"><input type="checkbox" checked={!off?.has(l.key)} onChange={() => onToggle(l.key)} /><i className="cal-sw" data-cal={l.color} />{l.flag ? `${l.flag} ` : ""}{l.label}</label>
      ) : <span key={l.key}><i className="cal-sw" data-cal={l.color} />{l.flag ? `${l.flag} ` : ""}{l.label}</span>)}
    </div>
  );
}

export function DayDetail({ d }: { d: CalDayData | undefined }) {
  if (!d || (!d.holidays.length && !(d.entries || []).length)) return null;
  return (
    <div className="ov-cal-detail" aria-live="polite">
      {d.holidays.map((h: any, i: number) => <div key={`h${i}`} className="row small"><span>{h.flag}</span><strong>{h.name}</strong><span className="muted">{h.country_name}</span>
        {h.status === "provisional" && <span className="badge soon">Provisional</span>}</div>)}
      {(d.entries || []).map((e, i) => <div key={`e${i}`} className="row small"><i className="cal-sw" data-cal={e.color} /><strong>{e.title}</strong><span className="muted">{e.calendar_name}</span></div>)}
    </div>
  );
}

function RemindPicker({ value, onChange, allowDefault, calDefault }: { value: number[] | null; onChange: (v: number[] | null) => void; allowDefault?: boolean; calDefault?: number[] }) {
  const inherit = value === null;
  const chosen = value || [];
  return (
    <fieldset className="field"><legend>Remind me</legend>
      {allowDefault && <label className="check"><input type="checkbox" checked={inherit} onChange={(e) => onChange(e.target.checked ? null : [...(calDefault || [])])} /> Use the calendar's default ({remindSummary(calDefault)})</label>}
      {!inherit && <div className="row" style={{ gap: ".8rem" }}>
        {REMIND_CHOICES.map((n) => <label key={n} className="check"><input type="checkbox" checked={chosen.includes(n)} onChange={(e) => onChange(e.target.checked ? [...chosen, n] : chosen.filter((x) => x !== n))} /> {remindLabel(n)}</label>)}
      </div>}
      <p className="small muted">Reminders arrive in the app and on the channels you chose for “Calendar reminders” in Notifications.</p>
    </fieldset>
  );
}

/** Add or change an entry: one day, a range or a yearly date, with its own reminders. */
export function EntryDialog({ calendars, entry, date, calendarId, onClose, onSaved }: {
  calendars: CalInfo[]; entry?: CalEntry | null; date?: string; calendarId?: number; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const editable = calendars.filter((c) => c.can_edit);
  const hasOwn = editable.some((c) => !c.family);
  const [cal, setCal] = useState<number>(entry?.calendar || calendarId || editable.find((c) => !c.family)?.id || 0);
  const current = calendars.find((c) => c.id === cal);
  const [title, setTitle] = useState(entry?.title || "");
  const [mode, setMode] = useState<"day" | "range" | "yearly">(entry ? (entry.repeat === "yearly" ? "yearly" : entry.end ? "range" : "day") : current?.kind === "birthdays" ? "yearly" : "day");
  const [start, setStart] = useState(entry?.start || date || "");
  const [end, setEnd] = useState(entry?.end || "");
  const [remind, setRemind] = useState<number[] | null>(entry ? entry.remind : null);
  const [note, setNote] = useState(entry?.note || "");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const bday = current?.kind === "birthdays";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { calendar: cal || undefined, title, start, end: mode === "range" ? end : null, repeat: bday || mode === "yearly" ? "yearly" : "none", remind, note };
    try {
      await api(entry ? `calendar/entries/${entry.id}` : "calendar/entries", { method: entry ? "PATCH" : "POST", body });
      toast(entry ? "Entry saved" : "Entry added");
      onSaved();
    } catch (x: any) { toast(x.message, "error"); } finally { setBusy(false); }
  };
  return (
    <Modal title={entry ? "Edit entry" : "Add entry"} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field"><label htmlFor="ce-cal">Calendar</label>
          <select id="ce-cal" value={cal} onChange={(e) => setCal(Number(e.target.value))}>
            {!hasOwn && <option value={0}>My reminders</option>}
            {editable.map((c) => <option key={c.id} value={c.id}>{c.name}{c.family ? " (family)" : ""}</option>)}
          </select></div>
        <div className="field"><label htmlFor="ce-title">Title</label><input id="ce-title" type="text" maxLength={120} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={bday ? "e.g. Grandma's birthday" : "e.g. Office closed"} /></div>
        {!bday && <div className="tabs" role="tablist" aria-label="Entry type">
          {([["day", "One day"], ["range", "Date range"], ["yearly", "Every year"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)}>{l}</button>)}
        </div>}
        <div className="row">
          <div className="field grow"><label htmlFor="ce-start">{mode === "range" ? "First day" : "Date"}</label><input id="ce-start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></div>
          {mode === "range" && !bday && <div className="field grow"><label htmlFor="ce-end">Last day</label><input id="ce-end" type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} /></div>}
        </div>
        {(bday || mode === "yearly") && <p className="small muted">Repeats every year on this date.</p>}
        <RemindPicker value={remind} onChange={setRemind} allowDefault calDefault={current?.remind} />
        <div className="field"><label htmlFor="ce-note">Note (optional)</label><input id="ce-note" type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          {entry && <button type="button" className="btn danger ghost" onClick={() => setDeleting(true)}>Delete…</button>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{entry ? "Save" : "Add entry"}</button>
        </div>
      </form>
      {deleting && entry && <Confirm title="Delete entry" danger confirmLabel="Delete entry" message={<p>“{entry.title}” is removed from the calendar and no more reminders are sent for it.</p>}
        onClose={() => setDeleting(false)} onConfirm={async () => { try { await api(`calendar/entries/${entry.id}`, { method: "DELETE" }); toast("Entry deleted"); onSaved(); } catch (x: any) { toast(x.message, "error"); } }} />}
    </Modal>
  );
}

/** Create or change a calendar: name, type, colour and default reminder. */
export function CalendarDialog({ cal, family, palette, onClose, onSaved }: { cal?: CalInfo | null; family: boolean; palette: string[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(cal?.name || "");
  const [kind, setKind] = useState(cal?.kind || "events");
  const [color, setColor] = useState(cal?.color || "");
  const [remind, setRemind] = useState<number[] | null>(cal ? cal.remind : [1]);
  const [description, setDescription] = useState(cal?.description || "");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, any> = { name, kind, remind: remind || [], description, ...(color ? { color } : {}) };
      if (!cal) body.family = family;
      await api(cal ? `calendar/calendars/${cal.id}` : "calendar/calendars", { method: cal ? "PATCH" : "POST", body });
      toast(cal ? "Calendar saved" : "Calendar created");
      onSaved();
    } catch (x: any) { toast(x.message, "error"); } finally { setBusy(false); }
  };
  return (
    <Modal title={cal ? `Edit ${cal.name}` : family ? "New family calendar" : "New calendar"} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field"><label htmlFor="cc-name">Name</label><input id="cc-name" type="text" maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Work days off" /></div>
        <div className="field"><label htmlFor="cc-kind">Type</label>
          <select id="cc-kind" value={kind} onChange={(e) => setKind(e.target.value as any)} disabled={!!cal?.member_birthdays}>
            <option value="events">Days off and events</option><option value="birthdays">Birthdays (repeat every year)</option>
          </select></div>
        <fieldset className="field"><legend>Colour</legend>
          <div className="cal-palette">{palette.map((c) => <button key={c} type="button" data-cal={c} aria-pressed={color === c} aria-label={COLOR_NAMES[c] || c} title={COLOR_NAMES[c] || c} onClick={() => setColor(c)} />)}</div>
          {!color && <p className="small muted">A free colour is chosen for you.</p>}
        </fieldset>
        <RemindPicker value={remind} onChange={setRemind} />
        <div className="field"><label htmlFor="cc-desc">Description (optional)</label><input id="cc-desc" type="text" maxLength={160} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        {cal?.member_birthdays && <p className="small muted">Family members' dates of birth are added to this calendar automatically. Only the day and month are shown to others.</p>}
        <div className="row">
          {cal && !cal.member_birthdays && <button type="button" className="btn danger ghost" onClick={() => setDeleting(true)}>Delete calendar…</button>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{cal ? "Save" : "Create calendar"}</button>
        </div>
      </form>
      {deleting && cal && <Confirm title={`Delete ${cal.name}`} danger confirmLabel="Delete calendar" typeToConfirm={cal.name}
        message={<p>The calendar and its {cal.entries} entr{cal.entries === 1 ? "y" : "ies"} are deleted. Reminders for them stop.</p>}
        onClose={() => setDeleting(false)} onConfirm={async () => { try { await api(`calendar/calendars/${cal.id}`, { method: "DELETE" }); toast("Calendar deleted"); onSaved(); } catch (x: any) { toast(x.message, "error"); } }} />}
    </Modal>
  );
}

const entryWhen = (e: CalEntry) => e.repeat === "yearly"
  ? `Every year · ${new Date(e.start + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long" })}`
  : e.end ? `${formatDate(e.start)} – ${formatDate(e.end)}` : formatDate(e.start);

/** The entries of one calendar, with add, edit and delete for people who may change it. */
export function EntriesDialog({ cal, calendars, onClose, onChanged }: { cal: CalInfo; calendars: CalInfo[]; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<CalEntry[] | null>(null);
  const [editing, setEditing] = useState<CalEntry | null | "new">(null);
  const load = () => api<{ entries: CalEntry[] }>(`calendar/entries?calendar=${cal.id}`).then((r) => setRows(r.entries)).catch(() => setRows([]));
  useEffect(() => { load(); }, [cal.id]);
  return (
    <Modal title={`${cal.name} · entries`} onClose={onClose} wide>
      <div className="stack">
        {cal.member_birthdays && <p className="small muted"><Icon name="users" size={14} /> {cal.members || 0} family member{cal.members === 1 ? "" : "s"} with a date of birth are included automatically.</p>}
        {!rows ? <Skeleton lines={3} /> : rows.length === 0 ? <p className="muted">No entries yet.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Title</th><th>When</th><th>Reminder</th>{cal.can_edit && <th aria-label="Actions" />}</tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id}><td><span className="cal-entry-row"><i className="cal-sw" data-cal={cal.color} />{e.title}</span>{e.note && <div className="small muted">{e.note}</div>}</td>
                <td>{entryWhen(e)}</td><td className="small">{e.remind === null ? `Default (${remindSummary(cal.remind)})` : remindSummary(e.remind)}</td>
                {cal.can_edit && <td><button className="btn small ghost" onClick={() => setEditing(e)}>Edit</button></td>}</tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="row">
          {cal.can_edit && <button className="btn" onClick={() => setEditing("new")}><Icon name="plus" size={16} /> Add entry</button>}
          <span className="grow" /><button className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
      {editing && <EntryDialog calendars={calendars} calendarId={cal.id} entry={editing === "new" ? null : editing} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); load(); onChanged(); }} />}
    </Modal>
  );
}

/** Weekday toggle buttons (Python weekday numbers in, keys out). */
export function WeekdayToggles({ value, onChange, label }: { value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <div className="cal-wkdays" role="group" aria-label={label}>
      {WEEKDAY_KEYS.map((k, i) => <button key={k} type="button" className="btn small" aria-pressed={value.includes(k)}
        onClick={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : WEEKDAY_KEYS.filter((x) => x === k || value.includes(x)))}>{WEEKDAY_NAMES[i]}</button>)}
    </div>
  );
}
export const toKeys = (nums: number[]) => nums.map((n) => WEEKDAY_KEYS[n]).filter(Boolean);
