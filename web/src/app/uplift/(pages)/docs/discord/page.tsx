/* eslint-disable @next/next/no-img-element */
import "~/styles/uplift/tools2.css";
import { usage } from "~/app/docs/discord/usage";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Disclosure, Section, TextLink } from "~/@/components/uplift/primitives";
import { COMMANDS } from "~/@/lib/discord/commands";
import { discordActivityEnabled, discordApplicationId } from "~/@/lib/discord/config";
import { chartCardUrl } from "~/@/lib/discord/messages";
import { installLinks } from "~/@/lib/discord/setup";

/**
 * `/docs/discord` in the uplift. The current one is app/docs/discord/page.tsx. The commands come
 * from the list the bot registers and the links from the committed app, as there.
 */
export { metadata } from "~/app/docs/discord/page";

/** What `/chart BHP view:combined period:6m` posts. */
const EXAMPLE = chartCardUrl({ code: "BHP", view: "combined", period: "6m" }, new Date());

export default function DiscordDocsPage() {
  const applicationId = discordApplicationId();
  const links = applicationId ? installLinks(applicationId) : null;
  const activity = discordActivityEnabled();

  return (
    <DocsFrame>
      <BreadcrumbStructuredData items={[{ label: "Discord", href: "/docs/discord" }]} />
      <PageHead
        kicker="Docs"
        title="Shorted for Discord"
        lead="Search ASX stocks, post a stock’s short interest with its chart, and change the chart in place, without leaving the chat."
      />

      <Section
        id="add"
        title="Add it"
        sub={
          links
            ? "Add it to a server you manage, or to your own account to use it anywhere (including servers that allow external apps)."
            : undefined
        }
      >
        {links ? (
          <div className="sh-actions">
            <a className="sh-btn sh-btn--primary sh-btn--lg" href={links.server} rel="noopener">
              Add to a server
            </a>
            <a className="sh-btn sh-btn--secondary sh-btn--lg" href={links.user} rel="noopener">
              Add to my apps
            </a>
          </div>
        ) : (
          <p className="sh-dnote">
            The Discord app is being set up. The links to add it will appear here as soon as it is
            live.
          </p>
        )}
        <p className="sh-section-sub">
          It asks for one permission: to add its slash commands. It cannot read messages, and it posts
          only when someone uses it.
        </p>
      </Section>

      <figure className="sh-docs-figure">
        <img
          src={EXAMPLE}
          width={1200}
          height={630}
          loading="lazy"
          alt="A Shorted chart card for BHP: share price and short interest over the past six months, with the latest readings above the chart."
        />
        <figcaption>
          The chart a message carries, here for <code>/chart BHP view:combined period:6m</code>. It is
          the same card as the site’s share links, drawn from the latest data.
        </figcaption>
      </figure>

      <Section id="first-steps" title="First steps">
        <div className="sh-doctext">
          <ol>
            <li>
              Type <code>/stock</code> and start typing a code or a company name. Suggestions appear as
              you type; with nothing typed, it offers the most shorted stocks.
            </li>
            <li>
              Pick one. Shorted posts the stock’s short interest, its 30-day change and its chart.
            </li>
            <li>
              Press the buttons under the chart to change the period (1M to Max) or the view (short
              interest, price, or both). The message redraws in place, for everyone in the channel.
            </li>
            <li>
              Try <code>/top</code> for the most shorted ASX stocks, then pick one from its menu to
              chart it.
            </li>
          </ol>
        </div>
      </Section>

      <Section id="commands" title="Commands">
        <div className="sh-table-wrap">
          <table className="sh-table sh-commands">
            <thead>
              <tr>
                <th scope="col">Command</th>
                <th scope="col">What it does</th>
              </tr>
            </thead>
            <tbody>
              {COMMANDS.map((command) => (
                <tr key={command.name}>
                  <th scope="row">
                    <code>{usage(command.name, command.options)}</code>
                  </th>
                  <td>{command.description as string}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="buttons" title="The buttons">
        <div className="sh-doctext">
          <ul>
            <li>
              <strong>Periods and views</strong> redraw the chart. The highlighted one is what is on
              screen. A chart keeps the window and figures it was posted with, unless the server has set
              its buttons to redraw with the latest figures, which applies to charts posted from then on.
            </li>
            <li>
              <strong>Open on Shorted</strong> opens the full interactive chart on the site. On a phone
              held upright it opens turned sideways, because Discord’s browser does not rotate; the
              button beside the periods turns it back.
            </li>
            {activity && (
              <li>
                <strong>Interactive</strong> opens that chart inside Discord, where you can scrub across
                it, pin readings, measure between two dates, add indicators such as moving averages and
                switch stocks. On a phone it opens turned sideways.
              </li>
            )}
          </ul>
        </div>
      </Section>

      <Section id="settings" title="Settings">
        <div className="sh-doctext">
          <p>
            <code>/settings</code> chooses how the bot opens charts: a default stock (so{" "}
            <code>/stock</code> and <code>/chart</code> work with nothing typed), the chart (short
            interest, price or both), the period, and whether a command posts a chart message or
            {activity
              ? " opens the interactive chart inside Discord."
              : " opens the interactive chart, once that is switched on."}
          </p>
          <ul>
            <li>
              In a server where you have the Manage Server permission, it changes the server’s settings,
              for everyone in it.
            </li>
            <li>
              Anywhere else, or with <code>for:Just me</code>, it changes your own: they apply in DMs,
              and in servers that have not set theirs.
            </li>
            <li>
              It answers privately with a link to a page where you pick the settings and see the chart
              they make. The link works for 30 minutes, for whoever has it, so keep it to yourself.
            </li>
            <li>
              <strong>Buttons</strong>: keep the chart as posted (the default), so a redraw stays inside
              the window the chart was posted with, or redraw with the latest figures. The choice applies
              to charts posted from then on; charts already posted keep how they were posted.
            </li>
            <li>
              Anything typed in a command still wins: <code>/chart BHP view:price</code> is BHP’s price
              whatever is set.
            </li>
          </ul>
        </div>
      </Section>

      <Section id="privacy" title="What it can see, and what it posts">
        <div className="sh-doctext">
          <ul>
            <li>
              It answers slash commands, autocomplete and its own buttons. Nothing else reaches it: no
              messages, no member list, no voice.
            </li>
            <li>
              A lookup that fails, or a search with no match, is answered privately, to the person who
              asked. Its messages never ping anyone.
            </li>
            <li>
              The figures are public data: ASIC’s daily short position reports (published with a four
              trading-day delay) and end-of-day ASX prices. See the{" "}
              <TextLink href="/methodology">methodology</TextLink>.
            </li>
            <li>It is free, and it is information, not financial advice.</li>
          </ul>
        </div>
      </Section>

      <Section id="questions" title="Questions">
        <div>
          <Disclosure title="The commands do not show up in my server" open>
            <p>
              If you added Shorted to your own account, the server has to allow external apps (Server
              Settings, Integrations). Otherwise, ask someone who manages the server to add it with{" "}
              <em>Add to a server</em>.
            </p>
          </Disclosure>
          <Disclosure title="Why is the short position a few days old?">
            <p>
              ASIC publishes short positions four trading days after the date they describe. Each message
              dates its figures by the report they come from, not by the day you ask.
            </p>
          </Disclosure>
          <Disclosure title="Can it watch a stock and tell me when it changes?">
            <p>
              Not in Discord yet. The site has{" "}
              <TextLink href="/alerts">short position alerts</TextLink>.
            </p>
          </Disclosure>
        </div>
      </Section>
    </DocsFrame>
  );
}
