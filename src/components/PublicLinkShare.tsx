"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import { CopyField } from "./social/Controls";
import { isIOS, shareTargets, shareText, withSource } from "@/lib/share-links";

const aborted = (e: unknown) => e instanceof Error && e.name === "AbortError";

/** Every way to post a public link: the native share sheet, app deep links, and a story image for Instagram/Snapchat. */
export function PublicLinkShare({
  linkId,
  link,
  creator,
  question,
  label = "Share link",
}: {
  linkId: string;
  link: string;
  creator?: string;
  question: string;
  label?: string;
}) {
  const text = shareText(creator, question);
  const ios = typeof navigator !== "undefined" && isIOS(navigator.userAgent);
  const targets = shareTargets(text, link, ios);
  const [status, setStatus] = useState("");
  const [story, setStory] = useState<{ id: string; file?: File; failed?: boolean }>();
  const [pending, setPending] = useState<string>();
  const request = useRef<{ id: string; controller: AbortController } | null>(null);
  const file = story?.id === linkId ? story.file : undefined;
  const preparing = pending === linkId;
  const failed = story?.id === linkId && story.failed;
  // No image work for users copying a link or opening WhatsApp. Prepare on
  // expansion so the eventual native-share tap does not await the network.
  useEffect(() => () => {
    request.current?.controller.abort();
    request.current = null;
  }, [linkId]);

  async function prepareImage() {
    if (file || request.current?.id === linkId) return;
    request.current?.controller.abort();
    const controller = new AbortController();
    request.current = { id: linkId, controller };
    setPending(linkId);
    setStory(undefined);
    try {
      const r = await fetch("/c/" + linkId + "/story", { signal: controller.signal });
      if (!r.ok) throw new Error("Image unavailable");
      const blob = await r.blob();
      if (!controller.signal.aborted) setStory({ id: linkId, file: new File([blob], "samemove-position.png", { type: "image/png" }) });
    } catch {
      if (!controller.signal.aborted) setStory({ id: linkId, failed: true });
    } finally {
      if (request.current?.controller === controller) {
        request.current = null;
        setPending(undefined);
      }
    }
  }

  async function shareLink() {
    setStatus("");
    if (!navigator.share) {
      setStatus("Your browser can't open the share sheet. Pick an app below or copy the link.");
      return;
    }
    try {
      await navigator.share({ title: "SameMove", text, url: withSource(link, "native") });
    } catch (e) {
      if (!aborted(e)) setStatus("Sharing didn't open. Pick an app below or copy the link.");
    }
  }

  async function shareImage(file: File) {
    setStatus("");
    const storyLink = withSource(link, "story");
    const copied = navigator.clipboard?.writeText(storyLink).then(
      () => true,
      () => false,
    );
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: text + " " + storyLink });
        setStatus(
          (await copied)
            ? "Link copied. In Instagram or Snapchat, add a Link sticker and paste it."
            : "Add a Link sticker and paste " + storyLink,
        );
        return;
      } catch (e) {
        if (aborted(e)) return;
        // Fall through to downloading if the native sheet fails.
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(
      (await copied)
        ? "Image saved and link copied. Post the image to your story and paste the link in a Link sticker."
        : "Image saved. Post it to your story with a Link sticker to " + storyLink,
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 share-primary-actions"><a className="chip public-whatsapp" rel="noreferrer" target="_blank" href={targets.wa}>
        WhatsApp
      </a><button className="chip flex-1 whitespace-nowrap" onClick={()=>void shareLink()}>Share…</button></div>
      <CopyField label={label} value={link} copyValue={withSource(link, "copy")} />
      <details className="reveal-more" onToggle={e => { if (e.currentTarget.open) void prepareImage(); }}>
        <summary>More sharing options</summary>
        <div className="reveal-more-body">
          <div className="grid gap-2">
            <Button variant="secondary" disabled={preparing} onClick={() => file ? void shareImage(file) : void prepareImage()}>
              {preparing ? "Making image…" : failed ? "Retry image" : "Share as image"}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Share to an app">
            <a className="chip" href={targets.sms}>Messages</a>
            <a className="chip" rel="noreferrer" target="_blank" href={targets.x}>X</a>
            <a className="chip" rel="noreferrer" target="_blank" href={targets.tg}>Telegram</a>
            <a className="chip" href={targets.mail}>Email</a>
          </div>
          <p className="sub text-xs">Instagram and Snapchat: use Share as image, then add the link with a Link sticker.</p>
        </div>
      </details>
      {status && (
        <p className="sub" role="status">
          {status}
        </p>
      )}
    </div>
  );
}
