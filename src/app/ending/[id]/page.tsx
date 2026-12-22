"use client";
import { use } from "react";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Button } from "@/components/Button";
import { Replay } from "@/components/Replay";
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
            <h1 className="title ui-identity !text-3xl">
              @{c.creator}’s <em>game.</em>
            </h1>
          }
          challenge={c}
          viewer={attempt!.playerId}
          initial={line === "leo" ? "sample-leo" : undefined}
        >
          <SendBack />
        </Replay>
      )}
    </ChallengeAccess>
  );
}
function SendBack() {
  return <Button href={useSendBack()}>Send one back</Button>;
}
