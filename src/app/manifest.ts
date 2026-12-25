import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SameMove",
    short_name: "SameMove",
    description: "Discover your chess highlights and share them with friends.",
    start_url: process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1" ? "/home" : "/inbox",
    display: "standalone",
    background_color: "#FFF8E7",
    theme_color: "#FFF8E7",
    icons: [
      {src: "/favicon.ico", sizes: "any", type: "image/x-icon"},
      {src: "/icon", sizes: "512x512", type: "image/png", purpose: "any"},
      {src: "/apple-icon", sizes: "180x180", type: "image/png"},
    ],
  };
}
