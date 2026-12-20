"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { boardSvg } from "@/lib/board-svg";
import { puzzleShelf, type PuzzleShelf as Shelf, type Puzzle } from "@/lib/community-puzzles";

function Card({ puzzle, daily }: {puzzle: Puzzle; daily: boolean}) {
  return <Link href={"/daily/" + puzzle.id} className={"home-action-card " + (daily ? "pending" : "")}>
    <Image src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(boardSvg(puzzle.fen, puzzle.sideToMove))} width={84} height={84} unoptimized alt={puzzle.sideToMove === "w" ? "White to move" : "Black to move"} className="public-board-thumb"/>
    <span className="home-action-text"><strong>{daily ? "Daily position" : "Community puzzle"}</strong><small>{puzzle.difficulty} · {puzzle.sideToMove === "w" ? "White" : "Black"} to move · Lichess</small></span>
    <span className="home-action-cta">{puzzle.played ? "Results →" : "Play →"}</span>
  </Link>;
}

export function PuzzleShelf({ dailyOnly = false }: {dailyOnly?: boolean}) {
  const [shelf, setShelf] = useState<Shelf>();
  useEffect(() => {
    const controller = new AbortController();
    puzzleShelf(controller.signal).then(s => { if (!controller.signal.aborted) setShelf(s); }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!shelf?.items.length) return null;
  return <section className="home-section" aria-label="Community puzzles">
    <div className="home-section-heading"><h2>{dailyOnly ? "Today's challenge" : "Play the community"}</h2>{dailyOnly && <Link href="/discover">Discover →</Link>}</div>
    <div className="home-action-list">{shelf.items.slice(0, dailyOnly ? 1 : 3).map((p,i) => <Card key={p.id} puzzle={p} daily={i===0}/>)}</div>
    {!dailyOnly && <p className="sub">Real positions from the Lichess puzzle database. One move, then compare with SameMove players.</p>}
  </section>;
}
