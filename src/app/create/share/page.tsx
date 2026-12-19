"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { useApp } from "@/lib/store";

export default function SharePage() {
  const router = useRouter();
  const { draft, publishDraft } = useApp();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  const published = useRef(false);

  useEffect(() => {
    if (!draft) {
      router.replace("/create/find");
      return;
    }
    if (published.current) return;
    published.current = true;
    const challenge = publishDraft();
    if (challenge) setPublishedId(challenge.token);
  }, [draft, publishDraft, router]);

  if (!draft) {
    return (
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center">Loading…</div>
      </PhoneShell>
    );
  }

  const token = publishedId || draft.token;
  const link = `samemove.app/c/${token}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`https://${link}`);
    } catch {
      /* mock ok */
    }
    setCopied(true);
    setSheetOpen(true);
  }

  return (
    <PhoneShell>
      <TopBar center={<Logo />} />
      <div className="relative flex flex-1 flex-col px-5 pb-8 pt-6">
        <h1 className="text-center text-[42px] font-extrabold leading-none tracking-tight">
          Link{" "}
          <span className="font-display italic font-bold">ready.</span>
        </h1>
        <p className="mt-4 text-center text-[20px] font-extrabold text-ink">
          {draft.question || "What would you play?"}
        </p>

        <div className="mx-auto mt-8 w-full max-w-sm rounded-2xl border-[2.5px] border-ink bg-violet-soft px-4 py-5 text-center shadow-hard animate-pop">
          <p className="font-mono text-[18px] font-bold">{link}</p>
        </div>
        <p className="mt-4 text-center text-[14px] font-medium text-ink/65">
          Send it to a friend or your group chat.
        </p>

        {copied && (
          <p className="mt-3 text-center text-[14px] font-extrabold text-violet-ink animate-pop">
            Copied! Paste it into your group chat.
          </p>
        )}

        <div className="mt-auto space-y-3">
          <Button onClick={() => setSheetOpen(true)}>Share challenge</Button>
          <Button href="/inbox" variant="ghost" className="!py-2">
            Done
          </Button>
        </div>

        {sheetOpen && (
          <div className="absolute inset-0 z-30 flex flex-col justify-end bg-ink/35">
            <div className="animate-slideUp rounded-t-[28px] border-t-[3px] border-ink bg-cream px-5 pb-8 pt-4 shadow-hard">
              <div className="mx-auto mb-4 h-1 w-12 rounded-full bg-ink/25" />
              <p className="mb-4 text-center text-[18px] font-extrabold">
                Share challenge
              </p>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Messages", emoji: "💬" },
                  { label: "WhatsApp", emoji: "🟢" },
                  { label: "Copy link", emoji: "🔗" },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      if (item.label === "Copy link") copyLink();
                      else setCopied(true);
                    }}
                    className="flex flex-col items-center gap-2 rounded-2xl border-[2.5px] border-ink bg-white px-2 py-4 font-bold shadow-hard-sm active:translate-y-[1px]"
                  >
                    <span className="text-2xl" aria-hidden>
                      {item.emoji}
                    </span>
                    <span className="text-[12px]">{item.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="mt-5 w-full text-center text-[14px] font-bold"
                onClick={() => setSheetOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </PhoneShell>
  );
}
