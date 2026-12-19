import { Rook } from "@/components/Rook";
import { initialOf } from "@/lib/challenges";

export function ChatAvatar({
  group,
  title,
  small = false,
}: {
  group?: boolean;
  title: string;
  small?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={
        "chat-avatar " +
        (group ? "chat-avatar-group " : "") +
        (small ? "chat-avatar-small" : "")
      }
    >
      {group ? (
        <>
          <Rook
            color="violet"
            size={small ? 21 : 28}
            className="chat-rook-one"
          />
          <Rook color="lime" size={small ? 22 : 30} className="chat-rook-two" />
        </>
      ) : (
        <span>{initialOf(title)}</span>
      )}
    </span>
  );
}
