"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { v1Mode } from "@/lib/api/compat";
import { publicProfile, publicProfileHref } from "@/lib/public-social";

/** A private friend profile only links to a public profile if the owner opted in. */
export function PublicProfileLink({ handle }: { handle: string }) {
  const [visible, setVisible] = useState<string>();
  useEffect(() => {
    if (!v1Mode) return;
    const controller = new AbortController();
    publicProfile(handle, "recent", 0, controller.signal).then(p => { if (!controller.signal.aborted) setVisible(p.enabled ? handle : undefined); }).catch(() => {});
    return () => controller.abort();
  }, [handle]);
  return visible === handle ? <Button variant="secondary" href={publicProfileHref(handle)}>View public profile</Button> : null;
}
