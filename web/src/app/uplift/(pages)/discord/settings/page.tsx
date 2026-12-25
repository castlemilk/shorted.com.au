import "~/styles/uplift/accounts.css";
import { loadGrantedSettings } from "~/app/discord/settings/granted-settings";
import { DiscordSettingsForm } from "~/app/discord/settings/settings-form";
import { Notice } from "~/@/components/uplift/accounts/notice";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { discordActivityEnabled } from "~/@/lib/discord/config";

/** `/discord/settings` in the uplift. The current one is app/discord/settings/page.tsx. */
export { metadata } from "~/app/discord/settings/page";

export const dynamic = "force-dynamic";

export default async function DiscordSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const loaded = await loadGrantedSettings();
  if (!loaded) return <LinkNeeded expired={params.link === "expired"} />;
  const { grant, stored, settings, summary } = loaded;
  const guild = grant.scope.kind === "guild";

  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Shorted for Discord"
        title={guild ? "Settings for this server" : "Your settings"}
        lead={
          <>
            {guild
              ? "How the bot opens charts for everyone in the server: the stock it starts on, the chart and period, and whether a command posts a message or opens the interactive chart."
              : "How the bot opens charts for you: the stock it starts on, the chart and period, and whether a command posts a message or opens the interactive chart."}
            {stored ? "" : " Nothing is set yet, so these are the defaults."}
          </>
        }
      />
      {/* The current form, whole: its preview is the bot's own message, drawn as Discord does. */}
      <div className="sh-kept sh-discord">
        <DiscordSettingsForm
          scope={grant.scope.kind}
          initial={settings}
          initialName={summary?.name}
          expiresAt={grant.expiresAt}
          activityEnabled={discordActivityEnabled()}
        />
      </div>
    </main>
  );
}

function LinkNeeded({ expired }: { expired: boolean }) {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Notice
        icon={expired ? "clock" : "discord"}
        title={expired ? "This link has expired" : "Open this page from Discord"}
        actions={
          <ButtonLink href="/docs/discord#settings" iconRight="arrow-right">
            How settings work
          </ButtonLink>
        }
      >
        <p>
          Run <code>/settings</code> in Discord. It answers with a link that only you can see, and the
          link opens your settings here for 30 minutes.
        </p>
        <ul className="sh-notice-list">
          <li>In a server you manage, it changes the server&apos;s settings, for everyone in it.</li>
          <li>
            Anywhere else, or with <code>for:Just me</code>, it changes your own: for DMs, and for
            servers that have not set theirs.
          </li>
        </ul>
      </Notice>
    </main>
  );
}
