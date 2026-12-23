import "~/styles/uplift/accounts.css";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { Welcome } from "~/@/components/uplift/accounts/welcome";

/** `/welcome` in the uplift. The current one is app/welcome/page.tsx. */
export { metadata } from "~/app/welcome/page";

export default function WelcomePage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Welcome />
      <div className="sh-kept">
        <DigestSubscribeStrip context="pulse" />
      </div>
    </main>
  );
}
