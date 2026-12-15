import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { CalendarDialog, EntriesDialog, EntryDialog, WeekdayToggles, remindSummary, toKeys, type CalInfo } from "../../components/Calendars";
import { HelpTip, Icon, Skeleton, useToast } from "../../components/ui";

/** Calendar settings: the family weekend and family calendars (Admin Settings → General → Overview) and the
 * person's own date of birth, weekend and calendars (My account → Calendar). */

interface CalPayload {
  calendars: CalInfo[]; palette: string[]; remind_choices: number[]; weekend: number[]; family_weekend: number[];
  can_manage_family: boolean; holiday_calendars: { country: string; name: string; flag: string; color: string }[];
}

const kindLabel = (c: CalInfo) => (c.kind === "birthdays" ? (c.member_birthdays ? "Birthdays · members + manual" : "Birthdays") : "Days off and events");
const wkLabel = (keys: string[]) => keys.length ? keys.map((k) => k[0].toUpperCase() + k.slice(1)).join(", ") : "No weekend";

function useCalendars() {
  const [data, setData] = useState<CalPayload | null>(null);
  const [err, setErr] = useState("");
  const load = () => api<CalPayload>("calendar/calendars").then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  return { data, err, load };
}

export function FamilyCalendarsCard() {
  const toast = useToast();
  const { data, err, load } = useCalendars();
  const [weekend, setWeekend] = useState<string[] | null>(null);
  const [editing, setEditing] = useState<CalInfo | null | "new">(null);
  const [entriesOf, setEntriesOf] = useState<CalInfo | null>(null);
  useEffect(() => { if (data && weekend === null) setWeekend(toKeys(data.family_weekend)); }, [data]);
  if (err) return <div className="alert error">{err}</div>;
  if (!data || weekend === null) return <Skeleton />;
  const family = data.calendars.filter((c) => c.family);
  const saved = toKeys(data.family_weekend).join() === weekend.join();
  return (
    <section className="card" id="family-calendars">
      <h2>Weekend and family calendars <HelpTip link="/help/calendar#family" /></h2>
      <p className="small muted">Weekend days and every calendar colour their dates on the Overview calendar and the Calendar page. Each person can choose their own weekend and hide family calendars in My account → Calendar.</p>
      <div className="field"><span className="label">Family weekend</span>
        <div className="row"><WeekdayToggles value={weekend} onChange={setWeekend} label="Family weekend days" />
          <button className="btn small primary" disabled={saved} onClick={async () => {
            try { const r = await api<{ family_weekend: number[] }>("calendar/family-weekend", { method: "PUT", body: { weekend } }); setWeekend(toKeys(r.family_weekend)); load(); toast("Weekend saved"); }
            catch (e: any) { toast(e.message, "error"); }
          }}>Save weekend</button></div>
        <p className="small muted">Default for everyone: {wkLabel(toKeys(data.family_weekend))}. Weekend dates are filled in yellow.</p>
      </div>
      <div className="table-scroll">
        <table className="responsive">
          <thead><tr><th>Calendar</th><th>Type</th><th>Entries</th><th>Default reminder</th><th>Visible to</th><th /></tr></thead>
          <tbody>
            {data.holiday_calendars.map((h) => (
              <tr key={h.country}><td><span className="cal-entry-row"><i className="cal-sw" data-cal={h.color} />{h.flag} {h.name} public holidays</span></td>
                <td>Public holidays</td><td className="muted">Library</td><td className="muted">—</td><td>Everyone</td><td className="small muted">Corrections above</td></tr>
            ))}
            {family.map((c) => (
              <tr key={c.id}><td><span className="cal-entry-row"><i className="cal-sw" data-cal={c.color} /><strong>{c.name}</strong></span>{c.description && <div className="small muted">{c.description}</div>}</td>
                <td>{kindLabel(c)}</td><td>{c.entries}{c.member_birthdays ? ` + ${c.members || 0} members` : ""}</td><td className="small">{remindSummary(c.remind)}</td><td>Everyone</td>
                <td className="row" style={{ flexWrap: "nowrap" }}><button className="btn small ghost" onClick={() => setEntriesOf(c)}>Entries…</button><button className="btn small ghost" onClick={() => setEditing(c)}>Edit</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: ".6rem" }}>
        <button className="btn small" onClick={() => setEditing("new")}><Icon name="plus" size={16} /> New calendar</button>
        <span className="small muted">Members' birthdays come from their date of birth (Family &amp; Users, or each person's My account).</span>
      </div>
      {editing && <CalendarDialog cal={editing === "new" ? null : editing} family palette={data.palette} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {entriesOf && <EntriesDialog cal={entriesOf} calendars={data.calendars} onClose={() => setEntriesOf(null)} onChanged={load} />}
    </section>
  );
}

export function MyCalendarsTab() {
  const toast = useToast();
  const { data, err, load } = useCalendars();
  const [prefs, setPrefs] = useState<{ birth_date: string | null; weekend: string[] | null; family_weekend: number[]; hidden: number[] } | null>(null);
  const [dob, setDob] = useState("");
  const [custom, setCustom] = useState(false);
  const [weekend, setWeekend] = useState<string[]>([]);
  const [editing, setEditing] = useState<CalInfo | null | "new">(null);
  const [entriesOf, setEntriesOf] = useState<CalInfo | null>(null);
  const [adding, setAdding] = useState(false);
  const applyPrefs = (p: any) => { setPrefs(p); setDob(p.birth_date || ""); setCustom(Array.isArray(p.weekend)); setWeekend(p.weekend || toKeys(p.family_weekend)); };
  useEffect(() => { api<any>("calendar/prefs").then(applyPrefs).catch((e) => toast(e.message, "error")); }, []);
  if (err) return <div className="alert error">{err}</div>;
  if (!data || !prefs) return <Skeleton lines={6} />;
  const savePrefs = async (body: Record<string, any>, msg: string) => {
    try { applyPrefs(await api("calendar/prefs", { method: "PUT", body })); load(); toast(msg); } catch (e: any) { toast(e.message, "error"); }
  };
  const familyCals = data.calendars.filter((c) => c.family);
  const mine = data.calendars.filter((c) => !c.family);
  return (
    <div className="stack">
      <section className="card" id="mine">
        <h2>Date of birth and weekend <HelpTip link="/help/calendar#mine" /></h2>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); savePrefs({ birth_date: dob || null, weekend: custom ? weekend : null }, "Calendar preferences saved"); }}>
          <div className="field"><label htmlFor="cal-dob">Date of birth</label>
            <input id="cal-dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} style={{ maxWidth: 220, display: "block" }} />
            <span className="small muted" style={{ display: "block", marginTop: ".3rem" }}>Family members see your birthday (day and month only) in the family birthdays calendar. You are not reminded of your own birthday.</span></div>
          <fieldset className="field"><legend>My weekend</legend>
            <label className="check"><input type="radio" name="cal-wk" checked={!custom} onChange={() => setCustom(false)} /> Family default ({wkLabel(toKeys(prefs.family_weekend))})</label>
            <label className="check"><input type="radio" name="cal-wk" checked={custom} onChange={() => setCustom(true)} /> My own weekend days</label>
            {custom && <WeekdayToggles value={weekend} onChange={setWeekend} label="My weekend days" />}
          </fieldset>
          <div><button className="btn primary">Save</button></div>
        </form>
      </section>
      <section className="card">
        <h2>My calendars</h2>
        <p className="small muted">Family calendars are set up by the administrator; switch off the ones you do not want to see. Your own calendars are private to you.</p>
        <ul className="plain-list">
          {familyCals.map((c) => (
            <li key={c.id} className="list-item">
              <i className="cal-sw" data-cal={c.color} />
              <div className="grow"><strong>{c.name}</strong><div className="small muted">Family · {kindLabel(c)} · {remindSummary(c.remind)}</div></div>
              <button className="btn small ghost" onClick={() => setEntriesOf(c)}>View</button>
              <label className="check"><input type="checkbox" role="switch" checked={!c.hidden} aria-label={`Show ${c.name}`}
                onChange={(e) => savePrefs({ hidden: e.target.checked ? prefs.hidden.filter((x) => x !== c.id) : [...prefs.hidden, c.id] }, e.target.checked ? `${c.name} shown` : `${c.name} hidden`)} /> Show</label>
            </li>
          ))}
          {mine.map((c) => (
            <li key={c.id} className="list-item">
              <i className="cal-sw" data-cal={c.color} />
              <div className="grow"><strong>{c.name}</strong><div className="small muted">Only me · {c.entries} entr{c.entries === 1 ? "y" : "ies"} · {remindSummary(c.remind)}</div></div>
              <button className="btn small ghost" onClick={() => setEntriesOf(c)}>Entries…</button>
              <button className="btn small ghost" onClick={() => setEditing(c)}>Edit</button>
            </li>
          ))}
        </ul>
        <div className="row">
          <button className="btn small" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add reminder</button>
          <button className="btn small" onClick={() => setEditing("new")}><Icon name="plus" size={16} /> New calendar</button>
          <Link className="btn small ghost" to="/calendar"><Icon name="calendar" size={16} /> Open Calendar</Link>
        </div>
      </section>
      <section className="card">
        <h2>Reminder delivery</h2>
        <p className="small muted">Calendar reminders always appear in the app (bell and the Overview “Birthdays &amp; reminders” list). To also get them by email or on your phone, turn on <strong>Calendar reminder</strong> under Notifications.</p>
        <div><Link className="btn small" to="/settings/account?tab=notifications"><Icon name="bell" size={16} /> Notification channels</Link></div>
      </section>
      {editing && <CalendarDialog cal={editing === "new" ? null : editing} family={false} palette={data.palette} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {entriesOf && <EntriesDialog cal={entriesOf} calendars={data.calendars} onClose={() => setEntriesOf(null)} onChanged={load} />}
      {adding && <EntryDialog calendars={data.calendars} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}
