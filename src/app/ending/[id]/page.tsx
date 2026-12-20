"use client";
import { use } from "react";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Button } from "@/components/Button";
import { Replay } from "@/components/Replay";
import type { ChallengeView } from "@/lib/social-types";
import { useSendBack } from "@/lib/use-send-back";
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
    <ChallengeAccess key={id} id={id}>
      {(c, attempt) => (
        <Replay
          back={"/reveal/" + id}
          heading={
            <h1 className="title !text-3xl">
              @{c.creator}’s <em>game.</em>
            </h1>
          }
          challenge={c}
          viewer={attempt!.playerId}
          initial={line === "leo" ? "sample-leo" : undefined}
        >
          <SendBack c={c} />
        </Replay>
      )}
    </ChallengeAccess>
  );
}
function SendBack({ c }: { c: ChallengeView }) {
  return <Button href={useSendBack(c)}>Send one back</Button>;
}
