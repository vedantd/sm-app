import type { MetadataRoute } from "next";

/** Link pages stay fetchable for link unfurlers; each one opts out of indexing in its own metadata. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/play/", "/reveal/", "/responses/", "/ending/", "/inbox", "/home", "/talk/", "/create/", "/profile"],
    },
  };
}
