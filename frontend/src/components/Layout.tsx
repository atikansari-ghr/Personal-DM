import AppLock from "./AppLock";
import BiometricOffer from "./BiometricOffer";
import { useAutoLock } from "./ProtectedFolder";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { onSignOut, startAutoSync } from "../offline";
import { useSession } from "../session";
import { Avatar, Icon } from "./ui";
import { useAiStatus } from "../ai";
import NotificationBanners from "./NotificationBanners";
import { groupOf, hasAdminMenu, isAdminPath, rolesOf, tabHref, visibleGroups } from "../adminMenu";
import { buildIndex, isSettingsPath, searchIndex, type SettingHit } from "../settingsIndex";

const NAV = [
  ["/", "home", "Overview"],
  ["/calendar", "calendar", "Calendar"],
  ["/folders", "folder", "Folders"],
  ["/shared", "users", "Shared with me"],
  ["/ocr-review", "eye", "OCR review"],
  ["/offline", "offline", "Offline access"],
  ["/recovery", "refresh", "Recovery"],
  ["/notifications", "bell", "Notifications"],
  ["/archive", "archive", "Archive"],
];
const MODE_KEY = "pd-menu-mode";
const LAST_KEY = { personal: "pd-menu-last-personal", admin: "pd-menu-last-admin" } as const;
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

export function SearchBox() {
  const nav = useNavigate();
  const loc = useLocation();
  const { session } = useSession();
  const inSettings = isSettingsPath(loc.pathname);
  const [scope, setScope] = useState<"settings" | "documents">(inSettings ? "settings" : "documents");
  const [q, setQ] = useState(new URLSearchParams(loc.search).get("q") || "");
  const [sugs, setSugs] = useState<string[]>([]);
  const [hits, setHits] = useState<SettingHit[]>([]);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(-1);
  const index = useRef<SettingHit[] | null>(null);
  const timer = useRef<number>();
  // Entering or leaving Settings picks the matching scope (the chip can still switch it)
  useEffect(() => { setScope(inSettings ? "settings" : "documents"); setHits([]); setSugs([]); if (inSettings) setQ(""); }, [inSettings]);
  const settingsMode = scope === "settings";
  const loadIndex = async () => {
    if (index.current) return index.current;
    const groups = visibleGroups(rolesOf(session));
    let defs: any[] = [];
    try { defs = (await api<{ settings: any[] }>("settings")).settings; } catch { /* tabs and cards still searchable */ }
    index.current = buildIndex(groups, defs);
    return index.current;
  };
  useEffect(() => { index.current = null; }, [session?.user?.id]);
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (settingsMode) {
      setSugs([]);
      if (!q.trim()) { setHits([]); return; }
      loadIndex().then((ix) => { setHits(searchIndex(ix, q)); setOpen(true); });
      return;
    }
    setHits([]);
    if (q.trim().length < 2) { setSugs([]); return; }
    timer.current = window.setTimeout(() => {
      api<{ suggestions: string[] }>("search/autocomplete", { query: { q } }).then((r) => { setSugs(r.suggestions); setOpen(true); }).catch(() => setSugs([]));
    }, 180);
  }, [q, settingsMode]);
  const go = (term: string) => {
    setSugs([]);
    setOpen(false);
    nav(`/search?q=${encodeURIComponent(term)}`);
  };
  const openHit = (h: SettingHit) => {
    setOpen(false);
    setHits([]);
    nav(h.href);
    const anchor = h.href.split("#")[1];
    if (anchor) window.setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }), 600);
  };
  const toggle = () => { setScope(settingsMode ? "documents" : "settings"); setSel(-1); };
  const count = settingsMode ? hits.length + (q.trim() ? 1 : 0) : sugs.length;
  const label = settingsMode ? "Search settings" : "Search your documents";
  return (
    <form className={`search${inSettings ? " scoped" : ""}`} role="search" data-scope={scope} onSubmit={(e) => {
      e.preventDefault();
      if (!settingsMode) { go(sel >= 0 ? sugs[sel] : q); return; }
      if (sel === hits.length || (!hits.length && q.trim())) { go(q); return; }
      const h = hits[sel >= 0 ? sel : 0];
      if (h) openHit(h);
    }}>
      <Icon name="search" className="lead" size={18} />
      <label className="sr-only" htmlFor="global-search">{label}</label>
      <input id="global-search" type="search" placeholder={settingsMode ? "Search settings…" : "Search your documents"} value={q} autoComplete="off"
        role="combobox" aria-expanded={open && count > 0} aria-controls="search-suggest" aria-autocomplete="list"
        onChange={(e) => { setQ(e.target.value); setSel(-1); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(count - 1, s + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(-1, s - 1)); }
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Tab" && !e.shiftKey && inSettings && q.trim() && open) { e.preventDefault(); toggle(); }
        }} />
      {inSettings && (
        <button type="button" className="search-scope" aria-label={`Searching ${scope}. Switch to ${settingsMode ? "documents" : "settings"}`} onClick={toggle}>
          <Icon name={settingsMode ? "settings" : "file"} size={14} /> {settingsMode ? "Settings" : "Documents"}
        </button>
      )}
      {open && settingsMode && q.trim() && (
        <div className="suggest settings-suggest" id="search-suggest" role="listbox" aria-label="Settings results">
          <div className="suggest-head">Settings</div>
          {hits.length === 0 && <div className="suggest-empty small muted">No setting matches “{q}”.</div>}
          {hits.map((h, i) => (
            <button type="button" role="option" aria-selected={i === sel} key={`${h.href}|${h.title}`} onMouseDown={() => openHit(h)}>
              <span className="sr-title">{h.title}</span><span className="sr-path">{h.path}</span>{h.desc && <span className="sr-desc">{h.desc}</span>}
            </button>
          ))}
          <button type="button" role="option" aria-selected={sel === hits.length} className="sr-switch" onMouseDown={() => go(q)}>
            <Icon name="search" size={14} /> Search documents for “{q}” instead <span className="muted small">(Tab switches)</span>
          </button>
        </div>
      )}
      {open && !settingsMode && sugs.length > 0 && (
        <div className="suggest" id="search-suggest" role="listbox">
          {sugs.map((s, i) => (
            <button type="button" role="option" aria-selected={i === sel} key={s} onMouseDown={() => go(s)}>{s}</button>
          ))}
        </div>
      )}
    </form>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const { session, offline, refresh } = useSession();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [views, setViews] = useState<{ id: number; name: string; query: any; show_in_sidebar: boolean; count: number }[]>([]);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const user = session?.user;
  const ai = useAiStatus();

  useEffect(() => setOpen(false), [loc.pathname]);
  // Menu redesign: Personal | Admin Settings. The page decides the menu (an admin page shows Admin Settings); pages in
  // both menus (Help) keep the one last used. Each menu remembers its last page so switching back returns there.
  const roles = rolesOf(session);
  const showSwitch = hasAdminMenu(roles);
  const groups = visibleGroups(roles);
  const onAdminPage = isAdminPath(loc.pathname);
  const shared = loc.pathname === "/help" || loc.pathname.startsWith("/help/");
  const [mode, setMode] = useState<"personal" | "admin">(() => (store.get(MODE_KEY) === "admin" ? "admin" : "personal"));
  const side = !showSwitch ? "personal" : onAdminPage ? "admin" : shared ? mode : "personal";
  useEffect(() => {
    if (!showSwitch || shared) return;
    setMode(side);
    store.set(MODE_KEY, side);
    store.set(LAST_KEY[side], loc.pathname + loc.search);
  }, [side, showSwitch, shared, loc.pathname, loc.search]);
  const switchTo = (m: "personal" | "admin") => {
    if (m === side) return;
    setMode(m);
    store.set(MODE_KEY, m);
    const last = store.get(LAST_KEY[m]) || "";
    const path = last.split("?")[0];
    // a remembered page is reused only while it still belongs to that menu and this person may open it
    const ok = m === "admin" ? isAdminPath(path) && !!groupOf(path.split("/")[2], groups) : !!path && !isAdminPath(path);
    nav(ok ? last : m === "admin" ? tabHref(groups[0].tabs[0]) : "/");
  };
  const activeSection = onAdminPage ? loc.pathname.split("/")[2] : "";
  useEffect(() => {
    const h = (e: Event) => setUnread((e as CustomEvent).detail);
    window.addEventListener("pd-notifications", h);
    return () => window.removeEventListener("pd-notifications", h);
  }, []);
  useEffect(() => {
    if (offline) return;
    api<{ views: any[] }>("views").then((r) => setViews(r.views.filter((v) => v.show_in_sidebar))).catch(() => undefined);
  }, [loc.pathname, offline]);

  useEffect(() => (user ? startAutoSync(user.id) : undefined), [user?.id]);
  useAutoLock(!!user); // protected folders lock again when the app goes to the background (sign-out ends them too)

  const signOut = async () => {
    if (user) await onSignOut(user.id);
    await api("auth/logout", { method: "POST" }).catch(() => undefined);
    await refresh();
    nav("/login");
  };

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Main navigation">
        <Link to="/" className="brand"><img src="/icon.svg" alt="" width={30} height={30} className="brand-mark" /> {session?.app_name || "Personal Documents Management System"}</Link>
        {showSwitch && (
          <div className="menu-switch" role="group" aria-label="Menu">
            <button type="button" aria-pressed={side === "personal"} onClick={() => switchTo("personal")}>Personal</button>
            <button type="button" aria-pressed={side === "admin"} onClick={() => switchTo("admin")}>Admin Settings</button>
          </div>
        )}
        {side === "admin" ? (
          <nav className="nav" aria-label="Admin Settings">
            <div className="side-section">Administration</div>
            {groups.map((g) => {
              const on = g.tabs.some((t) => t.section === activeSection);
              return (
                <Link key={g.id} to={tabHref(g.tabs[0])} className={on ? "active" : ""} aria-current={on ? "page" : undefined}>
                  <Icon name={g.icon} /> {g.label}
                </Link>
              );
            })}
            <div className="side-section">Help</div>
            <NavLink to="/help" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="help" /> Help &amp; Guides</NavLink>
          </nav>
        ) : (
          <nav className="nav" aria-label="Personal">
            {NAV.filter(([p]) => p !== "/archive" || user?.is_main_admin).map(([path, icon, label]) => (
              <NavLink key={path} to={path} end={path === "/"} className={({ isActive }) => (isActive ? "active" : "")}>
                <Icon name={icon} /> {label}
                {path === "/notifications" && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread}</span>}
              </NavLink>
            ))}
            {ai?.assistant && <NavLink to="/assistant" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="sparkle" /> Ask AI</NavLink>}
            {views.length > 0 && <div className="side-section">Saved views</div>}
            {views.map((v) => (
              <NavLink key={v.id} to={`/search?${new URLSearchParams(v.query).toString()}&view=${v.id}`}>
                <Icon name="list" size={18} /> {v.name} <span className="muted small" style={{ marginLeft: "auto" }}>{v.count}</span>
              </NavLink>
            ))}
            <div className="side-section">Account</div>
            <NavLink to="/settings/account" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="settings" /> My account</NavLink>
            <div className="side-section">Help</div>
            <NavLink to="/help" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="help" /> Help &amp; Guides</NavLink>
          </nav>
        )}
        {user && (
          <div className="side-user">
            <Avatar user={user as any} />
            <div className="grow">
              <div style={{ fontWeight: 650 }}>{user.display_name}</div>
              <div className="muted small">{user.is_main_admin ? "Main administrator" : user.role_label || "Family member"}</div>
            </div>
            <button className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
          </div>
        )}
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="menu" /></button>
          <SearchBox />
          <div className="row" style={{ marginLeft: "auto", gap: "0.4rem" }}>
            <Link to="/notifications" className="icon-btn" style={{ position: "relative" }} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
              <Icon name="bell" />
              {unread > 0 && <span className="dot" />}
            </Link>
            <div style={{ position: "relative" }}>
              <button className="icon-btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} aria-label="Account menu">
                <Avatar user={user as any} size="sm" />
              </button>
              {menu && (
                <div className="suggest" role="menu" style={{ right: 0, left: "auto", minWidth: 200 }} onMouseLeave={() => setMenu(false)}>
                  <button role="menuitem" onClick={() => { setMenu(false); nav("/settings/account"); }}>My profile</button>
                  <button role="menuitem" onClick={() => { setMenu(false); nav("/settings/account?tab=appearance"); }}>Appearance</button>
                  <button role="menuitem" onClick={() => { setMenu(false); nav("/help"); }}>Help</button>
                  <button role="menuitem" onClick={signOut}>Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        {offline && <div className="alert warn" style={{ margin: "0.8rem 1.4rem 0" }}>You are offline. Only files you saved for offline use on this device are available.</div>}
        <main className="content" id="main">{user && !offline && <NotificationBanners userId={user.id} onUnread={setUnread} />}{user && !offline && <BiometricOffer />}{children}</main>
      </div>
      {open && <div className="modal-backdrop" style={{ zIndex: 50, background: "rgba(0,0,0,.25)" }} onClick={() => setOpen(false)} />}
      <AppLock />
    </div>
  );
}
