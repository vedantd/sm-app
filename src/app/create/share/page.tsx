"use client";
import { use, useState } from "react";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { Notice, Feedback } from "@/components/Flow";
import { TwinRooks } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { unavailable } from "@/lib/challenges";
export default function SharePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { sent } = useApp();
  const { token } = use(searchParams);
  const c = token ? sent.find((s) => s.token === token) : sent[0];
  const [copied, setCopied] = useState(false),
    [error, setError] = useState(""),
    [sheet, setSheet] = useState(false);
  if (!c || unavailable(c))
    return (
      <Notice title="No active link" href="/inbox" action="My challenges">
        Create a challenge or pick an active one to share again.
      </Notice>
    );
  const link = window.location.origin + "/c/" + c.token;
  const text = "What would you play? One move. No engine. No retries.";
  async function copy() {
    setError("");
    setCopied(false);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setSheet(false);
    } catch {
      setError("Select the link above and copy it manually.");
      setSheet(false);
    }
  }
  async function share() {
    setError("");
    if (!navigator.share) {
      setSheet(true);
      return;
    }
    try {
      await navigator.share({ title: "SameMove", text, url: link });
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) setSheet(true);
    }
  }
  return (
    <PhoneShell bg="lime">
      <TopBar center={<Logo />} />
      <main className="flow text-center">
        <h1 className="title mt-5">
          Link <em>ready.</em>
        </h1>
        <div className="relative my-auto grid min-h-40 place-items-center">
          <div className="checker-band absolute -inset-x-10 h-[72px] -rotate-6 border-y-2 border-ink" />
          <div className="panel relative flex rotate-3 !bg-violet">
            <TwinRooks size={96} />
          </div>
        </div>
        <div className="panel !bg-cream text-left">
          <p className="text-xl font-bold">{c.question}</p>
          <input
            aria-label="Challenge link"
            readOnly
            className="mt-2 w-full bg-transparent py-2 font-mono text-sm"
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <button className="chip mt-1" onClick={copy}>
            {copied ? "✓ Copied!" : "Copy link"}
          </button>
        </div>
        <Feedback error={error} />
        <p className="sub">
          Local preview · Open this link in a second tab of this browser and use
          another username. Other devices can’t load it yet.
        </p>
        <div className="foot">
          <Button onClick={share}>Share challenge ↗</Button>
          <Button href={"/inbox/" + c.token} variant="ghost">
            View replies
          </Button>
        </div>
        {sheet && (
          <div className="fixed inset-0 z-30 flex flex-col justify-end bg-ink/35 sm:items-center sm:justify-center">
            <div
              role="dialog"
              aria-label="Share challenge"
              className="max-h-[90dvh] overflow-auto sm:w-[460px] sm:rounded-3xl sm:border-[3px] space-y-4 rounded-t-[28px] border-t-[3px] border-ink bg-cream p-5 animate-slideUp"
            >
              <h2 className="text-xl font-bold">Share challenge</h2>
              <p className="sub">This local link only works in this browser.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <a
                  className="chip"
                  href={"sms:?body=" + encodeURIComponent(text + " " + link)}
                >
                  Messages
                </a>
                <a
                  className="chip"
                  rel="noreferrer"
                  target="_blank"
                  href={
                    "https://wa.me/?text=" +
                    encodeURIComponent(text + " " + link)
                  }
                >
                  WhatsApp
                </a>
                <button className="chip" onClick={copy}>
                  Copy link
                </button>
              </div>
              <Button variant="ghost" onClick={() => setSheet(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </main>
    </PhoneShell>
  );
}
