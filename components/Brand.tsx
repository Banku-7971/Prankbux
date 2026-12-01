import Link from "next/link";
import { Sparkles } from "lucide-react";

export default function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className={`brand ${compact ? "brand-compact" : ""}`} aria-label="PrankBux home">
      <span className="brand-mark" aria-hidden="true"><Sparkles size={20} strokeWidth={2.6} /></span>
      <span className="brand-word">prank<span>bux</span><span className="brand-period">.</span></span>
    </Link>
  );
}
