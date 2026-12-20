import { Button } from "@/components/Button";
import { publicProfileHref } from "@/lib/public-social";
import { v1Mode } from "@/lib/api/compat";

export function ProfileVisibility({ handle }: { handle: string }) {
  if (!v1Mode) return null;
  return <section className="account-section space-y-3">
    <h2>Your profile</h2>
    <p className="sub">Your username, followers and published positions are public. Your imported games, private shares and chats stay private.</p>
    <Button href={publicProfileHref(handle)} variant="lime">Open profile</Button>
  </section>;
}
