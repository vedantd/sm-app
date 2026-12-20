import type { Metadata } from "next";
import { Flow } from "@/components/Flow";
import { CONTACT_EMAIL, LegalSection } from "@/components/Legal";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <Flow back="/">
      <h1 className="title">
        Privacy<em>.</em>
      </h1>
      <p className="sub">SameMove is a small private beta. This page says plainly what it keeps and why.</p>
      <LegalSection title="What we store">
        <ul>
          <li>Your Google account ID, used only to sign you in. We don’t ask Google for your email address or contacts, and we don’t keep your Google name or photo.</li>
          <li>Your SameMove username and any Chess.com or Lichess usernames you enter to import games.</li>
          <li>Games you import, positions you publish, the moves you lock in, and messages and reactions you post.</li>
          <li>Friends, groups, blocks, notification preferences and reports you file.</li>
          <li>A sign-in cookie, and short-lived records used for rate limiting and security.</li>
          <li>Aggregate counts of invitation opens, move selections, sign-in starts and completed moves. The selection counter does not store the selected move, a visitor ID or device information. We use first-party activity totals to improve the beta.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Who sees it">
        <p>Your username is visible to other players. A position you publish is visible to the friends, groups or link holders you send it to. Moves and comments on a position are shown only to people allowed to see that position, and only after they have played it themselves.</p>
      </LegalSection>
      <LegalSection title="Engine analysis">
        <p>Move grading runs Stockfish inside your own browser. The grades are not sent to or stored on our servers.</p>
      </LegalSection>
      <LegalSection title="Services we use">
        <p>Google for sign-in, Vercel to host the app, Railway to host the database, and the public Chess.com and Lichess APIs to fetch games you ask us to import. We have no ads and no third-party analytics.</p>
      </LegalSection>
      <LegalSection title="Deleting your data">
        <p>Use Settings, then Delete account. This removes your account, your games, positions, moves, comments and memberships. Copies can remain in database backups until those backups expire. Moderation reports filed by others about you may be kept.</p>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Questions or requests: <a className="underline" href={"mailto:" + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>
        </p>
      </LegalSection>
    </Flow>
  );
}
