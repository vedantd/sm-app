"use client";

import { Button } from "@/components/Button";
import { Flow } from "@/components/Flow";
import { Rook } from "@/components/Rook";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Flow>
      <div className="my-auto space-y-5 text-center">
        <Rook size={112} color="coral" eyes="wow" className="mx-auto" />
        <h1 className="title">
          <em>Something broke.</em>
        </h1>
        <p className="sub">That didn’t load. Your games and moves are safe.</p>
        <Button onClick={() => retry()}>Try again</Button>
        <Button variant="ghost" href="/inbox">
          Go to your inbox
        </Button>
      </div>
    </Flow>
  );
}
