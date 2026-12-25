import type { ReactNode } from "react";
import { accountPlatforms } from "~/@/components/ownership/traders/account-platforms";
import { PortraitImage } from "~/@/components/ownership/traders/investor-thumbnail";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { profilePictures, publisherPortraits } from "~/server/traders/portraits";
import { displayRecordDate, type ProfessionalRecord } from "~/server/traders/profile-metadata";
import { publicAccounts } from "~/server/traders/public-accounts";
import { PageHead } from "../page/page-head";

/**
 * The top of a trader's or a named investor's page: the portrait with its credit, the name, the
 * role and its source, and their own public accounts. The facts are the current header's
 * (ownership/traders/investor-profile-header.tsx). A profile with no verified picture has none.
 */
export function InvestorHead({
  person,
  crumbs,
  kicker,
  description,
  record,
  children,
}: {
  person: { slug: string; name: string };
  crumbs: readonly { label: string; href?: string }[];
  kicker: string;
  description: string;
  record?: ProfessionalRecord;
  children?: ReactNode;
}) {
  const pictures = profilePictures(person.slug, person.name);
  const publisher = publisherPortraits[person.slug];
  const accounts = publicAccounts[person.slug];
  return (
    <>
      <PageHead
        crumbs={crumbs}
        kicker={kicker}
        title={person.name}
        mark={
          pictures.length > 0 && (
            <span className="sh-people-portraits">
              {pictures.map((picture) => (
                <a
                  key={picture.image}
                  href={picture.local ? "#portrait-credit" : picture.source}
                  aria-label={
                    picture.local
                      ? `Photo credit for ${picture.subject}`
                      : `Publisher portrait of ${picture.subject} at ${picture.credit}`
                  }
                >
                  <PortraitImage
                    picture={picture}
                    alt={`Portrait of ${picture.subject}`}
                    width={112}
                    height={140}
                    priority
                    className="sh-people-portrait"
                  />
                  <span>{pictures.length > 1 ? picture.subject.split(" ")[0] : picture.local ? "Photo credit" : picture.credit}</span>
                </a>
              ))}
            </span>
          )
        }
        lead={record ? `${record.role} · ${record.organization}` : description}
        actions={children && <span className="sh-kept sh-people-does">{children}</span>}
      />
      {(record ?? accounts ?? publisher) && (
        <div className="sh-people-facts">
          {record && (
            <p>
              {record.milestone.label}{" "}
              <time className="sh-num" dateTime={record.milestone.date}>
                {displayRecordDate(record.milestone.date)}
              </time>
              ,{" "}
              <a className="sh-lnk" href={record.source}>
                {record.sourceLabel}
              </a>
            </p>
          )}
          {accounts?.personal.map(({ url, platform, handle }) => {
            const { label, Icon } = accountPlatforms[platform];
            return (
              <a
                key={url}
                href={safeExternalHref(url)}
                aria-label={`${label} for ${person.name}${handle ? ` · ${handle}` : ""}`}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {label}
              </a>
            );
          })}
          {accounts && <a href="#public-accounts">Accounts and sources</a>}
          {publisher && pictures.length === 0 && (
            <a
              href={safeExternalHref(publisher.url)}
              aria-label={`Publisher portrait of ${person.name} at ${publisher.publisher}`}
            >
              Publisher portrait
            </a>
          )}
        </div>
      )}
    </>
  );
}
