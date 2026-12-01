"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, ArrowUpRight, KeyRound, LockKeyhole, LogOut, MonitorSmartphone, ShieldCheck, Users, XCircle } from "lucide-react";
import type { AccessDevice, AccessEvent } from "@/lib/server/access-db";

type Props = { configured: boolean; maxDevices: number; devices: AccessDevice[]; events: AccessEvent[] };

const EVENT_LABELS: Record<string, string> = {
  site_open: "Site opened", admin_open: "Admin opened", site_login: "Site sign-in",
  admin_login: "Admin sign-in", site_password: "Site password", admin_password: "Admin password",
  limit: "Slot limit", revoke: "Browser revoked",
};

function timestamp(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? "Unknown" : `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export default function AdminPanel({ configured, maxDevices, devices, events }: Props) {
  const router = useRouter();
  const [sitePassword, setSitePassword] = useState("");
  const [siteConfirm, setSiteConfirm] = useState("");
  const [adminCurrent, setAdminCurrent] = useState("");
  const [adminNext, setAdminNext] = useState("");
  const [adminConfirm, setAdminConfirm] = useState("");
  const [limit, setLimit] = useState(String(maxDevices));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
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

  async function saveSitePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sitePassword !== siteConfirm) { setFailed(true); setNotice("Visitor passwords do not match."); return; }
    if (await mutate("/api/admin/site-password", { newPassword: sitePassword }, "Visitor password saved. All previous browser slots were revoked.")) {
      setSitePassword(""); setSiteConfirm("");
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
    if (!Number.isInteger(value) || value < 0 || value > 1000) {
      setFailed(true); setNotice("Choose a whole number from 0 to 1000."); return;
    }
    if (value < devices.length && !window.confirm(`Only ${value} existing browsers will keep access. The newest slots will be revoked. Continue?`)) return;
    await mutate("/api/admin/limit", { limit: value }, "Browser limit updated.");
  }

  async function revoke(id: string) {
    if (!window.confirm("Revoke access for this browser now? It will need the password and an available slot to return.")) return;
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
        <p>The main site is password-protected. A slot belongs to one browser with its cookie, not to a verified person or IP address.</p>
      </div>
      {notice && <div role={failed ? "alert" : "status"} className={`owner-notice ${failed ? "owner-notice-error" : ""}`}>{notice}</div>}
      <div className="owner-summary">
        <div className="owner-stat"><LockKeyhole size={19} /><span>VISITOR PASSWORD</span><strong>{configured ? "Active" : "Not set"}</strong></div>
        <div className="owner-stat"><Users size={19} /><span>BROWSER LIMIT</span><strong>{maxDevices}</strong></div>
        <div className="owner-stat"><MonitorSmartphone size={19} /><span>ACTIVE BROWSERS</span><strong>{devices.length}</strong></div>
      </div>
      {!configured && <div className="owner-prompt"><KeyRound size={20} /><p><strong>Visitors are locked out.</strong> Create a separate visitor password below to start allowing access.</p></div>}
      <div className="owner-settings">
        <section className="owner-card">
          <div className="owner-card-title"><KeyRound size={20} /><div><h2>Visitor password</h2><p>Choose the password you will share. Never use a Roblox password here.</p></div></div>
          <form onSubmit={saveSitePassword} className="owner-form">
            <label htmlFor="site-new">{configured ? "Replace visitor password" : "Create visitor password"}</label>
            <input id="site-new" type="password" autoComplete="new-password" required minLength={12} maxLength={128}
              value={sitePassword} onChange={e => setSitePassword(e.target.value)} placeholder="At least 12 characters" />
            <label htmlFor="site-confirm">Confirm visitor password</label>
            <input id="site-confirm" type="password" autoComplete="new-password" required maxLength={128}
              value={siteConfirm} onChange={e => setSiteConfirm(e.target.value)} placeholder="Repeat password" />
            <p className="owner-hint">Changing this password logs out every browser and frees all slots.</p>
            <button className="owner-button" type="submit" disabled={busy}>Save visitor password</button>
          </form>
        </section>
        <section className="owner-card">
          <div className="owner-card-title"><Users size={20} /><div><h2>Allowed browsers</h2><p>Returning to the same browser does not take another slot.</p></div></div>
          <form onSubmit={saveLimit} className="owner-form">
            <label htmlFor="site-limit">Maximum active browser slots</label>
            <div className="owner-inline"><input id="site-limit" type="number" min={0} max={1000} step={1} required
              value={limit} onChange={e => setLimit(e.target.value)} /><button className="owner-button" type="submit" disabled={busy}>Update limit</button></div>
            <p className="owner-hint">Set 0 to revoke everyone and pause access. Lowering the limit revokes the newest extra browsers.</p>
          </form>
        </section>
      </div>
      <section className="owner-card owner-wide">
        <div className="owner-card-title"><MonitorSmartphone size={20} /><div><h2>Active browser slots</h2><p>Only these browsers can return without entering the password.</p></div></div>
        {devices.length ? <div className="owner-table-wrap"><table className="owner-table"><thead><tr><th>Browser</th><th>First access</th><th>Last activity</th><th>Recent IP</th><th></th></tr></thead>
          <tbody>{devices.map(device => <tr key={device.id}><td><code>{device.id.slice(0, 8)}</code></td><td>{timestamp(device.created_at)}</td>
            <td>{timestamp(device.last_seen_at)}</td><td><code>{lastIp.get(device.id) || "Not in recent log"}</code></td>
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
        <div className="owner-card-title"><ShieldCheck size={20} /><div><h2>Change admin password</h2><p>Use a different, strong password from the visitor password.</p></div></div>
        <form onSubmit={saveAdminPassword} className="owner-form owner-admin-form">
          <label htmlFor="admin-current">Current admin password</label><input id="admin-current" type="password" autoComplete="current-password" required maxLength={128} value={adminCurrent} onChange={e => setAdminCurrent(e.target.value)} />
          <label htmlFor="admin-next">New admin password</label><input id="admin-next" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={adminNext} onChange={e => setAdminNext(e.target.value)} />
          <label htmlFor="admin-confirm">Confirm new password</label><input id="admin-confirm" type="password" autoComplete="new-password" required maxLength={128} value={adminConfirm} onChange={e => setAdminConfirm(e.target.value)} />
          <button className="owner-button" type="submit" disabled={busy}>Update admin password</button>
        </form>
      </section>
    </div>
  </main>;
}
