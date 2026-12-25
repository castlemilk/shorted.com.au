import "~/styles/uplift/chat.css";
import { ChatPageContent } from "~/app/chat/chat-page-content-loader";
import { ChatFrame } from "~/@/components/uplift/chat/chat-frame";

/**
 * `/chat` in the uplift. The conversation, its streaming and its tool cards are app/chat's own;
 * styles/uplift/chat.css draws them.
 */
export { metadata } from "~/app/chat/page";

export default function ChatPage() {
  return (
    <ChatFrame>
      <ChatPageContent />
    </ChatFrame>
  );
}
