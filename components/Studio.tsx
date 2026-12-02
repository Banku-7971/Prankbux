"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Backpack, Bell, Check, ChevronRight, Clock3,
  Gift, Home, Info, Menu, MessageSquareText, Newspaper, PersonStanding,
  LogOut, Repeat2, Search, Settings, SquarePen, Store, Upload, UserRound,
  Users, UsersRound, X,
} from "lucide-react";
import AccessCheck from "@/components/AccessCheck";
import PlayerAvatar from "@/components/PlayerAvatar";
import { normalizeUsername, safeAvatarUrl, USERNAME_PATTERN } from "@/lib/players";

type Player = {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  userId: number | null;
  verified: boolean;
};
type Stage = "recipient" | "amount" | "sending" | "sent";
type LookupStatus = "idle" | "loading" | "found" | "preview" | "not-found";
type DemoAmount = "unlimited" | `${number}`;
type SettingsDialog = "account" | "balance" | null;
type PlayerResult = { type: "found"; player: Player; avatarMissing: boolean } |
  { type: "not-found" } | { type: "invalid"; error: string } | { type: "unavailable" };

const STARTING_BALANCE = 184_500;
const RECENT_KEY = "send-studio-demo.recent";
const ACCOUNT_KEY = "send-studio-demo.account";
const BALANCE_KEY = "send-studio-demo.balance";
const PRESETS: DemoAmount[] = ["25", "50", "100", "200", "unlimited"];
const BALANCE_PRESETS = [10_000, 50_000, 184_500, 500_000];
// The screenshot's dollar figures are visual placeholders, never live prices or checkout links.
const PACKAGES = [
  { amount: "24000", previous: "22,500", bonus: "+ 1,500 more", price: "$212.46" },
  { amount: "11000", previous: "10,000", bonus: "+ 1,000 more", price: "$106.23" },
  { amount: "5250", previous: "4,500", bonus: "+ 750 more", price: "$53.12" },
  { amount: "3625", previous: "3,150", bonus: "+ 475 more", price: "$37.17" },
  { amount: "2000", previous: "1,700", bonus: "+ 300 more", price: "$21.25", featured: true },
  { amount: "1500", previous: "1,200", bonus: "+ 300 more", price: "$15.92" },
  { amount: "1000", previous: "800", bonus: "+ 200 more", price: "$10.62" },
  { amount: "500", previous: "400", bonus: "+ 100 more", price: "$5.31" },
] as const;
type Package = (typeof PACKAGES)[number];

function PackageRow({ item, onSelect }: { item: Package; onSelect: (amount: DemoAmount) => void }) {
  return <div className="demo-package-row">
    <div className="demo-package-amount"><RobuxIcon /><strong>{Number(item.amount).toLocaleString("en-US")}</strong>
      <span className="demo-package-previous"><RobuxIcon />{item.previous}</span></div>
    <span className="demo-package-bonus">{item.bonus}</span>
    <button type="button" className={`demo-package-button ${"featured" in item && item.featured ? "featured" : ""}`}
      onClick={() => onSelect(item.amount)}
      aria-label={`Open send flow for ${Number(item.amount).toLocaleString("en-US")} Robux; listed ${item.price}`}>
      {item.price}</button>
  </div>;
}

function formatAmount(amount: DemoAmount): string {
  return amount === "unlimited" ? "Unlimited" : Number(amount).toLocaleString("en-US");
}
function validAmount(amount: string): amount is DemoAmount {
  return amount === "unlimited" || (/^[1-9]\d{0,8}$/.test(amount) && Number(amount) <= 999_999_999);
}
function isStoredPlayer(value: unknown): value is Player {
  if (!value || typeof value !== "object") return false;
  const player = value as Partial<Player>;
  return typeof player.username === "string" && USERNAME_PATTERN.test(player.username) &&
    typeof player.displayName === "string" && player.displayName.length <= 40 &&
    (player.avatarUrl === null || (typeof player.avatarUrl === "string" && safeAvatarUrl(player.avatarUrl) === player.avatarUrl)) &&
    (player.userId === null || (typeof player.userId === "number" && Number.isSafeInteger(player.userId) && player.userId > 0)) &&
    typeof player.verified === "boolean";
}
function illustration(name: string): Player {
  return { username: name, displayName: name, avatarUrl: null, userId: null, verified: false };
}
function RobuxIcon({ className = "" }: { className?: string }) {
  // Uses the Robux vector asset in /public/robux.svg as a CSS mask.
  return <span className={`robux-icon ${className}`} aria-hidden="true" />;
}
function RobloxPlusIcon() {
  // Separate outlined spiral mark; this is intentionally not the Robux balance icon.
  return <svg className="demo-plus-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.4 17.3V7.2L12 2.8l7.6 4.4v9.6L12 21.2l-3.1-1.8" />
    <path d="M8.9 18V8.4h6.3v6.8h-3.4" />
  </svg>;
}
async function lookupPublicPlayer(clean: string, signal: AbortSignal): Promise<PlayerResult> {
  try {
    const response = await fetch("/api/players", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: clean }),
      signal,
    });
    const result = await response.json() as {
      username?: string; displayName?: string; userId?: number;
      avatarUrl?: string | null; error?: string;
    };
    if (response.ok && typeof result.username === "string" &&
      USERNAME_PATTERN.test(result.username) && Number.isSafeInteger(result.userId) && (result.userId || 0) > 0) {
      const avatarUrl = safeAvatarUrl(result.avatarUrl);
      return {
        type: "found",
        avatarMissing: !avatarUrl,
        player: {
          username: result.username,
          displayName: typeof result.displayName === "string" ? result.displayName.slice(0, 40) : result.username,
          userId: result.userId || null,
          avatarUrl,
          verified: true,
        },
      };
    }
    if (response.status === 404) return { type: "not-found" };
    if (response.status === 400) return { type: "invalid", error: result.error || "Check the username and try again." };
    return { type: "unavailable" };
  } catch {
    return { type: "unavailable" };
  }
}

export default function Studio() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [settingsDialog, setSettingsDialog] = useState<SettingsDialog>(null);
  const [stage, setStage] = useState<Stage>("recipient");
  const [username, setUsername] = useState("");
  const [player, setPlayer] = useState<Player | null>(null);
  const [lookupStatus, setLookupStatus] = useState<LookupStatus>("idle");
  const [lookupNotice, setLookupNotice] = useState("");
  const [amount, setAmount] = useState<string>("1500");
  const [balance, setBalance] = useState(STARTING_BALANCE);
  const [balanceDraft, setBalanceDraft] = useState(String(STARTING_BALANCE));
  const [account, setAccount] = useState<Player | null>(null);
  const [accountUsername, setAccountUsername] = useState("");
  const [accountResult, setAccountResult] = useState<Player | null>(null);
  const [accountStatus, setAccountStatus] = useState<LookupStatus>("idle");
  const [accountNotice, setAccountNotice] = useState("");
  const [recent, setRecent] = useState<Player[]>([]);
  const [infoOpen, setInfoOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [accessState, setAccessState] = useState<"active" | "checking" | "unavailable">("active");
  const [accessRetry, setAccessRetry] = useState(0);
  const [storageReady, setStorageReady] = useState(false);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const usernameInput = useRef<HTMLInputElement>(null);
  const accountInput = useRef<HTMLInputElement>(null);
  const balanceInput = useRef<HTMLInputElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const okayButton = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const lookupController = useRef<AbortController | null>(null);
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const savedRecent: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      if (Array.isArray(savedRecent)) setRecent(savedRecent.filter(isStoredPlayer).slice(0, 5));
      const savedAccount: unknown = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
      if (isStoredPlayer(savedAccount)) setAccount(savedAccount);
      const savedBalance = localStorage.getItem(BALANCE_KEY);
      if (savedBalance !== null && /^\d{1,9}$/.test(savedBalance) && Number(savedBalance) <= 999_999_999) {
        setBalance(Number(savedBalance));
      }
    } catch {
      // Browser storage is optional; the visual demo remains usable without it.
    }
    setStorageReady(true);
    return () => {
      lookupController.current?.abort();
      if (sendTimer.current) clearTimeout(sendTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    try { localStorage.setItem(BALANCE_KEY, String(balance)); } catch { /* Storage is optional. */ }
  }, [balance, storageReady]);

  useEffect(() => {
    // Only a definitive 401 means the cookie is missing or revoked. A 503,
    // unexpected response or network error cannot end the session: hide the
    // dashboard until access can be verified again, without clearing the cookie.
    let active = true;
    let pending = false;
    const checkAccess = async () => {
      if (!active || pending) return;
      pending = true;
      try {
        const response = await fetch("/api/auth/site/status", { credentials: "same-origin", cache: "no-store" });
        if (!active) return;
        if (response.status === 401) { window.location.replace("/login"); return; }
        if (response.status === 200 && (await response.json() as { ok?: boolean }).ok === true) {
          if (active) setAccessState("active");
        } else {
          setAccessState("unavailable");
        }
      } catch {
        if (active) setAccessState("unavailable");
      } finally { pending = false; }
    };
    void checkAccess();
    const onReturn = () => { if (document.visibilityState === "visible") void checkAccess(); };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) onReturn(); };
    const interval = window.setInterval(onReturn, 30_000);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [accessRetry]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMobileNavOpen(false); mobileMenuButton.current?.focus(); }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [mobileNavOpen]);

  useEffect(() => {
    if (!dialogOpen && !settingsDialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") { closeDialog(); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
        "button:not([disabled]), input:not([disabled])",
      ) || []);
      if (!focusable.length) { event.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current?.contains(document.activeElement)) {
        first.focus(); event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        last.focus(); event.preventDefault();
      } else if (!event.shiftKey && document.activeElement === last) {
        first.focus(); event.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeys);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", handleKeys); };
  }, [dialogOpen, settingsDialog]);

  useEffect(() => {
    if (!dialogOpen && !settingsDialog) return;
    const timer = window.setTimeout(() => {
      if (settingsDialog === "account") accountInput.current?.focus();
      else if (settingsDialog === "balance") balanceInput.current?.focus();
      else if (stage === "recipient") usernameInput.current?.focus();
      else if (stage === "amount") amountInput.current?.focus();
      else if (stage === "sent") okayButton.current?.focus();
      else dialogRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [dialogOpen, settingsDialog, stage]);

  async function logOut() {
    if (loggingOut) return;
    setLoggingOut(true); setLogoutError("");
    try {
      const response = await fetch("/api/auth/site/logout", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!response.ok) throw new Error("Visitor logout failed");
      lookupController.current?.abort();
      if (sendTimer.current) clearTimeout(sendTimer.current);
      try {
        // A shared browser should not show the previous visitor's demo profile
        // or recent usernames after the next person signs in.
        for (const key of [RECENT_KEY, ACCOUNT_KEY, BALANCE_KEY]) localStorage.removeItem(key);
        sessionStorage.removeItem("pb-last-visit-details");
      } catch { /* Storage can be disabled without affecting server logout. */ }
      window.location.replace("/login");
    } catch {
      setLogoutError("Couldn't log out. Please try again.");
      setLoggingOut(false);
    }
  }

  function scrollTo(id: string) { document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }
  function closeMobileNav() { setMobileNavOpen(false); mobileMenuButton.current?.focus(); }
  function rememberFocus() {
    if (dialogOpen || settingsDialog) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocus.current = mobileNavOpen && active?.closest("#demo-sidebar-navigation") ? mobileMenuButton.current : active;
  }
  function openDialog(preselected: DemoAmount = "1500") {
    rememberFocus(); setMobileNavOpen(false);
    lookupController.current?.abort();
    if (sendTimer.current) clearTimeout(sendTimer.current);
    setSettingsDialog(null);
    setUsername(""); setPlayer(null);
    setLookupStatus("idle"); setLookupNotice("");
    setAmount(preselected); setStage("recipient"); setDialogOpen(true);
  }
  function openSettings(which: Exclude<SettingsDialog, null>) {
    rememberFocus(); setMobileNavOpen(false);
    lookupController.current?.abort();
    setDialogOpen(false);
    if (which === "account") {
      setAccountUsername(account?.username || ""); setAccountResult(account);
      setAccountStatus(account ? (account.verified ? "found" : "preview") : "idle");
      setAccountNotice("");
    } else setBalanceDraft(String(balance));
    setSettingsDialog(which);
  }
  function closeDialog() {
    lookupController.current?.abort();
    if (sendTimer.current) clearTimeout(sendTimer.current);
    setDialogOpen(false); setSettingsDialog(null);
    window.setTimeout(() => previousFocus.current?.focus(), 0);
  }
  function showDemoInfo() { setInfoOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }
  function updateUsername(value: string) {
    lookupController.current?.abort();
    setUsername(value); setPlayer(null); setLookupStatus("idle"); setLookupNotice("");
  }
  function choosePreview(name: string) {
    const clean = normalizeUsername(name);
    if (!USERNAME_PATTERN.test(clean)) return;
    setPlayer(illustration(clean)); setLookupStatus("preview");
    setLookupNotice("This username could not be verified. An illustration is shown.");
  }
  async function findPlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); lookupController.current?.abort();
    const clean = normalizeUsername(username);
    if (!USERNAME_PATTERN.test(clean)) {
      setPlayer(null); setLookupStatus("idle");
      setLookupNotice("Enter a Roblox username of 3–20 letters, numbers, or underscores.");
      usernameInput.current?.focus(); return;
    }
    setUsername(clean); setPlayer(null); setLookupStatus("loading"); setLookupNotice("");
    const controller = new AbortController(); lookupController.current = controller;
    const result = await lookupPublicPlayer(clean, controller.signal);
    if (controller.signal.aborted) return;
    if (result.type === "found") {
      setPlayer(result.player); setLookupStatus("found");
      if (result.avatarMissing) setLookupNotice("Player found, but their avatar thumbnail is unavailable. An illustration is shown.");
    } else if (result.type === "not-found") {
      setLookupStatus("not-found");
      setLookupNotice("No player found with that username. Check the spelling or use an illustration.");
    } else if (result.type === "invalid") {
      setLookupStatus("idle"); setLookupNotice(result.error);
    } else choosePreview(clean);
    if (lookupController.current === controller) lookupController.current = null;
  }
  function updateAccountUsername(value: string) {
    lookupController.current?.abort();
    setAccountUsername(value); setAccountResult(null); setAccountStatus("idle"); setAccountNotice("");
  }
  async function findAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); lookupController.current?.abort();
    const clean = normalizeUsername(accountUsername);
    if (!USERNAME_PATTERN.test(clean)) {
      setAccountResult(null); setAccountStatus("idle");
      setAccountNotice("Enter a public username of 3–20 letters, numbers, or underscores.");
      accountInput.current?.focus(); return;
    }
    setAccountUsername(clean); setAccountResult(null); setAccountStatus("loading"); setAccountNotice("");
    const controller = new AbortController(); lookupController.current = controller;
    const result = await lookupPublicPlayer(clean, controller.signal);
    if (controller.signal.aborted) return;
    if (result.type === "found") {
      setAccountResult(result.player); setAccountStatus("found");
      if (result.avatarMissing) setAccountNotice("Profile found, but its avatar thumbnail is unavailable.");
    } else if (result.type === "not-found") {
      setAccountStatus("not-found"); setAccountNotice("Player not found. Check the spelling or use an illustration.");
    } else if (result.type === "invalid") {
      setAccountStatus("idle"); setAccountNotice(result.error);
    } else {
      setAccountResult(illustration(clean)); setAccountStatus("preview");
      setAccountNotice("Avatar lookup is unavailable. This is an unverified illustration, not your real avatar.");
    }
    if (lookupController.current === controller) lookupController.current = null;
  }
  function saveAccount() {
    if (!accountResult) return;
    setAccount(accountResult);
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(accountResult)); } catch { /* Optional storage. */ }
    closeDialog();
  }
  function saveBalance() {
    if (!/^\d{1,9}$/.test(balanceDraft) || Number(balanceDraft) > 999_999_999) return;
    setBalance(Number(balanceDraft)); closeDialog();
  }
  function startSending() {
    if (!player || !validAmount(amount) || (amount !== "unlimited" && Number(amount) > balance)) return;
    setStage("sending");
    sendTimer.current = setTimeout(() => {
      if (amount !== "unlimited") setBalance((current) => Math.max(0, current - Number(amount)));
      setRecent((current) => {
        const updated = [player, ...current.filter((item) => item.username.toLowerCase() !== player.username.toLowerCase())].slice(0, 5);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(updated)); } catch { /* Optional history. */ }
        return updated;
      });
      setStage("sent"); sendTimer.current = null;
    }, 1050);
  }

  const amountIsValid = validAmount(amount) && (amount === "unlimited" || Number(amount) <= balance);
  const hasEnoughDemoBalance = amount === "unlimited" || !validAmount(amount) || Number(amount) <= balance;
  const balanceIsValid = /^\d{1,9}$/.test(balanceDraft) && Number(balanceDraft) <= 999_999_999;

  if (accessState !== "active") return <AccessCheck checking={accessState === "checking"} onRetry={() => {
    setAccessState("checking");
    setAccessRetry(attempt => attempt + 1);
  }} />;

  return (
    <div className="demo-shell" id="top">
      <header className="demo-topbar">
        <a className="demo-wordmark" href="#top" aria-label="Roblox dashboard home">
          <strong className="demo-brand" aria-hidden="true">R<span className="demo-brand-o" />BLOX</strong>
        </a>
        <button ref={mobileMenuButton} className="demo-mobile-menu" type="button" aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileNavOpen} aria-controls="demo-sidebar-navigation" onClick={() => setMobileNavOpen((open) => !open)}>{mobileNavOpen ? <X size={22} /> : <Menu size={22} />}</button>
        <nav className="demo-topnav" aria-label="Main navigation">
          <button type="button" onClick={showDemoInfo}>Charts</button>
          <button type="button" onClick={showDemoInfo}>Marketplace</button>
          <button type="button" onClick={showDemoInfo}>Create</button>
          <button type="button" className="selected" aria-current="page" onClick={() => scrollTo("packages")}>Robux</button>
        </nav>
        <button className="demo-header-search" type="button" onClick={() => openDialog()}><Search size={19} /> <span>Search</span></button>
        <div className="demo-header-right">
          <button type="button" className="demo-header-account" onClick={() => openSettings("account")} aria-label="Choose account">
            {account ? <PlayerAvatar name={account.username} src={account.avatarUrl} className="demo-account-image" /> : <span className="demo-account-avatar"><UserRound size={17} /></span>}
            <span>{account?.displayName || "Choose account"}</span>
          </button>
          <button className="demo-icon-action demo-notifications" type="button" aria-label="Notifications" aria-expanded={infoOpen} onClick={() => setInfoOpen(!infoOpen)}><Bell size={22} /><span className="demo-notification-count" aria-hidden="true">9</span></button>
          <button className="demo-header-balance" type="button" onClick={() => openSettings("balance")} aria-label="Edit Robux balance"><RobuxIcon />{balance.toLocaleString("en-US")}</button>
          <button className="demo-icon-action" type="button" aria-label="Edit balance" onClick={() => openSettings("balance")}><Settings size={22} /></button>
          <button className="demo-header-logout" type="button" aria-label={loggingOut ? "Logging out" : "Log out"}
            onClick={() => void logOut()} disabled={loggingOut}><LogOut size={17} aria-hidden="true" /><span>{loggingOut ? "Logging out…" : "Log out"}</span></button>
        </div>
        {infoOpen && <div className="demo-header-popover" role="status"><strong>Nothing here yet</strong><p>This section is not available.</p><button type="button" onClick={() => setInfoOpen(false)}>Got it</button></div>}
      </header>
      {logoutError && <p className="demo-logout-error" role="alert">{logoutError}</p>}

      {mobileNavOpen && <button className="demo-mobile-scrim" type="button" tabIndex={-1} aria-label="Close navigation" onClick={closeMobileNav} />}
      <aside id="demo-sidebar-navigation" className={`demo-sidebar${mobileNavOpen ? " is-open" : ""}`} aria-label="Sidebar navigation" onClick={(event) => { if (mobileNavOpen && event.target instanceof Element && event.target.closest("button")) closeMobileNav(); }}>
        <button type="button" className="demo-sidebar-user" onClick={() => openSettings("account")} aria-label="Choose account and avatar">
          {account ? <PlayerAvatar name={account.username} src={account.avatarUrl} className="demo-sidebar-avatar" /> : <span className="demo-sidebar-user-icon"><UserRound size={19} /></span>}
          <span><strong>{account?.displayName || "Choose account"}</strong>{(!account || !account.verified) && <small>{account ? `@${account.username} · illustrated` : "Public username only"}</small>}</span>
        </button>
        <nav className="demo-side-links">
          <button type="button" onClick={() => scrollTo("top")}><Home /> Home</button>
          <button type="button" onClick={() => openSettings("account")}><UserRound /> Profile</button>
          <button type="button" onClick={showDemoInfo}><RobloxPlusIcon /> Roblox Plus</button>
          <button type="button" onClick={showDemoInfo}><MessageSquareText /> Messages <span className="demo-message-count" aria-hidden="true">2</span></button>
          <button type="button" onClick={() => openDialog()}><UsersRound /> Friends <span className="demo-message-count" aria-hidden="true">149</span></button>
          <button type="button" onClick={() => openSettings("account")}><PersonStanding /> Avatar</button>
          <button type="button" onClick={showDemoInfo}><Backpack /> Inventory</button>
          <button type="button" onClick={showDemoInfo}><Repeat2 /> Trade</button>
          <button type="button" onClick={showDemoInfo}><Users /> Communities</button>
          <button type="button" onClick={showDemoInfo}><Newspaper /> Newsroom</button>
          <button type="button" onClick={showDemoInfo}><Store /> Official Store</button>
          <button type="button" onClick={showDemoInfo}><Gift /> Buy Gift Cards</button>
        </nav>
        <div className="demo-sidebar-promo">
          <RobloxPlusIcon />
          <p>More fun with Roblox Plus. Explore what&apos;s new.</p>
          <button type="button" onClick={showDemoInfo}>Learn more</button>
        </div>
        <button className="demo-sidebar-logout" type="button" onClick={() => void logOut()} disabled={loggingOut}>
          <LogOut size={19} aria-hidden="true" />{loggingOut ? "Logging out…" : "Log out"}
        </button>
      </aside>

      <main className="demo-main">
        <div className="demo-main-top"><div className="demo-balance">
          <button type="button" className="demo-balance-value" onClick={() => openSettings("balance")} aria-label="Change Robux balance"><RobuxIcon /><strong>{balance.toLocaleString("en-US")}</strong></button>
          <button type="button" className="demo-balance-send" onClick={() => openDialog()}><Upload size={16} /> Send</button>
        </div></div>
        <div className="demo-intro"><h1>Enjoy up to 25%<br />more Robux</h1></div>
        <section className="demo-packages" id="packages">
          <div className="demo-section-title demo-desktop-packages-title"><h2>Robux packages</h2></div>
          <div className="demo-package-list demo-desktop-packages">{PACKAGES.map((item) =>
            <PackageRow key={item.amount} item={item} onSelect={openDialog} />)}</div>
          <div className="demo-mobile-offer">
            <h2>Bonus item we picked for you</h2>
            <div className="demo-mobile-offer-card">
              <div className="demo-mobile-offer-art">
                <span className="demo-offer-multiplier" aria-hidden="true">×2</span>
                <div className="demo-mobile-offer-copy"><strong>Steal a Brainrot <Info size={14} aria-hidden="true" /></strong>
                  <span>2× Money <small>· visual demo</small></span></div>
              </div>
              <div className="demo-mobile-offer-packages">{PACKAGES.slice(0, 5).map((item) =>
                <PackageRow key={item.amount} item={item} onSelect={openDialog} />)}</div>
            </div>
            <details className="demo-mobile-more"><summary>More packages <ChevronRight size={18} aria-hidden="true" /></summary>
              <div className="demo-mobile-more-list">{PACKAGES.slice(5).map((item) =>
                <PackageRow key={item.amount} item={item} onSelect={openDialog} />)}</div>
            </details>
          </div>
        </section>
        <section className="demo-activity" id="activity"><div className="demo-section-title"><div><h2>Recent activity</h2><p>Only visible on this device.</p></div><span className="demo-activity-count">{recent.length} SAVED</span></div>{recent.length ? <div className="demo-activity-list">{recent.map((item) => <button type="button" key={item.username} className="demo-activity-row" onClick={() => { openDialog(); setUsername(item.username); setPlayer(item); setLookupStatus(item.verified ? "found" : "preview"); }}><PlayerAvatar name={item.username} src={item.avatarUrl} className="demo-activity-avatar" /><span><strong>{item.displayName}</strong><small>@{item.username} · {item.verified ? "Public player" : "Unverified illustration"}</small></span><span>View again <ChevronRight size={16} /></span></button>)}</div> : <div className="demo-activity-empty"><Clock3 size={20} /> Your recent activity will appear here after you try the send flow.</div>}</section>
        <footer className="demo-disclosure" id="about" aria-label="About this site">
          <strong>UNOFFICIAL VISUAL DEMO · NOT AFFILIATED WITH ROBLOX</strong>
          <p>Bonuses, prices, navigation counts, and chat are illustrative. No purchase or real Robux transfer is possible. The DEMO BALANCE and “Sent” confirmation are simulated; no real Robux are sent. Public usernames may display public avatars; no Roblox login or payment is needed.</p>
          <p className="demo-privacy-disclosure">Private access log: the owner can see visit IP, browser, approximate region, and browser display/timezone hints for up to 90 days. These do not identify a verified person or precise GPS location.</p>
        </footer>
      </main>

      <div className="demo-chat-dock">
        <section id="demo-chat-panel" className="demo-chat-panel" aria-label="Chat panel" hidden={!chatOpen}>
          <div className="demo-chat-panel-header"><strong>Chat</strong><button type="button" aria-label="Close chat" onClick={() => setChatOpen(false)}><X size={18} /></button></div>
          <p>No conversations yet.</p>
        </section>
        <button type="button" className="demo-chat-toggle" aria-expanded={chatOpen} aria-controls="demo-chat-panel" onClick={() => setChatOpen((open) => !open)}><MessageSquareText size={19} /><span>Chat</span><SquarePen size={17} /></button>
      </div>

      {(dialogOpen || settingsDialog) && <div className="demo-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}><div ref={dialogRef} className="demo-dialog" role="dialog" aria-modal="true" aria-labelledby="demo-dialog-title" tabIndex={-1}>
        {dialogOpen && <>
          <div className="demo-dialog-header"><div className="demo-dialog-title"><RobuxIcon /><strong id="demo-dialog-title">Send Robux</strong></div><div className="demo-dialog-tools"><span><RobuxIcon /> {balance.toLocaleString("en-US")}</span><button type="button" onClick={closeDialog} aria-label="Close send dialog"><X size={19} /></button></div></div>
          {stage === "recipient" && <div className="demo-recipient-stage"><p className="demo-dialog-subtitle">Find a Roblox username.</p><form onSubmit={findPlayer}><label className="sr-only" htmlFor="username">Roblox username</label><div className="demo-search-field"><Search size={17} /><input id="username" ref={usernameInput} value={username} onChange={(event) => updateUsername(event.target.value)} placeholder="Search by username" autoComplete="off" spellCheck={false} maxLength={21} /><button type="submit" disabled={lookupStatus === "loading"}>{lookupStatus === "loading" ? "Finding…" : "Find"}</button></div></form>
            {lookupNotice && <div className={`demo-lookup-notice ${lookupStatus === "not-found" ? "error" : ""}`} role="status"><Info size={16} /><span>{lookupNotice}</span></div>}
            {player ? <button type="button" className="demo-player-row demo-player-found" onClick={() => setStage("amount")}><PlayerAvatar name={player.username} src={player.avatarUrl} className="demo-list-avatar" /><span className="demo-player-text"><strong>{player.displayName}</strong><small>@{player.username} · {player.verified ? "Public profile" : "Unverified illustration"}</small></span><ChevronRight size={18} /></button> : <div className="demo-recipient-recent"><span>{recent.length ? "RECENT" : "GET STARTED"}</span>{recent.length ? recent.map((item) => <button type="button" className="demo-player-row" key={item.username} onClick={() => { setUsername(item.username); setPlayer(item); setLookupStatus(item.verified ? "found" : "preview"); setLookupNotice(item.verified ? "" : "This avatar is an unverified illustration."); }}><PlayerAvatar name={item.username} src={item.avatarUrl} className="demo-list-avatar" /><span className="demo-player-text"><strong>{item.displayName}</strong><small>@{item.username}</small></span><ChevronRight size={17} /></button>) : <div className="demo-empty-recipient"><UserRound size={22} /><div><strong>Search for a player</strong><p>Try a public username such as builderman.</p></div></div>}</div>}
            {lookupStatus === "not-found" && <button type="button" className="demo-preview-fallback" onClick={() => choosePreview(username)}>Continue with an unverified illustration <ArrowRight size={15} /></button>}
            <div className="demo-recipient-bottom"><button type="button" className="demo-blue-button" onClick={() => setStage("amount")} disabled={!player}>Continue <ArrowRight size={16} /></button></div>
          </div>}
          {stage === "amount" && <div className="demo-amount-stage"><button type="button" className="demo-back" onClick={() => setStage("recipient")}><ArrowLeft size={16} /> Back</button><div className="demo-recipient-center"><PlayerAvatar name={player?.username || "player"} src={player?.avatarUrl} className="demo-large-avatar" /><strong>{player?.displayName}</strong><span>@{player?.username}</span></div><label className="sr-only" htmlFor="demo-amount">Robux amount</label><div className="demo-amount-control"><RobuxIcon /><input id="demo-amount" ref={amountInput} type="text" inputMode="numeric" value={amount === "unlimited" ? "∞" : amount ? Number(amount).toLocaleString("en-US") : ""} onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").slice(0, 9).replace(/^0+/, ""))} placeholder="0" aria-label="Robux amount" /></div><div className="demo-presets">{PRESETS.map((preset) => <button type="button" key={preset} className={amount === preset ? "selected" : ""} onClick={() => setAmount(preset)}><RobuxIcon />{preset === "unlimited" ? "∞" : preset}</button>)}</div>{!hasEnoughDemoBalance && <p className="demo-amount-error" role="alert">That is more than the current balance.</p>}<div className="demo-amount-bottom"><button type="button" className="demo-blue-button" onClick={startSending} disabled={!amountIsValid}>Next</button></div></div>}
          {stage === "sending" && <div className="demo-state-stage" aria-live="polite"><span className="demo-spinner" aria-hidden="true" /><h2>Sending…</h2></div>}
          {stage === "sent" && <div className="demo-sent-stage" aria-live="polite"><span className="demo-sent-check"><Check size={30} strokeWidth={2.8} /></span><h2>Sent</h2><p><strong>{validAmount(amount) ? formatAmount(amount) : "—"} Robux</strong> for @{player?.username}</p><button ref={okayButton} type="button" className="demo-blue-button" onClick={closeDialog}>OK</button></div>}
        </>}
        {settingsDialog === "account" && <><div className="demo-dialog-header"><div className="demo-dialog-title"><UserRound size={19} /><strong id="demo-dialog-title">Choose account</strong></div><button type="button" className="demo-settings-close" onClick={closeDialog} aria-label="Close account settings"><X size={19} /></button></div><div className="demo-settings-body"><p>Enter your public Roblox username. When lookup is available, your avatar appears in the header and sidebar.</p><form onSubmit={findAccount}><label htmlFor="account-username">PUBLIC USERNAME</label><div className="demo-search-field"><Search size={17} /><input id="account-username" ref={accountInput} value={accountUsername} onChange={(event) => updateAccountUsername(event.target.value)} placeholder="Your Roblox username" autoComplete="off" spellCheck={false} maxLength={21} /><button type="submit" disabled={accountStatus === "loading"}>{accountStatus === "loading" ? "Finding…" : "Find"}</button></div></form>{accountNotice && <div className={`demo-lookup-notice ${accountStatus === "not-found" ? "error" : ""}`} role="status"><Info size={16} /><span>{accountNotice}</span></div>}{accountResult && <div className="demo-account-result"><PlayerAvatar name={accountResult.username} src={accountResult.avatarUrl} className="demo-account-result-avatar" /><span><strong>{accountResult.displayName}</strong><small>@{accountResult.username} · {accountResult.verified ? "Public profile" : "Unverified illustration"}</small></span></div>}{accountStatus === "not-found" && <button type="button" className="demo-preview-fallback" onClick={() => { const clean = normalizeUsername(accountUsername); if (USERNAME_PATTERN.test(clean)) { setAccountResult(illustration(clean)); setAccountStatus("preview"); setAccountNotice("This is an unverified illustration, not your real avatar."); } }}>Use an illustration <ArrowRight size={15} /></button>}<div className="demo-settings-footer"><button type="button" className="demo-blue-button" onClick={saveAccount} disabled={!accountResult}>Use this profile</button><p>Public avatars only</p></div></div></>}
        {settingsDialog === "balance" && <><div className="demo-dialog-header"><div className="demo-dialog-title"><RobuxIcon /><strong id="demo-dialog-title">Robux balance</strong></div><button type="button" className="demo-settings-close" onClick={closeDialog} aria-label="Close balance settings"><X size={19} /></button></div><div className="demo-settings-body"><p>Choose the Robux amount to display.</p><label htmlFor="balance-input">BALANCE</label><div className="demo-balance-input"><RobuxIcon /><input id="balance-input" ref={balanceInput} type="text" inputMode="numeric" value={balanceDraft ? Number(balanceDraft).toLocaleString("en-US") : ""} onChange={(event) => setBalanceDraft(event.target.value.replace(/\D/g, "").slice(0, 9))} placeholder="0" aria-label="Robux balance" /></div><span className="demo-preset-label">QUICK AMOUNTS</span><div className="demo-balance-presets">{BALANCE_PRESETS.map((value) => <button type="button" key={value} className={balanceDraft === String(value) ? "selected" : ""} onClick={() => setBalanceDraft(String(value))}>{value.toLocaleString("en-US")}</button>)}</div><div className="demo-settings-footer"><button type="button" className="demo-blue-button" onClick={saveBalance} disabled={!balanceIsValid}>Save balance</button><p>Amounts are subtracted from this balance.</p></div></div></>}
      </div></div>}
    </div>
  );
}
