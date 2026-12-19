import type { NextConfig } from "next";

// A Vercel production build must be deliberately configured as V1 or an isolated hosted demo.
if (process.env.VERCEL_ENV === "production" && process.env.NEXT_PUBLIC_SAMEMOVE_V1 !== "1" && process.env.SAMEMOVE_HOSTED_DEMO !== "1") {
  throw Error("Select SameMove V1 explicitly for production (NEXT_PUBLIC_SAMEMOVE_V1=1).");
}
if (process.env.VERCEL_ENV === "production" && process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1") {
  if (process.env.SAMEMOVE_HOSTED_DEMO === "1" || process.env.SAMEMOVE_DEMO === "1") {
    throw Error("Do not enable demo authentication in V1 production.");
  }
  if (!process.env.SAMEMOVE_API_ORIGIN?.startsWith("https://") || !process.env.SAMEMOVE_PUBLIC_ORIGIN?.startsWith("https://") ||
      process.env.NEXT_PUBLIC_APP_URL !== process.env.SAMEMOVE_PUBLIC_ORIGIN || (process.env.SAMEMOVE_BFF_SECRET?.length || 0) < 32) {
    throw Error("Configure V1 HTTPS origins, matching public app URL and BFF secret before building.");
  }
}
const nextConfig: NextConfig = {
  // Next's default unfurler list plus chat apps it misses, so link previews get metadata in the first HTML.
  htmlLimitedBots:
    /[\w-]-Google|Google-[\w-]|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|TelegramBot|Snapchat|Pinterest|Embedly|iframely|Mastodon|Bluesky|Cardyb|SignalBot|Viber|Google-InspectionTool/i,
  headers() {
    return [{source: "/:path*", headers: [
      {key: "Referrer-Policy", value: "no-referrer"},
      {key: "X-Content-Type-Options", value: "nosniff"},
      {key: "X-Frame-Options", value: "DENY"},
      {key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"},
      {key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()"},
    ]}, {
      // Engine filenames carry the Stockfish version (scripts/copy-engine.mjs), so an upgrade changes the URL.
      source: "/engine/:file*",
      headers: [{key: "Cache-Control", value: "public, max-age=31536000, immutable"}],
    }, {
      source: "/sw.js",
      headers: [
        {key: "Content-Type", value: "application/javascript; charset=utf-8"},
        {key: "Cache-Control", value: "no-cache, no-store, must-revalidate"},
        {key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'"},
        {key: "Service-Worker-Allowed", value: "/"},
      ],
    }];
  },
};
export default nextConfig;
