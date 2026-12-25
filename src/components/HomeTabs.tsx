import { discoverEnabled } from "@/lib/launch-features";
import Link from "next/link";

export function HomeTabs({ current }: { current: "home" | "discover" }) {
  if(!discoverEnabled)return null;
  return <nav className="home-switch" aria-label="Home views">
    <Link href="/home" aria-current={current === "home" ? "page" : undefined}>For you</Link>
    <Link href="/discover" aria-current={current === "discover" ? "page" : undefined}>Discover</Link>
  </nav>;
}
