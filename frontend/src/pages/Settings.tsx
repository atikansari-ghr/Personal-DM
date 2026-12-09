import { Suspense, useEffect, useRef } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { Skeleton } from "../components/ui";
import { lazyPage } from "../lazy";
import { useSession } from "../session";
import { canOpen, groupOf, rolesOf, tabHref, visibleGroups } from "../adminMenu";

// Change Set X: Settings loads only the section being shown. Each section is its own file and asks the server only
// for its own data; sections already opened switch instantly (their files are loaded, their data is shown at once
// and refreshed in the background).
const AccountSettings = lazyPage(() => import("./settings/Account"));
const adminMod = () => import("./settings/Admin");
const ActivityPanel = lazyPage(() => adminMod().then((m) => ({ default: m.ActivityPanel })));
const AuthPanel = lazyPage(() => adminMod().then((m) => ({ default: m.AuthPanel })));
const ConnectionsPanel = lazyPage(() => adminMod().then((m) => ({ default: m.ConnectionsPanel })));
const DocumentsPanel = lazyPage(() => adminMod().then((m) => ({ default: m.DocumentsPanel })));
const NotificationsAdmin = lazyPage(() => adminMod().then((m) => ({ default: m.NotificationsAdmin })));
const ProcessingPanel = lazyPage(() => adminMod().then((m) => ({ default: m.ProcessingPanel })));
const FamilyPanel = lazyPage(() => import("./settings/Family"));
const LocalAIPanel = lazyPage(() => import("./settings/LocalAI"));
const OverviewAdminPanel = lazyPage(() => import("./settings/OverviewAdmin"));
const OfflineAdminPanel = lazyPage(() => import("./settings/OfflineAdmin"));
const securityMod = () => import("./settings/Security");
const LoginAuditPanel = lazyPage(() => securityMod().then((m) => ({ default: m.LoginAuditPanel })));
const TrafficPanel = lazyPage(() => securityMod().then((m) => ({ default: m.TrafficPanel })));
const SecurityCenter = lazyPage(() => import("./settings/SecurityCenter"));
const SettingsForm = lazyPage(() => import("../components/SettingsForm"));
const BackupPanel = lazyPage(() => import("./settings/Backup"));
const SigninAdmin = lazyPage(() => import("./settings/Signins").then((m) => ({ default: m.SigninAdmin })));
const PerformancePanel = lazyPage(() => import("./settings/Performance"));
const MaintenancePanel = lazyPage(() => import("./settings/Maintenance"));

export default function SettingsPage() {
  const { section } = useParams();
  const [params] = useSearchParams();
  const { session } = useSession();
  const roles = rolesOf(session);
  const { admin, secAdmin, delegate } = roles;
  // phones: keep the chosen sub-tab visible inside its scrolling bar
  const tabsRef = useRef<HTMLElement>(null);
  useEffect(() => { tabsRef.current?.querySelector<HTMLElement>(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [section, params]);
  // Change Set V: the former Storage & NAS page is now Backup & Recovery → Destinations (old links still arrive)
  if (section === "storage") return <Navigate to="/settings/backup?view=destinations" replace />;
  // /settings opens the first page of the person's menu: General for the main administrator, My account otherwise
  if (!section) return <Navigate to={admin ? "/settings/general" : "/settings/account"} replace />;
  const active = section;
  // Menu redesign: Admin Settings sections are listed in the sidebar; a group's sections are highlighted sub-tabs here
  const groups = visibleGroups(roles);
  const group = active === "account" ? undefined : groupOf(active, groups);
  if (active !== "account" && (!group || !canOpen(active, roles))) return <Navigate to="/settings/account" replace />;
  const view = params.get("view") || "";
  const tabView = active === "activity" && view !== "health" ? view : "";  // only Activity's views are sub-tabs
  const current = group?.tabs.find((t) => t.section === active && (t.view || "") === tabView) || group?.tabs.find((t) => t.section === active);
  return (
    <div>
      <div className="page-head"><div>
        <div className="eyebrow">{group ? "Admin Settings" : "Personal"}</div>
        <h1>{group ? group.label : "My account"}</h1>
        <p className="muted">{group ? (admin ? "Manage your family workspace" : "Administration you are allowed to manage") : "Your profile, sign-in and appearance"}</p>
      </div></div>
      {group && group.tabs.length > 1 && (
        <nav className="tabs" ref={tabsRef} aria-label={`${group.label} sections`}>
          {group.tabs.map((t) => {
            const on = t === current;
            return <Link key={t.label} to={tabHref(t)} className={on ? "active" : ""} aria-current={on ? "page" : undefined}>{t.label}</Link>;
          })}
        </nav>
      )}
      <Suspense fallback={<Skeleton />}>
      {active === "account" && <AccountSettings />}
      {active === "general" && admin && <SettingsForm section="general" title="General" />}
      {active === "family" && (admin || delegate || secAdmin) && <FamilyPanel />}
      {active === "documents" && admin && <DocumentsPanel />}
      {active === "processing" && admin && <ProcessingPanel />}
      {active === "notifications" && admin && <NotificationsAdmin />}
      {active === "connections" && admin && <ConnectionsPanel />}
      {active === "authentication" && admin && <AuthPanel />}
      {active === "backup" && admin && <BackupPanel />}
      {active === "security" && (admin || secAdmin) && <SecurityCenter />}
      {active === "activity" && admin && <ActivityViews view={view} />}
      {active === "ai" && admin && <LocalAIPanel />}
      {active === "offline" && admin && <OfflineAdminPanel />}
      {active === "overview" && admin && <OverviewAdminPanel />}
      {active === "performance" && (admin || secAdmin) && <PerformancePanel />}
      {active === "system" && (admin || secAdmin) && <MaintenancePanel />}
      </Suspense>
    </div>
  );
}

// Activity & Health: the views are sub-tabs of the group (Health & audit log, Login audit, Sign-in map, Traffic)
function ActivityViews({ view }: { view: string }) {
  return (
    <Suspense fallback={<Skeleton />}>
    {(view === "" || view === "health") && <ActivityPanel />}
    {view === "logins" && <LoginAuditPanel />}
    {view === "map" && <SigninAdmin />}
    {view === "traffic" && <TrafficPanel />}
    </Suspense>
  );
}
