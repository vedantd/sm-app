# Social UX polish

Based on production main `aedb22f`. No database migration or change to the one-attempt contract.

## Navigation and conversation model

- Inbox, Discover, Send, Results, Friends. Send is the central mobile action. Chat detail uses the full mobile screen; back returns to Inbox. Desktop retains the split list/conversation pane.
- One chronological timeline per person or group, containing ordinary messages, shared-position cards and quoted position replies. Replies from Reveal or Results deep-link to the exact share and select its authorized reply composer. No extra discussion screen.
- Separate drafts for ordinary chat and each position reply within the currently open conversation. Revoked/unavailable threads cannot silently turn an intended reply into a general message. The backend remains authoritative for conversation and spoiler permissions.
- Chat header opens player/group details, where mute and management controls live. A compact Positions drawer jumps to cards in the current conversation. No engine grades on message cards; actual move comparisons and evaluations remain in Results/Reveal.
- Inbox new-chat picker stays inside Inbox; new-group creation uses the existing group flow. All/Unread/Direct/Groups filters and compact incoming-turn queue. Extra Activity only shows updates that aren't already represented by chats, Results or friend requests. Marking these read does not mark unrelated activity read.
- Public profile share actions and private friend invite link are distinct, with full URLs only shown when requested or clipboard fallback is needed. Follow does not imply friendship.

## Verification

Use the existing CI workflows with synthetic OAuth identities, disposable Postgres, and Chromium desktop/mobile viewport sessions. The public production site must use real Google identities. No test-auth bypass or production-seeded users.

The browser regression exercises the full existing sharing/group/public flow plus position-reply continuation, separate message/reply drafts, protected group spoilers, friend-only personal chat, and the Inbox contact picker.
