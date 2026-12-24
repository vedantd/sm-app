import type { SVGProps } from "react";

type Icon = "external" | "up" | "chevron" | "play" | "replay" | "pause" | "flip" | "share" | "bell" | "close" | "check" | "arrow" | "flame" | "responses";
const paths: Record<Icon, React.ReactNode> = {
  responses: <path d="M3 17V10M9 17V5M15 17V8M21 17H1"/>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6"/>,
  flame: <path d="M12 3c2 5-1 6 2 9 1-2 3-3 3-5 3 4 4 7 2 10a8 8 0 0 1-14-1c-2-5 3-7 7-13Z"/>,
  share: <path d="M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7"/>,
  external: <><path d="M7 17 17 7M7 7h10v10"/></>,
  up: <path d="M12 19V5m-6 6 6-6 6 6"/>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  play: <path d="m8 5 12 7-12 7Z" fill="currentColor" stroke="none"/>,
  replay: <><path d="M3 11a9 9 0 1 1 3 7M3 4v7h7"/></>,
  pause: <><path d="M9 5v14M15 5v14" strokeWidth="3"/></>,
  flip: <path d="M8 19V5m-4 4 4-4 4 4m4-4v14m-4-4 4 4 4-4"/>,
};
export function UiIcon({name,...props}: SVGProps<SVGSVGElement> & {name: Icon}) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>{paths[name]}</svg>;
}
