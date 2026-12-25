"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PageLoading, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { restoreMove } from "@/lib/pending-move";
import { v1Mode, v1Request } from "@/lib/api/compat";
import { destination } from "@/lib/navigation";
import { errorText } from "@/lib/errors";
import { InAppNotice } from "@/components/InAppNotice";

function SignInInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = destination(params.get("next") || (v1Mode ? "/home" : "/inbox"));
  const app = useApp();
  const { user, google, needsName, guest } = app;
  const demo = !v1Mode && app.demo;
  const [picked,setPicked]=useState<{san:string; creator?:string}>();
  useEffect(()=>{
    if(!v1Mode || guest)return;
    const [path,query]=next.split("?");
    const token=path.match(/^\/(?:c|play|inbox\/position|daily)\/([a-zA-Z0-9_-]+)$/)?.[1];
    const uci=new URLSearchParams(query).get("move");
    if(!token||!uci)return;
    const controller=new AbortController();
    const endpoint=path.startsWith("/daily/") ? "/public/puzzles/" : "/shares/";
    v1Request<{fen:string;creator?:string}>(endpoint+token,"GET",undefined,undefined,controller.signal).then(preview=>{
      const move=restoreMove(preview.fen,uci);
      if(move&&!controller.signal.aborted)setPicked({san:move.san,creator:preview.creator});
    }).catch(()=>{});
    return()=>controller.abort();
  },[next,guest]);

  function continueGoogle() {
    if (user && !guest) return router.push(next);
    if (needsName) return router.push(`/username?next=${encodeURIComponent(next)}`);
    if (google) {
      window.location.assign(
        (v1Mode ? (guest ? "/api/v1/auth/google/start?purpose=claim&next=" : "/api/v1/auth/google/start?next=") : "/api/auth/google?next=") + encodeURIComponent(next),
      );
      return;
    }
    if (!demo && !needsName) return;
    router.push(`/username?next=${encodeURIComponent(next)}`);
  }

  function existingUsername() {
    if (user) {
      router.push(next);
      return;
    }
    router.push(`/username?mode=return&next=${encodeURIComponent(next)}`);
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href="/">
            ←
          </IconButton>
        }
        center={<Logo />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-2">
        <div className="relative my-6 flex items-center justify-center">
          <div className="checker-band absolute inset-x-[-1.25rem] top-1/2 h-9 -translate-y-1/2 border-y-[3px] border-ink" />
          <div className="relative z-10 grid h-40 w-40 place-items-center rounded-full border-[3px] border-ink bg-violet shadow-hard animate-float">
            <Rook color="lime" size={92} eyes="wow" />
          </div>
        </div>

        <h1 className="text-center text-[clamp(34px,10vw,48px)] font-extrabold leading-[0.95] tracking-tight text-ink">
          {guest ? "Save your" : /^(?:\/play\/|\/c\/|\/inbox\/position\/|\/daily\/)/.test(next) ? "Your" : "Find your"} <span className="font-display italic font-bold">{guest ? "moves." : /^(?:\/play\/|\/c\/|\/inbox\/position\/|\/daily\/)/.test(next) ? "move." : "highlights."}</span>
        </h1>
        <p className="mx-auto mt-4 max-w-[280px] text-center text-[15px] font-medium leading-snug text-ink/70">
          {guest ? "Connect Google to keep your guest moves and create your own positions." : /^(?:\/play\/|\/c\/|\/inbox\/position\/|\/daily\/)/.test(next)
            ? picked ? `Sign in to lock in ${picked.san} and see ${picked.creator ? "@"+picked.creator+"’s move" : "the community results"}.` : "Sign in to make your move. We’ll bring you right back to the board."
            : "Sign in to discover the standout moves in your own chess games."}
        </p>

        <div className="mt-auto pt-6 space-y-4">
          {google && <InAppNotice />}
          {params.get("error") && (
            <p className="feedback" role="alert">
              {errorText(params.get("error") || "OAUTH_CANCELLED")}
            </p>
          )}
          <p className="sub text-center">
            {google
              ? "Sign in securely with Google."
              : demo
                ? "Demo mode · Test accounts only."
                : "Sign-in is unavailable right now."}
          </p>
          <Button
            variant="white"
            disabled={!google && !demo && !needsName}
            onClick={continueGoogle}
          >
            {google && <GoogleMark />}
            {google
              ? "Continue with Google"
              : demo
                ? "Create a demo profile"
                : "Pick a username"}
          </Button>
          {guest && <button className="w-full text-sm font-bold underline" onClick={async()=>{await app.signOut();router.replace("/sign-in?next="+encodeURIComponent(next));}}>Sign out to use an existing account</button>}
          {demo && (
            <button
              type="button"
              onClick={existingUsername}
              className="w-full text-center text-[15px] font-bold text-ink"
            >
              I already have a demo username
            </button>
          )}
        </div>
      </div>
    </PhoneShell>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path
        fill="#EA4335"
        d="M9 7.2v3.4h4.7c-.2 1.1-.8 2-1.7 2.6l2.7 2.1c1.6-1.5 2.5-3.7 2.5-6.3 0-.6-.1-1.2-.2-1.8H9z"
      />
      <path
        fill="#34A853"
        d="M4.1 10.7a5.3 5.3 0 0 1 0-3.4L1.3 5.1a9 9 0 0 0 0 7.8l2.8-2.2z"
      />
      <path
        fill="#4A90E2"
        d="M9 17c2.4 0 4.4-.8 5.9-2.1l-2.7-2.1c-.8.5-1.8.9-3.2.9-2.4 0-4.5-1.6-5.2-3.9l-2.8 2.2C2.8 15.1 5.6 17 9 17z"
      />
      <path
        fill="#FBBC05"
        d="M9 1c1.3 0 2.5.5 3.4 1.3L14.8.1C13.2-.7 11.2-1 9-1 5.6-1 2.8.9 1.3 3.9l2.8 2.2C4.8 3.8 6.8 2.2 9 2.2"
        transform="translate(0 1)"
      />
    </svg>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SignInInner />
    </Suspense>
  );
}
