"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, ArrowUpRight, KeyRound, LockKeyhole, LogOut, MonitorSmartphone, ShieldCheck, Users, XCircle } from "lucide-react";
import type { AccessDevice, AccessEvent, AccessPassword } from "@/lib/server/access-db";

type Props = { passwords: AccessPassword[]; maxDevices: number; devices: AccessDevice[]; events: AccessEvent[] };
type Mutate = (endpoint: string, payload: Record<string, unknown>, success: string) => Promise<boolean>;

const EVENT_LABELS: Record<string, string> = {
  site_open: "Site opened", admin_open: "Admin opened", site_login: "Site sign-in",
  admin_login: "Admin sign-in", site_password: "Visitor password", admin_password: "Admin password",
  limit: "Site-wide limit", revoke: "Browser revoked",
};

function timestamp(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? "Unknown" : `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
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
      setError("Choose a whole number from 0 to 1000, or select unlimited."); return;
    }
    setError("");
    await mutate("/api/admin/passwords/limit", { id: password.id, limit: unlimited ? null : value },
      `Updated the browser limit for ${password.label}. Existing browsers stayed signed in.`);
  }

  async function disable() {
    if (!window.confirm(`Disable new sign-ins with “${password.label}”? Browsers already using it will stay signed in until you revoke them individually.`)) return;
    await mutate("/api/admin/passwords/disable", { id: password.id },
      `Disabled ${password.label} for new sign-ins. Existing browsers stayed signed in.`);
  }

  return <div className="owner-password-row">
    <div className="owner-password-row-head">
      <div><strong>{password.label}</strong><small>Created {timestamp(password.created_at)}</small></div>
      <span className="owner-password-count">{used} / {password.max_devices ?? "Unlimited"} browsers</span>
    </div>
    {password.disabled_at ? <p className="owner-password-disabled">Disabled for new sign-ins on {timestamp(password.disabled_at)}. The {used} admitted browser{used === 1 ? "" : "s"} can still return.</p>
      : <div className="owner-password-actions">
        <form onSubmit={save} className="owner-password-limit-form">
          <label htmlFor={`limit-${password.id}`}>Browser limit</label>
          <input id={`limit-${password.id}`} type="number" min={0} max={1000} step={1} required={!unlimited} disabled={unlimited || busy}
            value={draft} onChange={event => setDraft(event.target.value)} />
          <label className="owner-checkbox"><input type="checkbox" checked={unlimited} disabled={busy}
            onChange={event => setUnlimited(event.target.checked)} /> Unlimited</label>
          <button className="owner-button owner-button-small" type="submit" disabled={busy}>Update</button>
        </form>
        <button className="owner-revoke" type="button" disabled={busy} onClick={disable}><XCircle size={15} /> Disable password</button>
        {error && <p role="alert" className="owner-inline-error">{error}</p>}
      </div>}
  </div>;
}

export default function AdminPanel({ passwords, maxDevices, devices, events }: Props) {
  const router = useRouter();
  const [newLabel, setNewLabel] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newConfirm, setNewConfirm] = useState("");
  const [newLimit, setNewLimit] = useState("1");
  const [newUnlimited, setNewUnlimited] = useState(false);
  const [adminCurrent, setAdminCurrent] = useState("");
  const [adminNext, setAdminNext] = useState("");
  const [adminConfirm, setAdminConfirm] = useState("");
  const [limit, setLimit] = useState(String(maxDevices));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const activePasswords = passwords.filter(password => !password.disabled_at);
  const slotsByPassword = useMemo(() => {
    const counts = new Map<string, number>();
    for (const device of devices) if (device.password_id) counts.set(device.password_id, (counts.get(device.password_id) || 0) + 1);
    return counts;
  }, [devices]);
  const labels = useMemo(() => new Map(passwords.map(password => [password.id, password.label])), [passwords]);
  const lastIp = useMemo(() => {
    const map = new Map<string, string>();
    for (const event of events) {
      if (event.device_id && event.ip && !map.has(event.device_id)) map.set(event.device_id, event.ip);
    }
    return map;
  }, [events]);

  async function mutate(endpoint: string, payload: Record<string, unknown>, success: string) {
    setBusy(true); setNotice(""); setFailed(false);
    try {
      const response = await fetch(endpoint, {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) { setFailed(true); setNotice(result.error || "Update failed."); return false; }
      setNotice(success);
      router.refresh();
      return true;
    } catch {
      setFailed(true); setNotice("Couldn't connect. Please try again.");
      return false;
    } finally { setBusy(false); }
  }

  async function addPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== newConfirm) { setFailed(true); setNotice("Visitor passwords do not match."); return; }
    const value = Number(newLimit);
    if (!newUnlimited && (!newLimit.trim() || !Number.isInteger(value) || value < 0 || value > 1000)) {
      setFailed(true); setNotice("Choose 0–1000 browser slots or unlimited."); return;
    }
    if (await mutate("/api/admin/passwords", {
      label: newLabel, password: newPassword, limit: newUnlimited ? null : value,
    }, "Visitor password added. No existing browser was logged out.")) {
      setNewLabel(""); setNewPassword(""); setNewConfirm(""); setNewLimit("1"); setNewUnlimited(false);
    }
  }

  async function saveAdminPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adminNext !== adminConfirm) { setFailed(true); setNotice("New admin passwords do not match."); return; }
    if (await mutate("/api/admin/password", { currentPassword: adminCurrent, newPassword: adminNext }, "Admin password updated.")) {
      setAdminCurrent(""); setAdminNext(""); setAdminConfirm("");
    }
  }

  async function saveLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(limit);
    if (!limit.trim() || !Number.isInteger(value) || value < 0 || value > 1000) {
      setFailed(true); setNotice("Choose a whole number from 0 to 1000."); return;
    }
    await mutate("/api/admin/limit", { limit: value },
      "Site-wide limit updated. Existing browsers stayed signed in.");
  }

  async function revoke(id: string) {
    if (!window.confirm("Revoke access for this browser now? It can sign in again if it knows an enabled password and a slot is available.")) return;
    await mutate("/api/admin/revoke", { id }, "Browser access revoked.");
  }

  async function signOut() {
    if (await mutate("/api/auth/admin/logout", {}, "Signed out.")) window.location.replace("/admin/login");
  }

  return <main className="owner-shell">
    <header className="owner-header">
      <div className="owner-header-inner">
        <a href="/admin" className="owner-brand"><span className="owner-brand-icon"><ShieldCheck size={20} /></span> Access control</a>
        <div className="owner-header-actions">
          <a href="/" className="owner-text-link">View site <ArrowUpRight size={16} /></a>
          <button onClick={signOut} disabled={busy} type="button" className="owner-text-link"><LogOut size={16} /> Sign out</button>
        </div>
      </div>
    </header>
    <div className="owner-container">
      <div className="owner-heading"><span className="owner-eyebrow">OWNER DASHBOARD</span>
        <h1>Keep access in your hands.</h1>
        <p>Make separate passwords for different groups, each with its own browser allowance. The site-wide cap also applies. One slot is a browser with a cookie, not a verified person or IP address.</p>
      </div>
      {notice && <div role={failed ? "alert" : "status"} className={`owner-notice ${failed ? "owner-notice-error" : ""}`}>{notice}</div>}
      <div className="owner-summary">
        <div className="owner-stat"><LockKeyhole size={19} /><span>ENABLED PASSWORDS</span><strong>{activePasswords.length}</strong></div>
        <div className="owner-stat"><Users size={19} /><span>SITE-WIDE BROWSER CAP</span><strong>{maxDevices}</strong></div>
        <div className="owner-stat"><MonitorSmartphone size={19} /><span>ACTIVE BROWSERS</span><strong>{devices.length}</strong></div>
      </div>
      {!activePasswords.length && <div className="owner-prompt"><KeyRound size={20} /><p><strong>New sign-ins are paused.</strong> Add a visitor password to admit new browsers. Existing browsers remain signed in until you revoke them individually.</p></div>}
      <div className="owner-settings">
        <section className="owner-card">
          <div className="owner-card-title"><KeyRound size={20} /><div><h2>Add visitor password</h2><p>Create a new password without replacing the others or logging out current browsers.</p></div></div>
          <form onSubmit={addPassword} className="owner-form">
            <label htmlFor="site-label">Label (only you can see it)</label>
            <input id="site-label" type="text" autoComplete="off" required maxLength={40}
              value={newLabel} onChange={event => setNewLabel(event.target.value)} placeholder="e.g. Friends" />
            <label htmlFor="site-new">New visitor password</label>
            <input id="site-new" type="password" autoComplete="new-password" required minLength={12} maxLength={128}
              value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="At least 12 characters" />
            <label htmlFor="site-confirm">Confirm visitor password</label>
            <input id="site-confirm" type="password" autoComplete="new-password" required maxLength={128}
              value={newConfirm} onChange={event => setNewConfirm(event.target.value)} placeholder="Repeat password" />
            <label htmlFor="site-new-limit">Maximum browsers with this password</label>
            <div className="owner-limit-choice">
              <input id="site-new-limit" type="number" min={0} max={1000} step={1} required={!newUnlimited} disabled={newUnlimited}
                value={newLimit} onChange={event => setNewLimit(event.target.value)} />
              <label className="owner-checkbox"><input type="checkbox" checked={newUnlimited}
                onChange={event => setNewUnlimited(event.target.checked)} /> Unlimited</label>
            </div>
            <p className="owner-hint">Unlimited for this password still follows the site-wide cap. Passwords are not displayed again after saving. Never use a Roblox password here.</p>
            <button className="owner-button" type="submit" disabled={busy}>Add visitor password</button>
          </form>
        </section>
        <section className="owner-card">
          <div className="owner-card-title"><Users size={20} /><div><h2>Site-wide browser cap</h2><p>This cap applies across every visitor password. The current setting is {maxDevices}.</p></div></div>
          <form onSubmit={saveLimit} className="owner-form">
            <label htmlFor="site-limit">Maximum active browser slots across all passwords</label>
            <div className="owner-inline"><input id="site-limit" type="number" min={0} max={1000} step={1} required
              value={limit} onChange={event => setLimit(event.target.value)} /><button className="owner-button" type="submit" disabled={busy}>Update cap</button></div>
            <p className="owner-hint">The existing cap is preserved when you add passwords. Setting 0 or lowering it pauses new sign-ins once the cap is full; already admitted browsers stay signed in. Revoke browser slots yourself if you want to remove them.</p>
          </form>
        </section>
      </div>
      <section className="owner-card owner-wide">
        <div className="owner-card-title"><KeyRound size={20} /><div><h2>Visitor passwords</h2><p>Share a password with several people if you like. Each browser takes one slot; disabling a password only blocks new sign-ins.</p></div></div>
        {passwords.length ? <div className="owner-password-list">
          {passwords.map(password => <PasswordEntry key={password.id} password={password}
            used={slotsByPassword.get(password.id) || 0} busy={busy} mutate={mutate} />)}
        </div> : <p className="owner-empty">No visitor passwords yet. Add one above to unlock the site for new browsers.</p>}
      </section>
      <section className="owner-card owner-wide">
        <div className="owner-card-title"><MonitorSmartphone size={20} /><div><h2>Active browser slots</h2><p>Disabling a password does not remove browsers already admitted with it. Revoke individual slots here.</p></div></div>
        {devices.length ? <div className="owner-table-wrap"><table className="owner-table"><thead><tr><th>Browser</th><th>Password label</th><th>First access</th><th>Last activity</th><th>Recent IP</th><th></th></tr></thead>
          <tbody>{devices.map(device => <tr key={device.id}><td><code>{device.id.slice(0, 8)}</code></td>
            <td>{device.password_id ? labels.get(device.password_id) || "Previous password" : "Previous password"}</td>
            <td>{timestamp(device.created_at)}</td><td>{timestamp(device.last_seen_at)}</td>
            <td><code>{lastIp.get(device.id) || "Not in recent log"}</code></td>
            <td><button className="owner-revoke" type="button" disabled={busy} onClick={() => revoke(device.id)}><XCircle size={15} /> Revoke</button></td></tr>)}</tbody></table></div>
          : <p className="owner-empty">No browser has claimed a slot yet.</p>}
      </section>
      <section className="owner-card owner-wide">
        <div className="owner-card-title"><Activity size={20} /><div><h2>Recent IP activity</h2><p>Page opens and sign-in attempts, including failed attempts. Showing the latest 100 records from the past 90 days.</p></div></div>
        {events.length ? <div className="owner-table-wrap"><table className="owner-table"><thead><tr><th>Time</th><th>IP address</th><th>Activity</th><th>Result</th><th>Path</th></tr></thead>
          <tbody>{events.map(event => <tr key={event.id}><td>{timestamp(event.occurred_at)}</td><td><code>{event.ip || "Unavailable"}</code></td>
            <td>{EVENT_LABELS[event.kind] || event.kind}</td><td><span className={`owner-result ${event.outcome === "allowed" ? "owner-result-ok" : ""}`}>{event.outcome.replaceAll("_", " ")}</span></td>
            <td><code>{event.path}</code></td></tr>)}</tbody></table></div>
          : <p className="owner-empty">No activity recorded yet.</p>}
        <p className="owner-hint owner-ip-note">IP addresses come from the hosting proxy. They may be shared, change over time, or be unavailable; they do not prove who visited.</p>
      </section>
      <section className="owner-card owner-wide owner-admin-section">
        <div className="owner-card-title"><ShieldCheck size={20} /><div><h2>Change admin password</h2><p>Use a different, strong password from every visitor password.</p></div></div>
        <form onSubmit={saveAdminPassword} className="owner-form owner-admin-form">
          <label htmlFor="admin-current">Current admin password</label><input id="admin-current" type="password" autoComplete="current-password" required maxLength={128} value={adminCurrent} onChange={event => setAdminCurrent(event.target.value)} />
          <label htmlFor="admin-next">New admin password</label><input id="admin-next" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={adminNext} onChange={event => setAdminNext(event.target.value)} />
          <label htmlFor="admin-confirm">Confirm new password</label><input id="admin-confirm" type="password" autoComplete="new-password" required maxLength={128} value={adminConfirm} onChange={event => setAdminConfirm(event.target.value)} />
          <button className="owner-button" type="submit" disabled={busy}>Update admin password</button>
        </form>
      </section>
    </div>
  </main>;
}
