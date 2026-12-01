"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowRight, ArrowUpRight, ChevronDown, CircleCheck, Eye, Globe2,
  KeyRound, LockKeyhole, LogOut, MonitorSmartphone, ShieldCheck, ShieldX, Users,
} from "lucide-react";
import PasswordInput from "@/components/PasswordInput";
import type { AccessDevice, AccessEvent, AccessPassword } from "@/lib/server/access-db";

type Props = { passwords: AccessPassword[]; maxDevices: number; devices: AccessDevice[]; events: AccessEvent[] };
type Mutate = (endpoint: string, payload: Record<string, unknown>, success: string) => Promise<boolean>;

const EVENT_LABELS: Record<string, string> = {
  site_open: "Site visit", admin_open: "Owner page", site_login: "Visitor sign-in",
  admin_login: "Owner sign-in", site_password: "Password change", admin_password: "Owner password",
  limit: "Site limit", revoke: "Device revocation",
};

function timestamp(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? "Unknown" : `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function browserName(userAgent: string | null) {
  if (!userAgent) return "Not reported";
  const match = userAgent.match(/(?:Edg|OPR|Firefox|FxiOS|CriOS|Chrome|Version)\/[\d.]+/);
  if (!match) return "Other browser";
  const [brand, version] = match[0].split("/");
  const name = ({ Edg: "Edge", OPR: "Opera", FxiOS: "Firefox", CriOS: "Chrome", Version: "Safari" } as Record<string, string>)[brand] || brand;
  return `${name} ${version}`;
}

function systemName(userAgent: string | null) {
  if (!userAgent) return "Not reported";
  if (/Android/i.test(userAgent)) return "Android";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iOS / iPadOS";
  if (/Windows/i.test(userAgent)) return "Windows";
  if (/Mac OS X|Macintosh/i.test(userAgent)) return "macOS";
  if (/Linux/i.test(userAgent)) return "Linux";
  return "Other / unknown";
}

function Detail({ title, value, wide = false }: { title: string; value: string | number | null | undefined; wide?: boolean }) {
  return <div className={`owner-detail ${wide ? "owner-detail-wide" : ""}`}>
    <dt>{title}</dt><dd>{value === null || value === undefined || value === "" ? "Not available" : value}</dd>
  </div>;
}

function VisitDetails({ event }: { event: AccessEvent }) {
  const info = event.client_info;
  const location = [event.city, event.region, event.country].filter(Boolean).join(", ");
  return <div className="owner-visit-details">
    <p className="owner-details-note">Browser hints can be hidden or spoofed. The region is an approximate IP lookup, not GPS or proof of a person.</p>
    <dl className="owner-detail-grid">
      <Detail title="Visited at" value={timestamp(event.occurred_at)} />
      <Detail title="Page" value={event.path} />
      <Detail title="Browser slot ID" value={event.device_id || "No admitted browser"} wide />
      <Detail title="Result" value={event.outcome.replaceAll("_", " ")} />
      <Detail title="IP address" value={event.ip} />
      <Detail title="Approximate location" value={location} />
      <Detail title="Browser" value={browserName(event.user_agent)} />
      <Detail title="Operating system" value={systemName(event.user_agent)} />
      <Detail title="Device type (estimated)" value={event.user_agent ? /Mobile|Android|iPhone|iPad/i.test(event.user_agent) ? "Mobile / tablet" : "Desktop / other" : null} />
      <Detail title="Browser language" value={info?.language} />
      <Detail title="Accept-Language header" value={event.accept_language} />
      <Detail title="Browser timezone" value={info?.timezone} />
      <Detail title="IP-based timezone" value={event.geo_timezone} />
      <Detail title="Screen size" value={info?.screenWidth !== undefined && info?.screenHeight !== undefined ? `${info.screenWidth} × ${info.screenHeight} px` : null} />
      <Detail title="Viewport size" value={info?.viewportWidth !== undefined && info?.viewportHeight !== undefined ? `${info.viewportWidth} × ${info.viewportHeight} px` : null} />
      <Detail title="Pixel ratio" value={info?.pixelRatio} />
      <Detail title="Touch points" value={info?.touchPoints} />
      <Detail title="Browser platform hint" value={info?.platform} />
      <Detail title="Color scheme" value={info?.colorScheme} />
      <Detail title="Referrer origin" value={event.referrer_origin} wide />
      <Detail title="Browser-reported user agent" value={event.user_agent} wide />
    </dl>
    {!event.user_agent && !info && <p className="owner-details-note">This event was recorded before detailed visit logging was added, or was written directly by the database.</p>}
  </div>;
}

function PasswordEntry({ password, used, busy, mutate }: {
  password: AccessPassword; used: number; busy: boolean; mutate: Mutate;
}) {
  const [unlimited, setUnlimited] = useState(password.max_devices === null);
  const [draft, setDraft] = useState(String(password.max_devices ?? 1));
  const [error, setError] = useState("");
  useEffect(() => {
    setUnlimited(password.max_devices === null);
    setDraft(String(password.max_devices ?? 1));
  }, [password.max_devices]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(draft);
    if (!unlimited && (!draft.trim() || !Number.isInteger(value) || value < 0 || value > 1000)) {
      setError("Choose 0–1000 browser slots or unlimited."); return;
    }
    setError("");
    await mutate("/api/admin/passwords/limit", { id: password.id, limit: unlimited ? null : value },
      `Updated ${password.label}. No browsers were logged out.`);
  }

  async function revokePassword() {
    if (!window.confirm(`Revoke “${password.label}” for new sign-ins? Devices already using it will stay signed in until you revoke those devices separately.`)) return;
    await mutate("/api/admin/passwords/disable", { id: password.id },
      `Password revoked. ${used} existing device${used === 1 ? "" : "s"} kept access.`);
  }

  return <article className={`owner-password-row ${password.disabled_at ? "owner-password-row-disabled" : ""}`}>
    <div className="owner-password-row-head">
      <div className="owner-password-identity"><span className="owner-row-icon"><KeyRound size={19} /></span>
        <div><strong>{password.label}</strong><small>Added {timestamp(password.created_at)} · Saved passwords cannot be shown again</small></div>
      </div>
      <span className={`owner-pill ${password.disabled_at ? "owner-pill-off" : "owner-pill-on"}`}>
        {password.disabled_at ? "Revoked for new sign-ins" : "Accepting sign-ins"}</span>
    </div>
    <p className="owner-password-count"><strong>{used}</strong> device{used === 1 ? "" : "s"} using this password · {password.max_devices ?? "Unlimited"} allowed</p>
    {password.disabled_at ? <p className="owner-hint">Revoke date: {timestamp(password.disabled_at)}. Those {used} device{used === 1 ? "" : "s"} stay signed in until revoked individually.</p>
      : <div className="owner-password-actions">
        <form onSubmit={save} className="owner-password-limit-form">
          <label htmlFor={`slot-type-${password.id}`}>Slots for this password</label>
          <select id={`slot-type-${password.id}`} value={unlimited ? "unlimited" : "number"}
            onChange={event => setUnlimited(event.target.value === "unlimited")} disabled={busy}>
            <option value="unlimited">Unlimited</option><option value="number">Set a number</option>
          </select>
          {!unlimited && <input id={`limit-${password.id}`} aria-label={`Browser limit for ${password.label}`}
            type="number" min={0} max={1000} step={1} required disabled={busy} value={draft}
            onChange={event => setDraft(event.target.value)} />}
          <button className="owner-button owner-button-quiet" type="submit" disabled={busy}>Save limit</button>
          {error && <span role="alert" className="owner-inline-error">{error}</span>}
        </form>
        <div className="owner-revoke-action"><button className="owner-danger" type="button" disabled={busy} onClick={revokePassword}>
          <ShieldX size={16} /> Revoke password</button>
          <small>Stops new sign-ins. Does not log out devices.</small></div>
      </div>}
  </article>;
}

function DeviceEntry({ device, label, preview, busy, revoke }: {
  device: AccessDevice; label: string; preview?: AccessEvent; busy: boolean; revoke: (id: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [visits, setVisits] = useState<AccessEvent[] | null>(null);
  const [error, setError] = useState("");

  async function loadVisits() {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/admin/device-details?id=${encodeURIComponent(device.id)}`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json() as { events?: AccessEvent[]; error?: string };
      if (!response.ok) throw new Error(result.error || "Details unavailable.");
      setVisits(result.events || []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Details unavailable."); }
    finally { setLoading(false); }
  }

  function viewMore() {
    setOpen(!open);
    if (!open && !visits) void loadVisits();
  }

  const detail = visits?.find(event => event.user_agent || event.client_info) || visits?.[0] || preview;
  return <article className="owner-device-row">
    <div className="owner-device-top">
      <div className="owner-device-identity"><span className="owner-row-icon owner-device-icon"><MonitorSmartphone size={20} /></span>
        <div><strong>Browser {device.id.slice(0, 8)}</strong><small>Entered with {label} · First seen {timestamp(device.created_at)}</small></div></div>
      <span className="owner-pill owner-pill-on">Signed in</span>
    </div>
    <div className="owner-device-bottom"><div className="owner-device-facts"><span>Last activity <strong>{timestamp(device.last_seen_at)}</strong></span>
      <span>Recent IP <strong>{preview?.ip || "Not in recent log"}</strong></span></div>
      <div className="owner-device-buttons"><button className="owner-button owner-button-quiet" type="button" onClick={viewMore}
        aria-expanded={open} aria-controls={`device-details-${device.id}`}><Eye size={16} /> {open ? "Hide details" : "View more"}</button>
        <button className="owner-danger" type="button" disabled={busy} onClick={() => void revoke(device.id)}><ShieldX size={16} /> Revoke device</button></div>
    </div>
    <p className="owner-device-note">Revoke device logs out this browser. It does not revoke its password or other devices.</p>
    {open && <div id={`device-details-${device.id}`} className="owner-device-expanded">
      {loading ? <p className="owner-empty">Loading visit details…</p> : error ? <p role="alert" className="owner-inline-error">{error} <button type="button" onClick={() => void loadVisits()}>Try again</button></p>
        : <><h3>Most recent recorded details</h3>{detail ? <VisitDetails event={detail} />
          : <p className="owner-empty">No visit details yet. Earlier visits cannot be reconstructed.</p>}
          {!!visits?.length && <div className="owner-device-history"><h3>Recent visits for this browser <span>(latest 30, within 90 days)</span></h3>
            {visits.map(event => <details key={event.id} className="owner-history-item"><summary>
              <span>{timestamp(event.occurred_at)} · {EVENT_LABELS[event.kind] || event.kind} · {event.path}</span><ChevronDown size={16} />
            </summary><VisitDetails event={event} /></details>)}</div>}</>}
    </div>}
  </article>;
}

export default function AdminPanel({ passwords, maxDevices, devices, events }: Props) {
  const router = useRouter();
  const [newLabel, setNewLabel] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newLimit, setNewLimit] = useState("1");
  const [newUnlimited, setNewUnlimited] = useState(true);
  const [adminCurrent, setAdminCurrent] = useState("");
  const [adminNext, setAdminNext] = useState("");
  const [limit, setLimit] = useState(String(maxDevices));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [activityFilter, setActivityFilter] = useState<"visitor" | "all">("visitor");
  const activePasswords = passwords.filter(password => !password.disabled_at);
  const available = Math.max(0, maxDevices - devices.length);
  const full = available === 0;
  useEffect(() => setLimit(String(maxDevices)), [maxDevices]);
  const slotsByPassword = useMemo(() => {
    const counts = new Map<string, number>();
    for (const device of devices) if (device.password_id) counts.set(device.password_id, (counts.get(device.password_id) || 0) + 1);
    return counts;
  }, [devices]);
  const labels = useMemo(() => new Map(passwords.map(password => [password.id, password.label])), [passwords]);
  const latestByDevice = useMemo(() => {
    const map = new Map<string, AccessEvent>();
    for (const event of events) if (event.device_id && !map.has(event.device_id)) map.set(event.device_id, event);
    return map;
  }, [events]);
  const shownEvents = activityFilter === "visitor" ? events.filter(event => event.kind.startsWith("site_")) : events;

  async function mutate(endpoint: string, payload: Record<string, unknown>, success: string) {
    setBusy(true); setNotice(""); setFailed(false);
    try {
      const response = await fetch(endpoint, {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) { setFailed(true); setNotice(result.error || "Update failed."); return false; }
      setNotice(success); router.refresh(); return true;
    } catch {
      setFailed(true); setNotice("Couldn't connect. Please try again."); return false;
    } finally { setBusy(false); }
  }

  async function addPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newPassword.trim()) { setFailed(true); setNotice("Enter a password first."); return; }
    const value = Number(newLimit);
    if (!newUnlimited && (!newLimit.trim() || !Number.isInteger(value) || value < 0 || value > 1000)) {
      setFailed(true); setNotice("Choose 0–1000 browser slots or unlimited."); return;
    }
    const success = full
      ? "Password saved. The site is still full: raise the site-wide cap or revoke a device before another browser can sign in."
      : "Password saved. No existing browser was logged out.";
    if (await mutate("/api/admin/passwords", {
      label: newLabel, password: newPassword, limit: newUnlimited ? null : value,
    }, success)) { setNewLabel(""); setNewPassword(""); setNewLimit("1"); setNewUnlimited(true); }
  }

  async function saveAdminPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await mutate("/api/admin/password", { currentPassword: adminCurrent, newPassword: adminNext }, "Owner password updated.")) {
      setAdminCurrent(""); setAdminNext("");
    }
  }

  async function saveLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(limit);
    if (!limit.trim() || !Number.isInteger(value) || value < 0 || value > 1000) {
      setFailed(true); setNotice("Choose a whole number from 0 to 1000."); return;
    }
    await mutate("/api/admin/limit", { limit: value }, "Site-wide cap updated. Existing devices kept access.");
  }

  async function revoke(id: string) {
    if (!window.confirm("Revoke this device? Its browser will be logged out on its next request. Other browsers and the password stay active.")) return;
    await mutate("/api/admin/revoke", { id }, "Device revoked. Its browser will be logged out on its next request.");
  }

  async function signOut() {
    if (await mutate("/api/auth/admin/logout", {}, "Signed out.")) window.location.replace("/admin/login");
  }

  return <main className="owner-shell">
    <header className="owner-header"><div className="owner-header-inner">
      <a href="/admin" className="owner-brand"><span className="owner-brand-icon"><ShieldCheck size={19} /></span>
        <span>PRANKBUX <small>OWNER CONTROL</small></span></a>
      <nav className="owner-header-actions" aria-label="Owner navigation"><a href="#passwords">Passwords</a><a href="#devices">Devices</a><a href="#activity">Activity</a>
        <a href="/" className="owner-visit-site">View site <ArrowUpRight size={14} /></a>
        <button onClick={signOut} disabled={busy} type="button" className="owner-sign-out"><LogOut size={16} /> Sign out</button></nav>
    </div></header>
    <div className="owner-hero"><div className="owner-container owner-hero-inner"><div className="owner-heading">
      <span className="owner-eyebrow"><span /> PRIVATE CONTROL ROOM</span><h1>Keep access simple.</h1>
      <p>Create passwords, see who has a <em>browser slot</em>, and decide exactly what to revoke. A slot is a browser cookie—not a verified person.</p>
    </div><div className="owner-hero-mark" aria-hidden="true"><ShieldCheck size={96} strokeWidth={1} /></div></div></div>
    <div className="owner-container owner-content">
      {notice && <div role={failed ? "alert" : "status"} className={`owner-notice ${failed ? "owner-notice-error" : ""}`}>
        {failed ? <ShieldX size={19} /> : <CircleCheck size={19} />}<span>{notice}</span></div>}
      <div className="owner-summary" aria-label="Current access capacity">
        <div className="owner-stat"><div className="owner-stat-label"><MonitorSmartphone size={17} /> SITE-WIDE SLOTS</div>
          <strong>{devices.length} <span>/ {maxDevices}</span></strong><small>Browsers currently signed in</small></div>
        <div className={`owner-stat ${full ? "owner-stat-warning" : ""}`}><div className="owner-stat-label"><Globe2 size={17} /> FREE SLOTS</div>
          <strong>{available}</strong><small>{full ? "New browsers cannot enter" : "Available for any password"}</small></div>
        <div className="owner-stat"><div className="owner-stat-label"><KeyRound size={17} /> ACTIVE PASSWORDS</div>
          <strong>{activePasswords.length}</strong><small>Can admit new browsers if slots are free</small></div>
      </div>
      {full && <div className="owner-cap-alert" role="status"><span className="owner-alert-icon"><LockKeyhole size={19} /></span><div>
        <strong>Your site-wide browser cap is full.</strong><p>Adding a password does <b>not</b> add space for another browser. Increase the cap or revoke a device to let a new browser sign in.</p></div>
        <a href="#site-cap">Change cap <ArrowRight size={16} /></a></div>}
      {!activePasswords.length && <div className="owner-cap-alert owner-empty-alert"><KeyRound size={19} /><p>No passwords are enabled for new sign-ins. Create one below; admitted devices remain signed in.</p></div>}

      <div className="owner-settings">
        <section className="owner-card owner-create" id="create"><div className="owner-section-title"><span className="owner-section-icon"><KeyRound size={22} /></span>
          <div><span className="owner-section-kicker">01 · CREATE</span><h2>Create a visitor password</h2><p>Type it once. Your existing passwords and devices stay as they are.</p></div></div>
          <form onSubmit={addPassword} className="owner-form">
            <label htmlFor="site-new">Password</label>
            <PasswordInput id="site-new" revealLabel="visitor password" autoComplete="new-password" required maxLength={128}
              value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="Type a new password" />
            <p className="owner-hint owner-password-hint">Use View to check what you typed. After saving, it can&apos;t be shown again. Longer is safer; no length minimum.</p>
            <label htmlFor="site-label">Name <span className="owner-optional">optional, only you see this</span></label>
            <input id="site-label" type="text" autoComplete="off" maxLength={40}
              value={newLabel} onChange={event => setNewLabel(event.target.value)} placeholder="e.g. Friends (or leave blank)" />
            <fieldset className="owner-fieldset"><legend>How many browsers can use this password?</legend>
              <label><input type="radio" name="new-slots" checked={newUnlimited} onChange={() => setNewUnlimited(true)} /> Unlimited</label>
              <label><input type="radio" name="new-slots" checked={!newUnlimited} onChange={() => setNewUnlimited(false)} /> Set a number</label>
              {!newUnlimited && <input aria-label="New password browser limit" type="number" min={0} max={1000} step={1} required
                value={newLimit} onChange={event => setNewLimit(event.target.value)} />}
            </fieldset>
            <p className="owner-hint">Every password still follows the separate site-wide cap. Never use your Roblox or owner password here.</p>
            <button className="owner-button owner-create-button" type="submit" disabled={busy}><KeyRound size={18} /> Create password <ArrowRight size={17} /></button>
          </form>
        </section>
        <section className="owner-card owner-cap-card" id="site-cap"><div className="owner-section-title"><span className="owner-section-icon owner-section-icon-soft"><Users size={22} /></span>
          <div><span className="owner-section-kicker">02 · CAPACITY</span><h2>Site-wide browser slots</h2><p>One shared cap across <em>every</em> visitor password.</p></div></div>
          <div className="owner-cap-display"><strong>{devices.length} of {maxDevices}</strong><span>slots used</span>
            <div className="owner-cap-track" role="progressbar" aria-label="Used browser slots" aria-valuenow={devices.length} aria-valuemin={0} aria-valuemax={Math.max(maxDevices, devices.length, 1)}>
              <div style={{ width: `${maxDevices ? Math.min(100, devices.length / maxDevices * 100) : 100}%` }} /></div></div>
          <form onSubmit={saveLimit} className="owner-form owner-cap-form">
            <label htmlFor="site-limit">Maximum browsers for the whole site</label>
            <div className="owner-inline"><input id="site-limit" type="number" min={0} max={1000} step={1} required
              value={limit} onChange={event => setLimit(event.target.value)} />
              <button className="owner-button" type="submit" disabled={busy}>Save cap</button></div>
          </form>
          <div className="owner-cap-example"><CircleCheck size={18} /><p>With {devices.length} signed in, set the cap to at least <strong>{devices.length + 1}</strong> for one more browser—even if its password is unlimited.</p></div>
          <p className="owner-hint">Lowering this number does not log anyone out. Only <b>Revoke device</b> removes an existing browser.</p>
        </section>
      </div>

      <section className="owner-card owner-wide" id="passwords"><div className="owner-section-title"><span className="owner-section-icon"><KeyRound size={22} /></span>
        <div><span className="owner-section-kicker">03 · MANAGE PASSWORDS</span><h2>Visitor passwords</h2>
          <p>Revoke a password to stop <strong>new sign-ins only</strong>. Already admitted devices keep access.</p></div></div>
        {passwords.length ? <div className="owner-password-list">{passwords.map(password => <PasswordEntry key={password.id}
          password={password} used={slotsByPassword.get(password.id) || 0} busy={busy} mutate={mutate} />)}</div>
          : <p className="owner-empty">No visitor passwords yet. Use the form above to create one.</p>}
      </section>

      <section className="owner-card owner-wide" id="devices"><div className="owner-section-title"><span className="owner-section-icon owner-section-icon-soft"><MonitorSmartphone size={22} /></span>
        <div><span className="owner-section-kicker">04 · MANAGE DEVICES</span><h2>Signed-in browsers</h2>
          <p>Revoke a device to <strong>log out that browser</strong>. It can sign in again if a password and free slot are available.</p></div></div>
        {devices.length ? <div className="owner-device-list">{devices.map(device => <DeviceEntry key={device.id} device={device}
          label={device.password_id ? labels.get(device.password_id) || "Previous password" : "Previous password"}
          preview={latestByDevice.get(device.id)} busy={busy} revoke={revoke} />)}</div>
          : <p className="owner-empty">No browsers have an active slot.</p>}
      </section>

      <section className="owner-card owner-wide" id="activity"><div className="owner-section-title owner-activity-heading"><span className="owner-section-icon"><Activity size={22} /></span>
        <div><span className="owner-section-kicker">05 · VISITOR ACTIVITY</span><h2>Recent visits & sign-ins</h2>
          <p>Open View more to see available visit details. Latest 100 records from the past 90 days.</p></div>
        <div className="owner-filter" role="group" aria-label="Activity filter"><button type="button" aria-pressed={activityFilter === "visitor"}
          onClick={() => setActivityFilter("visitor")}>Visitors</button><button type="button" aria-pressed={activityFilter === "all"}
          onClick={() => setActivityFilter("all")}>All events</button></div></div>
        {shownEvents.length ? <div className="owner-activity-list">{shownEvents.map(event => <details key={event.id} className="owner-activity-item">
          <summary><span className="owner-activity-symbol"><Globe2 size={17} /></span><span className="owner-activity-main">
            <strong>{EVENT_LABELS[event.kind] || event.kind} <span className={`owner-activity-result ${event.outcome === "allowed" || event.outcome === "login_success" ? "owner-activity-success" : ""}`}>{event.outcome.replaceAll("_", " ")}</span></strong>
            <small>{timestamp(event.occurred_at)} · {event.ip || "IP unavailable"} · {event.path}</small></span>
            <span className="owner-activity-expand">View more <ChevronDown size={16} /></span></summary>
          <VisitDetails event={event} /></details>)}</div> : <p className="owner-empty">No events in this view yet.</p>}
        <p className="owner-hint owner-ip-note">We record normal request and browser information for security and visit history. IPs, user agents and geolocation may be inaccurate, shared or spoofed. Older events cannot be filled in retroactively; logs are deleted after 90 days. No precise GPS, passwords or cookie tokens are collected here.</p>
      </section>

      <details className="owner-security"><summary><ShieldCheck size={21} /><span><strong>Owner account settings</strong><small>Change your separate owner password</small></span><ChevronDown size={18} /></summary>
        <form onSubmit={saveAdminPassword} className="owner-form owner-admin-form"><p className="owner-hint">Enter your current password and type the new one once. No length minimum, but a longer unique password protects this entire panel.</p>
          <label htmlFor="admin-current">Current owner password</label>
          <PasswordInput id="admin-current" revealLabel="current owner password" autoComplete="current-password" required maxLength={128}
            value={adminCurrent} onChange={event => setAdminCurrent(event.target.value)} />
          <label htmlFor="admin-next">New owner password</label>
          <PasswordInput id="admin-next" revealLabel="new owner password" autoComplete="new-password" required maxLength={128}
            value={adminNext} onChange={event => setAdminNext(event.target.value)} />
          <button className="owner-button" type="submit" disabled={busy}>Update owner password</button>
        </form></details>
      <footer className="owner-footer">PRANKBUX / PRIVATE ACCESS · Browser slots are not verified people.</footer>
    </div>
  </main>;
}
