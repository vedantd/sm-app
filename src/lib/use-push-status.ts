"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { deviceContext, isSubscribed, pushState, thisDeviceTag, type PushState } from "./push";
import type { DeviceContext } from "./device";

/** Push support, permission and subscription for this browser. `state` stays null until the first check finishes. */
export function usePushStatus() {
  const [ctx, setCtx] = useState<DeviceContext | null>(null);
  const [state, setState] = useState<PushState | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [tag, setTag] = useState<string>();
  const live = useRef(true);
  const sync = useCallback(async () => {
    const next = pushState();
    const on = await isSubscribed();
    const nextTag = on ? await thisDeviceTag() : undefined;
    if (!live.current) return;
    setState(next);
    setSubscribed(on);
    setTag(nextTag);
  }, []);
  useEffect(() => {
    live.current = true;
    setCtx(deviceContext());
    void sync();
    return () => {
      live.current = false;
    };
  }, [sync]);
  return { ctx, state, subscribed, tag, sync };
}
