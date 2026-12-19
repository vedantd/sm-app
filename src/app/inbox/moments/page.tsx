"use client";
import Link from "next/link";
import { Flow } from "@/components/Flow";
import { Button } from "@/components/Button";
import { useApp } from "@/lib/store";
export default function Moments() {
  const { sent } = useApp();
  return (
    <Flow back="/inbox">
      <h1 className="title">
        My <em>positions.</em>
      </h1>
      {sent.map((c) => (
        <Link
          className="panel block space-y-2"
          key={c.token}
          href={"/inbox/" + c.token}
        >
          <p className="eyebrow">Move {c.moveNumber}</p>
          <strong className="text-lg">{c.question}</strong>
          <p className="sub">
            {c.revoked
              ? "Closed"
              : c.replies.length
                ? c.replies.length + " replies"
                : "Waiting for replies"}{" "}
            →
          </p>
        </Link>
      ))}
      {!sent.length && (
        <p className="sub">
          Positions you create will appear here, including share links.
        </p>
      )}
      <Button href="/games">Share a position ↗</Button>
    </Flow>
  );
}
