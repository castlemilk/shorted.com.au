import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  blogPostPath,
  formatBlogDate,
  formatReadingMinutes,
  type BlogCard,
} from "~/@/lib/blog/cards";
import { cx } from "../format";
import { Kicker } from "../primitives";

/** A picture at 16 by 9, or the code where there is none. */
export function Frame({
  src,
  stamp,
  sizes,
  priority,
  alt = "",
}: {
  src?: string | null;
  stamp?: string;
  sizes: string;
  priority?: boolean;
  /** Set it only where the picture says something the words do not. */
  alt?: string;
}) {
  return (
    <span className="sh-rd-frame">
      {src ? (
        <Image src={src} alt={alt} fill priority={priority} sizes={sizes} />
      ) : (
        stamp && <span className="sh-rd-stamp">{stamp}</span>
      )}
    </span>
  );
}

/** Something to read, as a card. One link, on the title, that covers the card. */
export function ReadingCard({
  href,
  title,
  kicker,
  cover,
  priority,
  level = "h3",
  foot,
  children,
}: {
  href: string;
  title: ReactNode;
  kicker?: string;
  cover?: string;
  priority?: boolean;
  level?: "h2" | "h3";
  foot?: ReactNode;
  children?: ReactNode;
}) {
  const Heading = level;
  return (
    <li>
      <article className="sh-card sh-rd-card">
        {cover !== undefined && (
          <Frame
            src={cover}
            priority={priority}
            sizes="(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 400px"
          />
        )}
        {kicker && <Kicker>{kicker}</Kicker>}
        <Heading>
          {href.startsWith("mailto:") ? (
            <a href={href} className="sh-rd-link">
              {title}
            </a>
          ) : (
            <Link href={href} prefetch={false} className="sh-rd-link">
              {title}
            </Link>
          )}
        </Heading>
        {children}
        {foot && <div className="sh-rd-card-foot">{foot}</div>}
      </article>
    </li>
  );
}

export function Cards({
  label,
  size,
  children,
}: {
  label?: string;
  size?: "two" | "small";
  children: ReactNode;
}) {
  return (
    <ul className={cx("sh-rd-cards", size && `sh-rd-cards--${size}`)} aria-label={label}>
      {children}
    </ul>
  );
}

/** Blog posts as cards, with the covers they have. */
export function PostCards({
  posts,
  label,
  level,
  first = 0,
}: {
  posts: readonly BlogCard[];
  label?: string;
  level?: "h2" | "h3";
  /** How many covers are in view at first. */
  first?: number;
}) {
  return (
    <Cards label={label}>
      {posts.map((post, index) => (
        <ReadingCard
          key={post.slug}
          href={blogPostPath(post.slug)}
          title={post.title}
          kicker={post.category.label}
          cover={post.thumbnailImage?.trim() ? post.thumbnailImage.trim() : post.coverImage}
          priority={index < first}
          level={level}
          foot={
            <>
              <span>{post.author.name}</span>
              <time dateTime={post.date}>{formatBlogDate(post.date)}</time>
              <span>{formatReadingMinutes(post.readingMinutes)}</span>
            </>
          }
        >
          {post.excerpt && <p className="sh-rd-clamp">{post.excerpt}</p>}
        </ReadingCard>
      ))}
    </Cards>
  );
}

/** The piece that leads a list: its picture beside its words. */
export function LeadCard({
  id,
  href,
  kicker,
  title,
  text,
  cover,
  stamp,
  eager = true,
  foot,
}: {
  id: string;
  href: string;
  kicker?: string;
  title: string;
  text?: string;
  cover?: string | null;
  stamp?: string;
  /** The picture is in view at first. */
  eager?: boolean;
  foot?: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <article className="sh-card sh-rd-lead">
        <Frame src={cover} stamp={stamp} priority={eager} sizes="(max-width: 800px) 100vw, 680px" />
        <div className="sh-rd-lead-body">
          {kicker && <Kicker>{kicker}</Kicker>}
          <h2 id={id}>
            <Link href={href} className="sh-rd-link">
              {title}
            </Link>
          </h2>
          {text && <p>{text}</p>}
          {foot && <div className="sh-rd-card-foot">{foot}</div>}
        </div>
      </article>
    </section>
  );
}
