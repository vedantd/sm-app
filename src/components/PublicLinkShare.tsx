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
  const [preparing, setPreparing] = useState(false);
  const story = useRef<Promise<File | undefined> | null>(null);
  // Fetch the story image ahead of the tap: Safari drops the share permission if the tap waits on a network request.
  useEffect(() => {
    story.current = fetch("/c/" + linkId + "/story")
      .then((r) => (r.ok ? r.blob() : undefined))
      .then((b) => (b ? new File([b], "samemove-position.png", { type: "image/png" }) : undefined))
      .catch(() => undefined);
  }, [linkId]);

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

  async function shareImage() {
    if (preparing) return;
    setStatus("");
    const storyLink = withSource(link, "story");
    const copied = navigator.clipboard?.writeText(storyLink).then(
      () => true,
      () => false,
    );
    setPreparing(true);
    const file = await (story.current ?? Promise.resolve(undefined));
    setPreparing(false);
    if (!file) {
      setStatus("Couldn't make the image. Try again in a moment.");
      return;
    }
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: text + " " + storyLink });
        setStatus(
          (await copied)
            ? "Link copied. In Instagram or Snapchat, add a Link sticker and paste it."
            : "Add a Link sticker and paste " + storyLink,
        );
      } catch (e) {
        if (!aborted(e)) setStatus("Sharing didn't open. The image is downloading instead.");
        else return;
      }
      return;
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
      <details className="reveal-more">
        <summary>More sharing options</summary>
        <div className="reveal-more-body">
          <div className="grid gap-2">
            <Button variant="secondary" disabled={preparing} onClick={() => void shareImage()}>
              {preparing ? "Making image…" : "Share as image"}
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
