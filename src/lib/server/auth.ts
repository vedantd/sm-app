import { randomBytes, createHash } from "node:crypto";
export const SESSION = "samemove_session";
export const GOOGLE_STATE = "samemove_google";
export const settings = () => ({
  hostedDemo: process.env.SAMEMOVE_HOSTED_DEMO === "1" && process.env.SAMEMOVE_DEMO === "1",
  demo:
    (process.env.SAMEMOVE_DEMO === "1" && (process.env.VERCEL !== "1" || process.env.SAMEMOVE_HOSTED_DEMO === "1")) ||
    (process.env.SAMEMOVE_DEMO === undefined &&
      process.env.NODE_ENV === "development" &&
      !process.env.GOOGLE_CLIENT_ID),
  google:
    process.env.SAMEMOVE_DEMO !== "1" &&
    !!(
      process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.NEXT_PUBLIC_APP_URL
    ),
});
export const random = () => randomBytes(32).toString("base64url");
export const pkce = (secret: string) =>
  createHash("sha256").update(secret).digest("base64url");
export const origin = () =>
  new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").origin;
export const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: origin().startsWith("https:"),
  path: "/",
});
