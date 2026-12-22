"use client";
import Link from "next/link";
import Image from "next/image";
import { boardSvg } from "@/lib/board-svg";
import { positionHref, publicProfileHref, type PublicPosition } from "@/lib/public-social";

export function PublicPositionCard({ position: p, showCreator = true }: { position: PublicPosition; showCreator?: boolean }) {
  const board = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(boardSvg(p.fen, p.sideToMove));
  return (
    <article className="public-position-card">
      {showCreator && <Link href={publicProfileHref(p.creator)} className="text-sm font-bold underline underline-offset-2">@{p.creator}</Link>}
      <Link href={positionHref(p)} className="public-position-main">
        <Image src={board} width={104} height={104} unoptimized alt={`Chess position, ${p.sideToMove === "w" ? "White" : "Black"} to move`} className="public-board-thumb" />
        <div className="min-w-0 flex-1 space-y-2">
          {p.collection&&<p className="text-xs font-bold text-ink/70 break-words">{p.collection}</p>}
          <h3 className="font-extrabold leading-snug break-words">{p.question}</h3>
          <p className="sub">{p.challengeMode === "engine" ? "Prove your idea · " : ""}Move {p.moveNumber} · {p.sideToMove === "w" ? "White" : "Black"} to move</p>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-full bg-violet-soft px-2 py-1">{p.plays.toLocaleString()} played</span>
            <span className="underline underline-offset-2">{p.own ? "Results" : p.played ? "See your move" : "Play →"}</span>
          </div>
        </div>
      </Link>
    </article>
  );
}
