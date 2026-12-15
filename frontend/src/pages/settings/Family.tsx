import { useState } from "react";
import { api, formatDateTime } from "../../api";
import { Avatar, HelpTip, Modal, Skeleton, useAsync, useToast } from "../../components/ui";
import { useSession } from "../../session";
import type { Group, User } from "../../types";
import PhotoEditor from "../../components/PhotoEditor";
import { Reauth, withReauth } from "../../components/Reauth";

/** Admin → Users → <User> → Security → Reset Password. The temporary password is shown here once and never again. */
function ResetPasswordDialog({ member, onClose, onDone }: { member: User; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [temp, setTemp] = useState("");
  const [sent, setSent] = useState("");
  const [reauth, setReauth] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (method: "temporary" | "email") => withReauth(async () => {
    setBusy(true);
    try {
      const r = await api<any>(`family/members/${member.id}/reset-password`, { body: { method } });
      if (method === "temporary") setTemp(r.temporary_password); else setSent(r.email || "their email address");
      onDone();
    } finally { setBusy(false); }
  }, setReauth, toast)();
  const close = () => { setTemp(""); onClose(); };
  return (
    <Modal title={`Reset password — ${member.display_name}`} onClose={close}>
      {temp ? (
        <div className="stack">
          <div className="alert warn" role="status"><strong>Temporary password — shown once.</strong> It is not stored in readable form and cannot be shown again. Give it to {member.display_name} in person or through another secure channel; never by email.</div>
          <div className="row"><code className="temp-password" data-testid="temp-password">{temp}</code>
            <button className="btn small" onClick={() => navigator.clipboard?.writeText(temp).then(() => toast("Copied")).catch(() => toast("Copy failed — select the text instead", "error"))}>Copy</button></div>
          <p className="small muted">{member.display_name} was signed out on every device and must choose a new password at the next sign-in. They receive a notice that an administrator reset the password (without the password).</p>
          <button className="btn primary" onClick={close}>Done — I have passed it on</button>
        </div>
      ) : sent ? (
        <div className="stack"><div className="alert ok" role="status">Password reset email sent to {sent}. The link works once and expires in the time set under Authentication.</div><button className="btn primary" onClick={close}>Done</button></div>
      ) : (
        <div className="stack">
          <section className="card">
            <h3>Generate temporary password</h3>
            <p className="small">A strong random password is shown to you once. {member.display_name} is signed out on every device and must change it at the next sign-in. Earlier reset links stop working.</p>
            <button className="btn primary" disabled={busy} onClick={() => run("temporary")}>Generate temporary password</button>
          </section>
          <section className="card">
            <h3>Send password reset email</h3>
            <p className="small">A branded email with a single-use link, valid for a short time. {member.display_name} chooses the new password; you never see it.</p>
            <button className="btn" disabled={busy || !member.email} onClick={() => run("email")}>Send password reset email</button>
            {!member.email && <p className="small muted">No email address on this account — add one with Edit, or use a temporary password.</p>}
          </section>
        </div>
      )}
      {reauth && <Reauth onDone={reauth} onClose={() => setReauth(null)} />}
    </Modal>
  );
}

const SCOPE_LABELS: Record<string, string> = {
  documents: "Manage documents of group members",
  membership: "Add/remove group members",
  folder_permissions: "Manage folder permissions (within what they hold)",
  reminders: "Manage reminders for the group",
  notifications: "Receive the group's expiry reminders",
};

function MemberDialog({ member, groups, onClose, onDone }: { member?: User; groups: Group[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>(member ? { display_name: member.display_name, full_name: member.full_name, email: member.email, role_label: member.role_label, username: member.username, reminder_group: member.reminder_group || "", is_admin: !!member.is_admin && !member.is_main_admin, ...("birth_date" in member ? { birth_date: (member as any).birth_date || "" } : {}) }
    : { display_name: "", full_name: "", email: "", role_label: "", username: "", group: groups[0]?.id || "", apply_template: true });
  const [temp, setTemp] = useState("");
  return (
    <Modal title={member ? `Edit ${member.display_name}` : "Add family member"} onClose={onClose}>
      {temp ? (
        <div className="stack"><div className="alert warn"><strong>Temporary password (shown once):</strong> <code>{temp}</code><br />Give it to the person privately; they must change it at first sign-in.</div><button className="btn primary" onClick={onDone}>Done</button></div>
      ) : (
        <>
        {member && <div className="card" style={{ marginBottom: ".8rem" }}><h3>Profile photo</h3><PhotoEditor user={member} endpoint={`family/members/${member.id}/photo`} onChanged={onDone} /></div>}
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (member) { await api(`family/members/${member.id}`, { method: "PATCH", body: f }); onDone(); }
            else { const r = await api("family/members", { body: f }); setTemp(r.temporary_password); }
          } catch (x: any) { toast(x.message, "error"); }
        }}>
          {[["display_name", "Display name"], ["full_name", "Full name"], ["role_label", "Relationship label (e.g. Grandfather)"], ["username", "Username"], ["email", "Email (optional)"]].map(([k, l]) => (
            <div className="field" key={k}><label htmlFor={`m-${k}`}>{l}</label><input id={`m-${k}`} type={k === "email" ? "email" : "text"} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
          ))}
          {"birth_date" in f && <div className="field"><label htmlFor="m-birth_date">Date of birth (optional)</label><input id="m-birth_date" type="date" value={f.birth_date || ""} onChange={(e) => setF({ ...f, birth_date: e.target.value })} style={{ maxWidth: 220 }} />
            <span className="small muted">Adds the birthday to the Family birthdays calendar. Other members see the day and month only.</span></div>}
          <div className="field"><label htmlFor="m-g">{member ? "Reminder group (whose head gets their expiry reminders)" : "Family group"}</label>
            <select id="m-g" value={member ? f.reminder_group : f.group} onChange={(e) => setF({ ...f, [member ? "reminder_group" : "group"]: e.target.value })}><option value="">None</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
          {member && !member.is_main_admin && (
            <label className="check"><input type="checkbox" checked={!!f.is_admin} onChange={(e) => setF({ ...f, is_admin: e.target.checked })} /> Administrator — can use the Security area (antivirus, security tests, OS updates, storage health). Does not give access to anyone's documents.</label>
          )}
          {!member && <label className="check"><input type="checkbox" checked={!!f.apply_template} onChange={(e) => setF({ ...f, apply_template: e.target.checked })} /> Create template folders (Admin Settings → Documents & OCR → Documents & folders)</label>}
          <p className="small muted">Every person whose documents are managed gets their own account, even if they never sign in. A personal folder is created for them, visible only to them and the main administrator.</p>
          <button className="btn primary">{member ? "Save" : "Add member"}</button>
        </form>
        </>
      )}
    </Modal>
  );
}

export default function FamilyPanel() {
  const { session } = useSession();
  const toast = useToast();
  const admin = !!session?.user?.is_main_admin;
  const administrator = admin || !!session?.user?.is_admin;
  const canReset = (m: User) => administrator && m.id !== session?.user?.id && m.is_active && (!m.is_main_admin || admin);
  const members = useAsync(() => api<{ members: User[] }>("family/members"), []);
  const groups = useAsync(() => api<{ groups: Group[]; scopes: string[] }>("family/groups"), []);
  const [dialog, setDialog] = useState<any>(null);
  const [newGroup, setNewGroup] = useState("");
  const [deleg, setDeleg] = useState<{ group: string; delegate: string; scopes: string[] }>({ group: "", delegate: "", scopes: [] });
  if (!members.data || !groups.data) return <Skeleton lines={6} />;
  const byId = new Map(members.data.members.map((m) => [m.id, m]));
  const reload = () => { members.reload(); groups.reload(); };
  const patchGroup = async (id: string, body: any) => { try { await api(`family/groups/${id}`, { method: "PATCH", body }); reload(); } catch (e: any) { toast(e.message, "error"); } };
  return (
    <div className="stack">
      <div className="card cq">
        <h2>Members {admin && <button className="btn small primary" onClick={() => setDialog({ kind: "member" })}>Add member</button>}</h2>
        <table className="responsive"><thead><tr><th>Person</th><th className="hide-mobile">Username</th><th className="hide-mobile">Last sign-in</th><th>Status</th>{administrator && <th />}</tr></thead><tbody>
          {members.data.members.map((m) => (
            <tr key={m.id}>
              <td><div className="row"><Avatar user={m} size="sm" /><div><strong>{m.display_name}</strong><div className="small muted">{m.role_label}{m.is_main_admin ? " · Main administrator" : m.is_admin ? " · Administrator" : ""}{m.is_head ? " · Family head" : ""}</div></div></div></td>
              <td className="hide-mobile">{m.username}</td>
              <td className="hide-mobile small">{m.last_login ? formatDateTime(m.last_login) : "Never"}</td>
              <td>{m.is_active ? <span className="badge ok">Active</span> : <span className="badge neutral">Disabled</span>}{(m.totp_enabled || (m.passkey_count || 0) > 0) && <span className="badge neutral">2FA{(m.passkey_count || 0) > 0 ? ` · ${m.passkey_count} passkey${m.passkey_count === 1 ? "" : "s"}` : ""}</span>}{m.must_change_password && <span className="badge soon">Temp password</span>}</td>
              {administrator && (
                <td className="row">
                  {admin && <button className="btn small" onClick={() => setDialog({ kind: "member", member: m })}>Edit</button>}
                  {canReset(m) && <button className="btn small" onClick={() => setDialog({ kind: "reset", member: m })}>Reset password…</button>}
                  {!admin && m.is_main_admin && <span className="small muted" title="Only a main administrator can reset a main administrator's password.">Protected</span>}
                  {admin && (m.totp_enabled || (m.passkey_count || 0) > 0) && <button className="btn small" title="Removes the authenticator app, all passkeys and recovery codes, and signs the person out. They are notified." onClick={() => { if (confirm(`Reset two-step verification for ${m.display_name}? Their authenticator app, passkeys and recovery codes are removed and they are signed out everywhere.`)) api(`family/members/${m.id}/reset-2fa`, { body: {} }).then(() => { toast("Two-step verification reset"); reload(); }).catch((x) => toast(x.message, "error")); }}>Reset 2FA</button>}
                  {admin && m.id !== session?.user?.id && <button className="btn small" onClick={() => api(`family/members/${m.id}`, { method: "PATCH", body: { is_active: !m.is_active } }).then(reload).catch((e) => toast(e.message, "error"))}>{m.is_active ? "Disable" : "Enable"}</button>}
                </td>
              )}
            </tr>
          ))}
        </tbody></table>
      </div>
      <div className="card">
        <h2>Family groups <HelpTip text="Groups organise people (e.g. Grandparents, Uncle's family). A head receives the group's reminders. Groups grant access only where you add a rule for them." link="/help/extended-family#groups" /></h2>
        {groups.data.groups.map((g) => (
          <div key={g.id} className="card" style={{ margin: ".6rem 0" }}>
            <div className="row between">
              <h3>{g.name}</h3>
              {admin && <div className="row"><label className="small" htmlFor={`head-${g.id}`}>Head</label>
                <select id={`head-${g.id}`} value={g.head || ""} onChange={(e) => patchGroup(g.id, { head: e.target.value || null })} style={{ maxWidth: 200 }}><option value="">No head</option>{g.members.map((id) => <option key={id} value={id}>{byId.get(id)?.display_name}</option>)}</select></div>}
            </div>
            <div className="row">{g.members.map((id) => (
              <span key={id} className="badge neutral">{byId.get(id)?.display_name || "Member"}{(admin || session?.delegations?.some((d) => d.group_id === g.id && d.scopes.includes("membership"))) && <button className="icon-btn" style={{ minWidth: 20, minHeight: 20, padding: 0 }} aria-label={`Remove ${byId.get(id)?.display_name}`} onClick={() => patchGroup(g.id, { remove_member: id })}>×</button>}</span>
            ))}</div>
            <div className="row" style={{ marginTop: ".5rem" }}>
              <select aria-label={`Add member to ${g.name}`} defaultValue="" onChange={(e) => { if (e.target.value) patchGroup(g.id, { add_member: e.target.value }); e.target.value = ""; }} style={{ maxWidth: 240 }}>
                <option value="">Add member…</option>{members.data!.members.filter((m) => !g.members.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
              </select>
            </div>
            {g.delegations.length > 0 && <ul className="small">{g.delegations.map((d) => <li key={d.delegate}>Delegate {byId.get(d.delegate)?.display_name}: {d.scopes.map((s) => SCOPE_LABELS[s] || s).join("; ")}</li>)}</ul>}
          </div>
        ))}
        {admin && <form className="row" onSubmit={(e) => { e.preventDefault(); api("family/groups", { body: { name: newGroup } }).then(() => { setNewGroup(""); reload(); }).catch((x) => toast(x.message, "error")); }}>
          <input aria-label="New group name" type="text" placeholder="New group, e.g. Grandparents" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} style={{ maxWidth: 300 }} /><button className="btn" disabled={!newGroup}>Create group</button></form>}
      </div>
      {admin && (
        <div className="card">
          <h2>Delegation <HelpTip text="Give a person scoped administration over one group. Delegates can never grant more than they hold and cannot create delegations." link="/help/extended-family#delegation" /></h2>
          <div className="row">
            <select aria-label="Group" value={deleg.group} onChange={(e) => { const g = groups.data!.groups.find((x) => x.id === e.target.value); setDeleg({ ...deleg, group: e.target.value, scopes: g?.delegations.find((d) => d.delegate === deleg.delegate)?.scopes || [] }); }} style={{ maxWidth: 220 }}>
              <option value="">Group…</option>{groups.data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
            <select aria-label="Delegate" value={deleg.delegate} onChange={(e) => { const g = groups.data!.groups.find((x) => x.id === deleg.group); setDeleg({ ...deleg, delegate: e.target.value, scopes: g?.delegations.find((d) => d.delegate === e.target.value)?.scopes || [] }); }} style={{ maxWidth: 220 }}>
              <option value="">Person…</option>{members.data.members.filter((m) => !m.is_main_admin).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</select>
          </div>
          <div className="stack" style={{ marginTop: ".6rem" }}>{groups.data.scopes.map((s) => <label key={s} className="check"><input type="checkbox" checked={deleg.scopes.includes(s)} onChange={(e) => setDeleg({ ...deleg, scopes: e.target.checked ? [...deleg.scopes, s] : deleg.scopes.filter((x) => x !== s) })} /> {SCOPE_LABELS[s]}</label>)}</div>
          <button className="btn primary" style={{ marginTop: ".6rem" }} disabled={!deleg.group || !deleg.delegate} onClick={() => api("family/delegations", { body: deleg }).then(() => { toast(deleg.scopes.length ? "Delegation saved" : "Delegation removed"); reload(); }).catch((e) => toast(e.message, "error"))}>Save delegation</button>
          <p className="small muted">Folder access itself is managed per folder: open a folder and choose “Who has access”.</p>
        </div>
      )}
      {dialog?.kind === "member" && <MemberDialog member={dialog.member} groups={groups.data.groups} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {dialog?.kind === "reset" && <ResetPasswordDialog member={dialog.member} onClose={() => setDialog(null)} onDone={reload} />}
    </div>
  );
}
