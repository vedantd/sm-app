import Image from "next/image";

/** Decorative provider identity; keep the adjacent visible provider label. */
export function ProviderIcon({provider}: {provider?: string}) {
  if (provider !== "chesscom" && provider !== "lichess") return null;
  return <Image src={`/providers/${provider}.svg`} alt="" aria-hidden="true"
    title={provider === "chesscom" ? "Chess.com" : "Lichess"} data-provider={provider} className="provider-icon" width={24} height={24} unoptimized/>;
}
