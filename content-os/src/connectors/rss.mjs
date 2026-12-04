import Parser from "rss-parser";
import { assertPublicHttpsUrl } from "../security.mjs";

const parser = new Parser({ timeout: 20000, maxRedirects: 0, headers: { "User-Agent": "VI-RUSH-Content-OS/1.0" } });

export async function fetchRssItems(feedUrl, fetchImpl = fetch) {
  const url = await assertPublicHttpsUrl(feedUrl);
  const response = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "VI-RUSH-Content-OS/1.0" } });
  if (response.status >= 300 && response.status < 400) throw new Error("RSS redirects are blocked; use the final HTTPS feed URL.");
  if (!response.ok) throw new Error("RSS feed returned HTTP " + response.status + ".");
  const xml = await response.text();
  if (xml.length > 5_000_000) throw new Error("RSS feed exceeded 5 MB.");
  const feed = await parser.parseString(xml);
  return (feed.items || []).slice(0, 250).map((item, index) => {
    const enclosure = item.enclosure && item.enclosure.url;
    const media = item["media:content"] && (item["media:content"].$ && item["media:content"].$.url);
    return {
      externalId: String(item.guid || item.id || item.link || index),
      title: String(item.title || "Untitled feed item").slice(0, 300),
      description: String(item.contentSnippet || item.content || item.summary || "").slice(0, 4000),
      sourceUrl: String(item.link || ""),
      mediaUrl: String(enclosure || media || ""),
      creatorName: String(item.creator || item.author || feed.title || ""),
      publishedAt: item.isoDate || item.pubDate || null,
      provider: "rss"
    };
  });
}
