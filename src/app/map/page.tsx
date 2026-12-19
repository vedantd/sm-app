import { notFound } from "next/navigation";
import { MapChip } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { PhoneShell } from "@/components/PhoneShell";
import { MAYA_TOKEN } from "@/lib/mock-data";

const playFlow = [
  { href: `/c/${MAYA_TOKEN}`, label: "Invitation", active: true },
  { href: "/sign-in?next=/play/maya32", label: "Sign in" },
  { href: `/play/${MAYA_TOKEN}`, label: "Play a move" },
  { href: `/reveal/${MAYA_TOKEN}`, label: "Reveal" },
  { href: `/ending/${MAYA_TOKEN}`, label: "Game ending" },
  { href: `/ending/${MAYA_TOKEN}?line=leo`, label: "Other reply" },
];

const createFlow = [
  { href: "/create/find", label: "Find games", active: true },
  { href: "/create/moment/nightowl", label: "Pick a moment" },
  { href: "/create/question", label: "Question" },
  { href: "/create/share", label: "Share link" },
  { href: "/inbox", label: "Inbox" },
  { href: "/create/link", label: "Game link" },
  { href: "/responses", label: "Responses" },
  { href: "/responses/inbox-risk", label: "Sample replies" },
  { href: "/profile/settings", label: "Settings" },
  { href: "/people", label: "Friends" },
  { href: "/circles", label: "Create group" },
  { href: "/inbox/updates", label: "Updates" },
];

export default function ScreenMapPage() {
  if(process.env.NEXT_PUBLIC_SAMEMOVE_V1==="1")notFound();
  return (
    <PhoneShell bg="violet" className="wide">
      <div className="dashboard screen-map flex flex-1 flex-col px-5 pb-8 pt-2">
        <div className="mobile-only mb-6 flex justify-center">
          <Logo />
        </div>

        <h1 className="mb-6 text-center text-[42px] font-extrabold leading-none tracking-tight text-ink">
          Screen <span className="font-display italic font-bold">map.</span>
        </h1>

        <section className="mb-6">
          <p className="mb-3 font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/70">
            01 / PLAY MAYA&apos;S CHALLENGE
          </p>
          <div className="flex flex-col gap-2.5">
            {playFlow.map((item) => (
              <MapChip
                key={item.href + item.label}
                href={item.href}
                active={item.active}
              >
                {item.label}
              </MapChip>
            ))}
          </div>
        </section>

        <section className="mb-8">
          <p className="mb-3 font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/70">
            02 / SEND ONE BACK
          </p>
          <div className="flex flex-col gap-2.5">
            {createFlow.map((item) => (
              <MapChip
                key={item.href + item.label}
                href={item.href}
                active={item.active}
              >
                {item.label}
              </MapChip>
            ))}
          </div>
        </section>

        <p className="mt-auto text-center text-[13px] font-semibold text-ink/60">
          Select the logo for home. Finish a challenge to unlock its reveal.
        </p>
      </div>
    </PhoneShell>
  );
}
