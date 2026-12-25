import { EditorialMarkdown } from "~/@/components/news/editorial-markdown";
import { MdxTakeBody } from "~/@/components/news/mdx-take-body";
import { TakeBody } from "~/@/components/news/take-body";
import { type GetEditorialTakeResponse } from "~/gen/shorts/v1alpha1/news_pb";

/** A take's text in the format it was written in, for both looks of `/news/[slug]`. */
export function TakeText({ take }: { take: NonNullable<GetEditorialTakeResponse["take"]> }) {
  return take.bodyFormat === "mdx" ? (
    <MdxTakeBody
      body={take.bodyMd}
      citations={(take.citations ?? []).map((c) => ({
        refId: c.refId,
        url: c.url,
        source: c.source,
        headline: c.headline,
        date: c.date,
        type: c.type,
      }))}
      layoutImages={(take.layoutImages ?? []).map((li) => ({
        url: li.url,
        caption: li.caption,
        placement: li.placement,
        anchorAfterBlock: li.anchorAfterBlock,
      }))}
    />
  ) : take.citations && take.citations.length > 0 ? (
    <TakeBody
      bodyMd={take.bodyMd}
      citations={take.citations.map((c) => ({
        refId: c.refId,
        url: c.url,
        source: c.source,
        headline: c.headline,
        date: c.date,
        type: c.type,
      }))}
      inlineImages={(take.inlineImages ?? []).map((i) => ({
        url: i.url,
        topic: i.topic,
        alt: i.alt,
      }))}
      layoutImages={(take.layoutImages ?? []).map((li) => ({
        url: li.url,
        style: li.style,
        ratio: li.ratio,
        brief: li.brief,
        caption: li.caption,
        placement: li.placement,
        anchorAfterBlock: li.anchorAfterBlock,
      }))}
      stockCode={take.stockCode}
    />
  ) : (
    <EditorialMarkdown
      content={take.bodyMd}
      inlineImages={(take.inlineImages ?? []).map((i) => ({
        url: i.url,
        topic: i.topic,
        alt: i.alt,
      }))}
    />
  );
}
