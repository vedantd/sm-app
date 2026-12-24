import type { Metadata } from "next";
import { Flow } from "@/components/Flow";
import { CONTACT_EMAIL, LegalSection } from "@/components/Legal";

export const metadata: Metadata = { title: "Terms" };

export default function Terms() {
  return (
    <Flow back="/">
      <h1 className="title">
        Terms<em>.</em>
      </h1>
      <p className="sub">SameMove is a free beta. By using it you agree to the following.</p>
      <LegalSection title="Fair play">
        <ul>
          <li>Each challenge allows one submission, which may include a short continuation. Don’t use outside engine assistance or ask someone else before submitting.</li>
          <li>Only import games you played, or games you have the right to share.</li>
          <li>Be decent in messages and groups. No harassment, threats, hate, sexual content or sharing someone’s personal details.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Moderation">
        <p>You can report players, positions, groups and messages from inside the app. We review reports and may remove content, close positions or sign out and delete accounts that break these rules.</p>
      </LegalSection>
      <LegalSection title="The beta">
        <p>Features may change, break or be removed, and data may be reset. The service is provided as is, without warranty. Chess.com and Lichess are separate services; SameMove is not affiliated with them.</p>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Questions or problems: <a className="underline" href={"mailto:" + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>
        </p>
      </LegalSection>
    </Flow>
  );
}
