import { ShieldCheck } from "lucide-react";

// Safe to show without a verified session: no dashboard data is rendered while
// the access store is unreachable, and a failed check never clears a cookie.
export default function AccessCheck({ checking, onRetry, retryHref }: {
  checking: boolean;
  onRetry?: () => void;
  retryHref?: string;
}) {
  return <main className="access-page">
    <div className="access-ambient" aria-hidden="true" />
    <div className="access-card" role="status">
      <div className="access-mark"><ShieldCheck size={25} strokeWidth={2.15} aria-hidden="true" /></div>
      <span className="access-eyebrow">PRIVATE ACCESS</span>
      <h1>{checking ? "Checking saved access…" : "Can’t verify access right now."}</h1>
      <p className="access-description">{checking
        ? "Checking whether this browser is already signed in."
        : "Your saved sign-in has not been cleared. The access service may be temporarily unavailable. Please try again."}</p>
      {!checking && (onRetry
        ? <button className="access-primary" type="button" onClick={onRetry}>Try again</button>
        : <a className="access-primary" href={retryHref || "/"}>Try again</a>)}
    </div>
  </main>;
}
