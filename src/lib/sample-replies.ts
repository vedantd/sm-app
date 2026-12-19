import { challengeFromDraft, commitMove } from "./challenges";
import { mockGames } from "./mock-data";

// Keep the original walkthrough available without inventing replies on new links.
function sample() {
  const c = challengeFromDraft(
    { id: "sample", handle: "You" },
    {
      game: mockGames[0],
      plyIndex: 8,
      question: "Would you risk it?",
      note: "",
      includeLink: false,
    },
    "inbox-risk",
  );
  commitMove(c, { id: "sample-maya", handle: "Maya" }, "f3e5").read = true;
  commitMove(c, { id: "sample-leo", handle: "Leo" }, "e1g1").read = true;
  return c;
}
export const sampleReplies = sample();
