import type { ReactNode } from "react";
import { Rook } from "./Rook";
import { Sparkle } from "./Sparkles";

/** A visual scanning state, not a simulated engine result. Real progress is
 * supplied by the import or discovery API below the decorative illustration. */
export function DiscoveryLoader({title,children,compact=false}:{
  title:string;children:ReactNode;compact?:boolean;
}) {
  return <div className={"discovery-loader"+(compact?" discovery-loader-compact":"")}>
    <div className="discovery-illustration" aria-hidden="true">
      <div className="discovery-checker">
        {Array.from({length:16},(_,i)=><span key={i} className={(i+Math.floor(i/4))%2?"dark":"light"}/>)}
        <span className="discovery-sweep"/>
      </div>
      <Rook color="violet" eyes="cool" size={47} className="discovery-rook"/>
      <span className="discovery-spark"><Sparkle size={24}/></span>
    </div>
    <div className="discovery-loader-copy"><strong>{title}</strong>{children}</div>
  </div>;
}
