"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Copy,
  ExternalLink,
  Gift as GiftIcon,
  Heart,
  HelpCircle,
  History,
  Home,
  Infinity as InfinityIcon,
  Info,
  Link2,
  LockKeyhole,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Brand from "@/components/Brand";
import PlayerAvatar from "@/components/PlayerAvatar";
import {
  amountLabel,
  createGiftUrl,
  Gift,
  GiftAmount,
  isGiftAmount,
  normalizeUsername,
  safeAvatarUrl,
  SavedGift,
  USERNAME_PATTERN,
} from "@/lib/gifts";

type Player = {
  username: string;
  displayName: string;
  userId: number | null;
  avatarUrl: string | null;
  verified: boolean;
};

type Step = "recipient" | "amount" | "review" | "ready";
type LookupStatus = "idle" | "loading" | "found" | "preview" | "not-found";

const packages: { amount: GiftAmount; description: string; badge?: string }[] = [
  { amount: "unlimited", description: "The ultimate surprise", badge: "FAN FAVORITE" },
  { amount: "24000", description: "Absolutely over the top" },
  { amount: "11000", description: "A seriously big moment" },
  { amount: "5250", description: "That'll get a reaction" },
  { amount: "2000", description: "A little extra magic" },
  { amount: "1500", description: "A classic surprise", badge: "POPULAR" },
  { amount: "500", description: "Small gift, big smile" },
];

const quickAmounts: GiftAmount[] = ["25", "50", "100", "200", "unlimited"];

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function isSavedGift(item: unknown): item is SavedGift {
  if (typeof item !== "object" || item === null) return false;
  const gift = item as Partial<SavedGift>;
  if (
    typeof gift.username !== "string" || !USERNAME_PATTERN.test(gift.username) ||
    typeof gift.displayName !== "string" || typeof gift.url !== "string" ||
    typeof gift.createdAt !== "number" || !Number.isFinite(gift.createdAt) ||
    !isGiftAmount(gift.amount) || typeof gift.note !== "string" ||
    (gift.avatarUrl != null && safeAvatarUrl(gift.avatarUrl) !== gift.avatarUrl)
  ) return false;

  try {
    const url = new URL(gift.url);
    return url.origin === window.location.origin && url.pathname === "/gift";
  } catch {
    return false;
  }
}

export default function Studio() {
  const [modalOpen, setModalOpen] = useState(false);
  const [step, setStep] = useState<Step>("recipient");
  const [username, setUsername] = useState("");
  const [player, setPlayer] = useState<Player | null>(null);
  const [lookupStatus, setLookupStatus] = useState<LookupStatus>("idle");
  const [lookupNotice, setLookupNotice] = useState("");
  const [amountDraft, setAmountDraft] = useState("1500");
  const [note, setNote] = useState("");
  const [created, setCreated] = useState<SavedGift | null>(null);
  const [history, setHistory] = useState<SavedGift[]>([]);
  const [copiedUrl, setCopiedUrl] = useState("");
  const usernameInput = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const lookupController = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("prankbux-gifts") || "[]") as unknown;
      if (Array.isArray(stored)) setHistory(stored.filter(isSavedGift).slice(0, 5));
    } catch {
      // The studio still works when browser storage is unavailable.
    }
    return () => lookupController.current?.abort();
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeModal();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(modalRef.current?.querySelectorAll<HTMLElement>(
        "button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled])",
      ) || []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!modalRef.current?.contains(document.activeElement)) {
        first.focus();
        event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        last.focus();
        event.preventDefault();
      } else if (!event.shiftKey && document.activeElement === last) {
        first.focus();
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [modalOpen]);

  useEffect(() => {
    if (modalOpen && step === "recipient") {
      const timer = window.setTimeout(() => usernameInput.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
  }, [modalOpen, step]);

  function openModal(preselectedAmount: GiftAmount = "1500") {
    if (!modalOpen) previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lookupController.current?.abort();
    setAmountDraft(preselectedAmount);
    setUsername("");
    setPlayer(null);
    setLookupStatus("idle");
    setLookupNotice("");
    setNote("");
    setCreated(null);
    setStep("recipient");
    setModalOpen(true);
  }

  function closeModal() {
    lookupController.current?.abort();
    setModalOpen(false);
    window.setTimeout(() => previouslyFocused.current?.focus(), 0);
  }

  function updateUsername(value: string) {
    lookupController.current?.abort();
    setUsername(value);
    setPlayer(null);
    setLookupStatus("idle");
    setLookupNotice("");
  }

  async function findPlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    lookupController.current?.abort();
    const cleanUsername = normalizeUsername(username);

    if (!USERNAME_PATTERN.test(cleanUsername)) {
      setPlayer(null);
      setLookupStatus("idle");
      setLookupNotice("Enter 3–20 letters, numbers, or underscores.");
      usernameInput.current?.focus();
      return;
    }

    setUsername(cleanUsername);
    setPlayer(null);
    setLookupStatus("loading");
    setLookupNotice("");
    const controller = new AbortController();
    lookupController.current = controller;

    try {
      const response = await fetch("/api/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cleanUsername }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (controller.signal.aborted) return;

      if (response.ok) {
        setPlayer({
          username: result.username,
          displayName: result.displayName,
          userId: result.userId,
          avatarUrl: result.avatarUrl,
          verified: true,
        });
        setLookupStatus("found");
      } else if (response.status === 404) {
        setLookupStatus("not-found");
        setLookupNotice("That player wasn't found. Check the spelling, or use a preview instead.");
      } else if (response.status === 400) {
        setLookupStatus("idle");
        setLookupNotice(result.error || "Check the username and try again.");
      } else {
        useIllustratedPreview(cleanUsername);
        setLookupNotice("Live avatar lookup isn't available here. This is an illustrated, unverified preview.");
      }
    } catch {
      if (controller.signal.aborted) return;
      useIllustratedPreview(cleanUsername);
      setLookupNotice("Live avatar lookup isn't available here. This is an illustrated, unverified preview.");
    } finally {
      if (lookupController.current === controller) lookupController.current = null;
    }
  }

  function useIllustratedPreview(name: string) {
    const cleanUsername = normalizeUsername(name);
    if (!USERNAME_PATTERN.test(cleanUsername)) return;
    setPlayer({ username: cleanUsername, displayName: cleanUsername, userId: null, avatarUrl: null, verified: false });
    setLookupStatus("preview");
  }

  function selectRecentRecipient(item: SavedGift) {
    setUsername(item.username);
    setPlayer({
      username: item.username,
      displayName: item.displayName,
      userId: item.userId,
      avatarUrl: item.avatarUrl,
      verified: Boolean(item.userId),
    });
    setLookupStatus(item.userId ? "found" : "preview");
    setLookupNotice(item.userId ? "" : "Using a previously saved illustrated preview.");
  }

  function makeLink() {
    if (!player || !isGiftAmount(amountDraft)) return;

    const gift: Gift = {
      username: player.username,
      displayName: player.displayName,
      userId: player.userId,
      avatarUrl: player.avatarUrl,
      amount: amountDraft,
      note: note.trim(),
    };
    const saved: SavedGift = {
      ...gift,
      createdAt: Date.now(),
      url: createGiftUrl(gift, window.location.origin),
    };
    const updated = [saved, ...history].slice(0, 5);
    setHistory(updated);
    setCreated(saved);
    setStep("ready");
    try {
      localStorage.setItem("prankbux-gifts", JSON.stringify(updated));
    } catch {
      // The new link remains shareable even without local storage.
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement("textarea");
      input.value = url;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      document.body.removeChild(input);
    }
    setCopiedUrl(url);
    window.setTimeout(() => setCopiedUrl((current) => current === url ? "" : current), 2500);
  }

  async function shareLink(url: string) {
    if (navigator.share) {
      try {
        await navigator.share({ title: "A surprise for you", text: "I made you something 👀", url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copyLink(url);
  }

  const recentRecipients = history.filter((item, index, items) =>
    items.findIndex((previous) => previous.username.toLowerCase() === item.username.toLowerCase()) === index,
  ).slice(0, 3);
  const validAmount = isGiftAmount(amountDraft) ? amountDraft : null;

  return (
    <div className="light-shell" id="top">
      <header className="light-header">
        <div className="light-header-brand"><Brand /></div>
        <nav className="light-header-nav" aria-label="Top navigation">
          <button type="button" onClick={() => scrollToSection("packages")}>Discover</button>
          <button type="button" className="current" onClick={() => scrollToSection("top")}>Gift Studio</button>
          <button type="button" onClick={() => scrollToSection("how-it-works")}>How it works</button>
        </nav>
        <button className="light-header-search" type="button" onClick={() => openModal()}><Search size={17} /><span>Search a player...</span></button>
        <div className="light-header-right">
          <button className="light-header-links" type="button" onClick={() => scrollToSection("recent")}><Link2 size={17} /><span>My links</span></button>
          <span className="light-header-person"><span className="light-person-icon">✦</span><span>Creator</span></span>
        </div>
      </header>

      <aside className="light-sidebar" aria-label="Main navigation">
        <div className="light-sidebar-profile"><span className="light-sidebar-avatar">✳</span><div><strong>Your space</strong><small>Prank creator <span>DEMO</span></small></div></div>
        <nav className="light-sidebar-nav">
          <button type="button" onClick={() => scrollToSection("top")}><Home size={19} /> Home</button>
          <button type="button" className="active" onClick={() => openModal()}><Send size={19} /> Send a surprise <span className="side-new">NEW</span></button>
          <button type="button" onClick={() => scrollToSection("packages")}><GiftIcon size={19} /> Surprise amounts</button>
          <button type="button" onClick={() => scrollToSection("recent")}><History size={19} /> My links</button>
          <button type="button" onClick={() => scrollToSection("how-it-works")}><HelpCircle size={19} /> How it works</button>
        </nav>
        <div className="light-sidebar-spacer" />
        <div className="light-sidebar-card"><span className="side-card-icon"><Heart size={17} fill="currentColor" /></span><strong>Keep it kind.</strong><p>Real laughs. Pretend Robux. No passwords, payments, or actual transfers.</p></div>
        <div className="light-sidebar-bottom">PRANKBUX · FAN-MADE PARODY</div>
      </aside>

      <main className="light-main">
        <div className="light-main-inner">
          <div className="light-main-top"><div className="light-breadcrumb">PRANKBUX <ChevronRight size={14} /> GIFT STUDIO</div><div className="light-balance"><span className="light-balance-icon"><Sparkles size={18} /></span><div><strong>∞</strong><span>DEMO BUX</span></div><button type="button" onClick={() => openModal()}><Send size={14} /> Send</button></div></div>

          <section className="light-hero">
            <div className="light-hero-pattern" aria-hidden="true" />
            <div className="light-hero-content"><span className="light-kicker"><span /> THE FRIENDLY PRANK STUDIO</span><h1>Big surprise energy.<br /><span>Just for laughs.</span></h1><p>Pick a pretend amount, find your friend, and make a gift link they won&apos;t see coming.</p><div className="light-hero-actions"><button type="button" className="light-primary" onClick={() => openModal()}>Send a surprise <ArrowRight size={17} /></button><button type="button" className="light-text-button" onClick={() => scrollToSection("how-it-works")}>How it works <ArrowUpRight size={16} /></button></div></div>
            <div className="light-hero-stamp" aria-hidden="true"><Sparkles size={25} /><span>MADE FOR<br />GOOD LAUGHS</span></div>
          </section>

          <section className="light-packages-section" id="packages">
            <div className="light-section-heading"><div><span className="light-section-kicker">PICK THE WOW FACTOR</span><h2>Surprise amounts</h2><p>Choose what your friend will see before the reveal.</p></div><span className="light-safe-pill"><ShieldCheck size={15} /> PRETEND ONLY</span></div>
            <div className="light-package-list">
              {packages.map((item) => <button type="button" className="light-package-row" key={item.amount} onClick={() => openModal(item.amount)}><span className="light-package-value"><span className="light-coin"><Sparkles size={17} /></span><strong>{item.amount === "unlimited" ? <><InfinityIcon size={28} strokeWidth={2.2} /> Unlimited</> : amountLabel(item.amount)}</strong></span><span className="light-package-desc">{item.description}{item.badge && <span className="light-package-badge">{item.badge}</span>}</span><span className="light-package-action">Choose <ArrowRight size={16} /></span></button>)}
            </div>
            <div className="light-packages-footnote"><Info size={15} /> These are make-believe amounts for a friendly prank. No Robux or money changes hands.</div>
          </section>

          <section className="light-recent-section" id="recent">
            <div className="light-section-heading"><div><span className="light-section-kicker">KEEP THE GOOD TIMES</span><h2>Your recent links</h2><p>Saved on this device so you can share them again.</p></div><span className="light-count">{history.length} / 5 SAVED</span></div>
            {history.length ? <div className="light-history-list">{history.map((item, index) => <div className="light-history-row" key={`${item.createdAt}-${index}`}><PlayerAvatar name={item.username} src={item.avatarUrl} className="light-history-avatar" /><div className="light-history-details"><strong>@{item.username}</strong><span><Clock3 size={13} /> {new Date(item.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · {amountLabel(item.amount)} surprise</span></div><button type="button" onClick={() => copyLink(item.url)} aria-label={`Copy link for ${item.username}`} title="Copy link">{copiedUrl === item.url ? <Check size={17} /> : <Copy size={17} />}</button><a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Open gift for ${item.username}`} title="Open gift"><ExternalLink size={17} /></a></div>)}</div> : <div className="light-empty-history"><span><Link2 size={22} /></span><div><strong>No links yet. Let&apos;s change that.</strong><p>Your first surprise link will appear here after you make it.</p></div><button type="button" onClick={() => openModal()}>Create one <ArrowRight size={15} /></button></div>}
          </section>

          <section className="light-how-section" id="how-it-works"><div className="light-how-heading"><span className="light-section-kicker">THREE LITTLE STEPS</span><h2>How the magic happens</h2></div><div className="light-how-grid"><div><span className="light-how-icon"><Users size={20} /></span><small>01 / FIND</small><h3>Look up your friend</h3><p>Search a public Roblox username. Their real avatar appears when the lookup is available.</p></div><div><span className="light-how-icon"><GiftIcon size={20} /></span><small>02 / MAKE</small><h3>Pick a surprise</h3><p>Choose a pretend amount and add a note that feels like you.</p></div><div><span className="light-how-icon"><Heart size={20} /></span><small>03 / SHARE</small><h3>Share the laugh</h3><p>Send the link. They unwrap it and find the friendly prank reveal.</p></div></div></section>

          <footer className="light-footer"><Brand compact /><div><span>© {new Date().getFullYear()} PrankBux. Made for good laughs.</span><span>Fan-made parody. Not affiliated with Roblox. No actual Robux are sent.</span></div><button type="button" onClick={() => scrollToSection("top")}>Back to top ↑</button></footer>
        </div>
      </main>

      {modalOpen && <div className="send-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
        <div ref={modalRef} className="send-modal" role="dialog" aria-modal="true" aria-labelledby="send-modal-title">
          <div className="send-modal-header"><div className="send-modal-heading"><span className="send-modal-icon"><GiftIcon size={19} /></span><strong id="send-modal-title">Send a surprise</strong></div><div className="send-modal-header-right"><span className="send-modal-demo">PRANK MODE</span><button type="button" onClick={closeModal} aria-label="Close send dialog"><X size={19} /></button></div></div>
          <div className="send-progress" aria-label={`Step ${step === "recipient" ? 1 : step === "amount" ? 2 : 3} of 3`}><span className="active" /><span className={step !== "recipient" ? "active" : ""} /><span className={step === "review" || step === "ready" ? "active" : ""} /></div>

          {step === "recipient" && <><div className="send-modal-body recipient-body"><span className="send-step-label">STEP 01 / RECIPIENT</span><h2>Who&apos;s the lucky player?</h2><p className="send-step-desc">Enter their public Roblox username to find their avatar.</p><form onSubmit={findPlayer}><label htmlFor="modal-username">ROBLOX USERNAME</label><div className="send-search-box"><Search size={18} /><input ref={usernameInput} id="modal-username" name="username" type="text" value={username} onChange={(event) => updateUsername(event.target.value)} placeholder="Search by username" autoComplete="off" spellCheck={false} maxLength={21} /><button type="submit" disabled={lookupStatus === "loading"}>{lookupStatus === "loading" ? "Finding..." : "Find"}</button></div></form>
            {lookupNotice && <div className={`send-lookup-notice ${lookupStatus === "not-found" ? "error" : ""}`} role="status"><Info size={16} /><span>{lookupNotice}</span></div>}
            {player ? <div className="send-player-result"><PlayerAvatar name={player.username} src={player.avatarUrl} className="send-result-avatar" /><div><strong>{player.displayName}</strong><span>@{player.username}</span></div><span className={`send-result-badge ${player.verified ? "verified" : ""}`}>{player.verified ? <><CheckCircle2 size={14} /> FOUND</> : "PREVIEW"}</span></div> : <div className="send-recipient-list"><div className="send-list-heading">{recentRecipients.length ? "RECENT RECIPIENTS" : "START WITH A USERNAME"}</div>{recentRecipients.length ? recentRecipients.map((item) => <button type="button" key={item.username} className="send-recent-person" onClick={() => selectRecentRecipient(item)}><PlayerAvatar name={item.username} src={item.avatarUrl} className="send-recent-avatar" /><span>@{item.username}</span><ChevronRight size={16} /></button>) : <div className="send-empty-recipient"><span><UserRound size={22} /></span><div><strong>Your friend will show up here</strong><p>Search a username to get started.</p></div></div>}</div>}
            {lookupStatus === "not-found" && <button type="button" className="send-preview-option" onClick={() => { useIllustratedPreview(username); setLookupNotice("Using an illustrated preview. This username hasn't been verified."); }}>Use an illustrated preview instead <ArrowRight size={15} /></button>}
          </div><div className="send-modal-footer"><button type="button" className="send-primary-button" onClick={() => setStep("amount")} disabled={!player}>Continue <ArrowRight size={17} /></button><span><LockKeyhole size={14} /> Public usernames only. Never enter a password.</span></div></>}

          {step === "amount" && <><div className="send-modal-body amount-body"><button type="button" className="send-back" onClick={() => setStep("recipient")}><ArrowLeft size={16} /> Back</button><span className="send-step-label">STEP 02 / SURPRISE AMOUNT</span><div className="send-recipient-center"><PlayerAvatar name={player?.username || "friend"} src={player?.avatarUrl} className="send-large-avatar" /><strong>{player?.displayName}</strong><span>@{player?.username}</span></div><label htmlFor="modal-amount">PRETEND ROBUX AMOUNT</label><div className="send-amount-field"><span className="send-amount-symbol"><Sparkles size={23} /></span><input id="modal-amount" type="text" inputMode="numeric" aria-label="Pretend Robux amount" value={amountDraft === "unlimited" ? "Unlimited" : amountDraft ? Number(amountDraft).toLocaleString("en-US") : ""} onChange={(event) => setAmountDraft(event.target.value.replace(/\D/g, "").slice(0, 9).replace(/^0+/, ""))} placeholder="Enter an amount" /><button type="button" onClick={() => setAmountDraft("unlimited")} aria-label="Choose unlimited" title="Unlimited"><InfinityIcon size={20} /></button></div><div className="send-quick-amounts">{quickAmounts.map((value) => <button type="button" key={value} className={amountDraft === value ? "selected" : ""} onClick={() => setAmountDraft(value)}>{value === "unlimited" ? <><InfinityIcon size={15} /> Unlimited</> : amountLabel(value)}</button>)}</div><div className="send-inline-disclaimer"><Info size={15} /> This number is just part of the prank. No real Robux are transferred.</div></div><div className="send-modal-footer"><button type="button" className="send-primary-button" disabled={!validAmount} onClick={() => setStep("review")}>Next <ArrowRight size={17} /></button><span>Keep it fun and kind.</span></div></>}

          {step === "review" && <><div className="send-modal-body review-body"><button type="button" className="send-back" onClick={() => setStep("amount")}><ArrowLeft size={16} /> Back</button><span className="send-step-label">STEP 03 / FINAL TOUCH</span><h2>Ready to make them smile?</h2><p className="send-step-desc">Your friend will see the surprise, then the prank reveal.</p><div className="send-review-card"><div className="send-review-person"><PlayerAvatar name={player?.username || "friend"} src={player?.avatarUrl} className="send-review-avatar" /><div><small>MADE FOR</small><strong>@{player?.username}</strong></div></div><div className="send-review-amount"><span>THE SURPRISE</span><strong><Sparkles size={23} /> {validAmount ? amountLabel(validAmount) : "—"}</strong><small>PRETEND ROBUX</small></div></div><label htmlFor="modal-note">ADD A NOTE <span>OPTIONAL</span></label><textarea id="modal-note" maxLength={90} rows={2} value={note} onChange={(event) => setNote(event.target.value)} placeholder="I have a little surprise for you..." /><div className="send-note-counter">{note.length}/90</div><div className="send-review-disclaimer"><ShieldCheck size={17} /><span>This creates a shareable prank link, not a Roblox transfer.</span></div></div><div className="send-modal-footer"><button type="button" className="send-primary-button" onClick={makeLink}>Create prank link <ArrowRight size={17} /></button><span>No account or payment needed.</span></div></>}

          {step === "ready" && created && <div className="send-modal-body ready-body"><span className="send-ready-icon"><Check size={30} strokeWidth={2.5} /></span><span className="send-step-label">SURPRISE CREATED</span><h2>Your prank link is ready.</h2><p>Share it with @{created.username}. They&apos;ll unwrap the surprise and discover the friendly reveal.</p><div className="send-ready-summary"><PlayerAvatar name={created.username} src={created.avatarUrl} className="send-ready-avatar" /><div><strong>@{created.username}</strong><span>{amountLabel(created.amount)} pretend Robux</span></div></div><div className="send-ready-url"><span>{created.url}</span><button type="button" onClick={() => copyLink(created.url)} aria-label="Copy prank link">{copiedUrl === created.url ? <Check size={17} /> : <Copy size={17} />}</button></div><div className="send-ready-actions"><button type="button" className="send-primary-button" onClick={() => shareLink(created.url)}><Send size={16} /> Share link</button><a href={created.url} target="_blank" rel="noopener noreferrer">Preview <ExternalLink size={15} /></a></div>{copiedUrl === created.url && <span className="send-copied" role="status">Link copied to clipboard!</span>}<button type="button" className="send-again" onClick={() => openModal()}>Make another surprise <ArrowRight size={15} /></button><p className="send-ready-honesty">No real Robux were sent. This is a prank experience.</p></div>}
        </div>
      </div>}
    </div>
  );
}
