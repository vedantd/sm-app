import Link from "next/link";
import { UiIcon } from "./UiIcon";

/** One compact doorway to Responses, never another list of old positions. */
export function ResponseShortcut({count,recent=false}:{count:number;recent?:boolean}) {
  if(count<=0)return null;
  const title=count+" "+(recent?"new":"unread")+" "+(count===1?"response":"responses");
  return <section aria-label={recent?"Recent responses":"Unread responses"} className="home-section">
    <Link href="/responses" className="home-action-card" aria-label={title+" · View responses"}>
      <span className="home-response-shortcut-icon"><UiIcon name="responses" width="22" height="22"/></span>
      <span className="home-action-text"><strong>{title}</strong><small>{recent?"Received in the last 48 hours":"On your shared positions"}</small></span>
      <UiIcon name="chevron" width="18" height="18"/>
    </Link>
  </section>;
}
