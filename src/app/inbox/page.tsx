import { ChatInbox } from "@/components/social/ChatInbox";
import { ChallengeActivity } from "@/components/ChallengeActivity";
import { v1Mode } from "@/lib/api/compat";
export default async function Inbox({searchParams}:{searchParams:Promise<{legacy?:string}>}) {
  return !v1Mode || (await searchParams).legacy==="1" ? <ChatInbox /> : <ChallengeActivity />;
}
