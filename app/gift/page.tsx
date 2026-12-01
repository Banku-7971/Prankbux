import type { Metadata } from "next";
import GiftExperience from "@/components/GiftExperience";
import { parseGiftParams } from "@/lib/gifts";

export const metadata: Metadata = {
  title: "A surprise for you — PrankBux",
  description: "Someone made a little surprise for you. Open it to see the reveal!",
};

type GiftPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function GiftPage({ searchParams }: GiftPageProps) {
  const gift = parseGiftParams(await searchParams);
  return <GiftExperience gift={gift} />;
}
