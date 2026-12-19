"use client";
import { use } from "react";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Button } from "@/components/Button";
import { Flow } from "@/components/Flow";
import { Replay } from "@/components/Replay";
export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ line?: string }>;
}) {
  const { id } = use(params),
    { line } = use(searchParams);
  return (
    <ChallengeAccess id={id}>
      {(c, attempt) => (
        <Flow back={"/reveal/" + id}>
          <h1 className="title !text-3xl">
            {c.creator}’s <em>game.</em>
          </h1>
          <Replay
            challenge={c}
            viewer={attempt!.playerId}
            initial={line === "leo" ? "sample-leo" : undefined}
          />
          <Button href="/games">Send one back ↗</Button>
        </Flow>
      )}
    </ChallengeAccess>
  );
}
