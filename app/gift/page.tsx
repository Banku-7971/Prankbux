import { redirect } from "next/navigation";

// Older gift URLs lead to the current visual-only experience instead of an
// outdated page or a claim that a real transfer took place.
export default function LegacyGiftPage() {
  redirect("/");
}
