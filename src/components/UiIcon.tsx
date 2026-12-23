import type { SVGProps } from "react";

type Icon = "external" | "up" | "chevron" | "play" | "pause" | "flip" | "share";
const paths: Record<Icon, React.ReactNode> = {
  share: <path d="M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7"/>,
  external: <><path d="M7 17 17 7M7 7h10v10"/></>,
  up: <path d="M12 19V5m-6 6 6-6 6 6"/>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  play: <path d="m8 5 12 7-12 7Z" fill="currentColor" stroke="none"/>,
  pause: <><path d="M9 5v14M15 5v14" strokeWidth="3"/></>,
  flip: <path d="M8 19V5m-4 4 4-4 4 4m4-4v14m-4-4 4 4 4-4"/>,
};
export function UiIcon({name,...props}: SVGProps<SVGSVGElement> & {name: Icon}) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>{paths[name]}</svg>;
}
