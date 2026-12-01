"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Gift as GiftIcon, Heart, Infinity as InfinityIcon, PartyPopper, ShieldCheck, Sparkles } from "lucide-react";
import Brand from "@/components/Brand";
import PlayerAvatar from "@/components/PlayerAvatar";
import { amountLabel, Gift } from "@/lib/gifts";

type Phase = "wrapped" | "opening" | "revealed";

export default function GiftExperience({ gift }: { gift: Gift | null }) {
  const [phase, setPhase] = useState<Phase>("wrapped");

  useEffect(() => {
    if (phase !== "opening") return;
    const timer = window.setTimeout(() => setPhase("revealed"), 1650);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <div className="gift-page">
      <header className="gift-page-header"><Brand /><span><span className="gift-header-dot" /> A LITTLE SURPRISE FOR YOU</span></header>
      <main className="gift-page-main">
        <div className="gift-orb gift-orb-one" /><div className="gift-orb gift-orb-two" />
        {!gift ? (
          <div className="invalid-gift-card"><span className="invalid-gift-icon"><GiftIcon size={30} /></span><span className="section-overline">OOPS, SOMETHING&apos;S MISSING</span><h1>This gift link isn&apos;t quite right.</h1><p>Ask your friend to send you a fresh link, or make a surprise of your own.</p><Link href="/" className="gift-primary-button">Go to PrankBux <ArrowRight size={18} /></Link></div>
        ) : phase === "revealed" ? (
          <section className="reveal-card" aria-live="polite">
            <div className="confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <i key={index} style={{ left: `${4 + index * 5.3}%`, animationDelay: `${(index % 7) * 0.09}s` }} />)}</div>
            <div className="reveal-content"><span className="reveal-icon"><PartyPopper size={31} /></span><span className="reveal-overline">SURPRISE! HERE&apos;S THE REAL GIFT</span><h1>You&apos;ve been <span>pranked!</span></h1><p>No real Robux were sent. Your friend just wanted to make you smile — and maybe catch you off guard for a second.</p><div className="reveal-friend"><PlayerAvatar name={gift.username} src={gift.avatarUrl} className="reveal-avatar" /><div><span>THIS ONE WAS FOR</span><strong>@{gift.username}</strong></div><Heart size={20} fill="currentColor" /></div><Link href="/" className="gift-primary-button">Prank a friend back <ArrowRight size={18} /></Link><span className="reveal-signoff">Pass on the laugh. Keep it kind. ✳</span></div>
          </section>
        ) : (
          <section className="gift-opening-card" aria-live="polite">
            <div className="gift-opening-copy"><span className="gift-opening-kicker"><span /> SPECIAL DELIVERY</span><h1>Hey, <span>@{gift.username}</span>.<br />This one&apos;s for you.</h1><p>Someone put together a little surprise with your name on it. Ready to see what&apos;s inside?</p><div className="gift-for-player"><PlayerAvatar name={gift.username} src={gift.avatarUrl} className="gift-for-avatar" /><div><span>MADE JUST FOR</span><strong>{gift.displayName}</strong><small>@{gift.username}</small></div><Sparkles size={19} /></div>{gift.note && <div className="gift-personal-note"><span>A NOTE FOR YOU</span><p>“{gift.note}”</p></div>}<button className="gift-primary-button" type="button" onClick={() => setPhase("opening")} disabled={phase === "opening"}>{phase === "opening" ? <><span className="button-spinner dark-spinner" /> Unwrapping...</> : <>Open your surprise <ArrowRight size={19} /></>}</button><div className="gift-page-assurance"><ShieldCheck size={15} /> Fan-made prank experience. No login or payment needed.</div></div><div className="gift-opening-visual"><div className="gift-visual-top"><span>PRANKBUX PRESENTS</span><Sparkles size={18} /></div><div className="floating-gift-card"><span>YOUR SURPRISE</span><strong><span>◇</span>{gift.amount === "unlimited" ? <InfinityIcon size={50} strokeWidth={1.8} /> : amountLabel(gift.amount)}</strong><small>ROBUX SURPRISE</small></div><div className="gift-visual-bottom"><span>JUST FOR YOU</span><span>✳</span></div></div>
          </section>
        )}
        <div className="gift-page-under"><span><Heart size={16} /> Made to make somebody smile.</span><span>PrankBux is a fan-made parody, not affiliated with Roblox. No actual Robux are sent.</span></div>
      </main>
      <footer className="gift-page-footer"><span>© {new Date().getFullYear()} PrankBux</span><Link href="/">Make your own surprise <ArrowRight size={14} /></Link></footer>
    </div>
  );
}
