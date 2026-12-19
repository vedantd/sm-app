"use client";

import { useMemo } from "react";
import { getChallenge, type Challenge } from "./mock-data";
import { useApp } from "./store";

export function useChallenge(idOrToken: string): Challenge | undefined {
  const { created } = useApp();
  return useMemo(() => {
    const fromCreated = created.find(
      (c) => c.id === idOrToken || c.token === idOrToken,
    );
    return fromCreated ?? getChallenge(idOrToken);
  }, [created, idOrToken]);
}
