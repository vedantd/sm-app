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
      <p className="sub">SameMove is currently in beta. This page says plainly what it keeps and why.</p>
      <LegalSection title="What we store">
        <ul>
          <li>Your Google account ID, used only to sign you in. We don’t ask Google for your email address or contacts, and we don’t keep your Google name or photo.</li>
          <li>Your SameMove username and any Chess.com or Lichess usernames you enter to import games.</li>
          <li>Games you import, positions you publish, the moves you lock in, and messages and reactions you post.</li>
          <li>Friends, followers and following, groups, blocks, notification preferences and reports you file.</li>
          <li>A sign-in cookie, and short-lived records used for rate limiting and security.</li>
          <li>Aggregate counts of invitation opens, move selections, sign-in starts and completed moves. The selection counter does not store the selected move, a visitor ID or device information. We use first-party activity totals to improve the beta.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Who sees it">
        <p>Your SameMove username, follower and following lists, and statistics for explicitly published positions are public, including to people without an account. Imported games, chess usernames, friends, private groups, and chats are not published on your profile. A position shared privately is visible only to eligible recipients; an external invitation link is accessible to people who have it. On unlisted and named sharing links, the creator and other people who play that same link can see submitted moves and optional reasoning after they submit. Publishing a position on your profile makes its board and question publicly discoverable, with the original move, replay and optional note revealed under the same one-attempt rules. You can remove individual positions from your public profile without revoking their existing share links.</p>
      </LegalSection>
      <LegalSection title="Engine analysis">
        <p>Prove your idea challenges and suggested moments from your imported games are analysed on our own servers with a fixed version of Stockfish. Nothing is sent to an outside engine service. For a Prove your idea response we store the engine’s replies, your move grades and which engine version produced them; the sender and eligible recipients see them only after you submit. Optional analysis you run after a reveal happens in your own browser and is not stored on our servers.</p>
      </LegalSection>
      <LegalSection title="Services we use">
        <p>Google for sign-in, Vercel to host the app, Railway to host the database, and the public Chess.com and Lichess APIs to fetch games you ask us to import. We have no ads and no third-party analytics.</p>
      </LegalSection>
      <LegalSection title="Guest play">
        <p>If you play as a guest, we store a nickname with a unique suffix, your moves, and a browser session cookie. Your guest profile is not publicly searchable. Recipients and creators can see your nickname and moves under the same link-audience rules as other players. You can delete guest data while your session is active, or link a new Google account to keep your moves.</p>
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
