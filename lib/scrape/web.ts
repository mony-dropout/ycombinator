import * as cheerio from "cheerio";
import type { SourceDocument } from "../schemas";
import { nowIso, stableId, truncateText } from "../utils";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 2_000_000;
const MAX_DOMAIN_TEXT_CHARS = 150_000;
const MAX_INTERNAL_LINKS = 12;

async function fetchWithTimeout(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "ycombinator-tech-mvp/0.1 (+https://ycombinator.tech)"
      },
      next: { revalidate: 0 }
    });
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function readLimitedText(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return response.text();

  const chunks: Uint8Array[] = [];
  let received = 0;

  while (received < MAX_RESPONSE_BYTES) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    chunks.push(value);
  }

  const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  return buffer.toString("utf8");
}

function extractHtml(url: string, html: string) {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, nav, footer, header, form, iframe").remove();

  const title = $("title").first().text().trim();
  const metaDescription =
    $('meta[name="description"]').attr("content")?.trim() ??
    $('meta[property="og:description"]').attr("content")?.trim() ??
    "";
  const headings = $("h1, h2")
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .slice(0, 30);
  const mainText = extractBlockText($, $("main, article").length ? "main, article" : "body");
  const text = [title, metaDescription, headings.join("\n"), mainText]
    .filter(Boolean)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ");

  const base = new URL(url);
  const links = $("a[href]")
    .map((_, el) => $(el).attr("href"))
    .get()
    .map((href) => {
      try {
        const parsed = new URL(href, url);
        parsed.hash = "";
        return parsed.toString();
      } catch {
        return null;
      }
    })
    .filter((href): href is string => Boolean(href))
    .filter((href) => {
      const parsed = new URL(href);
      if (parsed.hostname !== base.hostname) return false;
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      return !/\.(pdf|jpg|jpeg|png|gif|webp|zip|mp4|mov)$/i.test(parsed.pathname);
    });

  return {
    title,
    metaDescription,
    text,
    internalLinks: Array.from(new Set(links)).slice(0, MAX_INTERNAL_LINKS)
  };
}

function extractBlockText($: cheerio.CheerioAPI, selector: string) {
  const blocks = $(selector)
    .find("h1, h2, h3, h4, p, li, pre, blockquote")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(Boolean);

  if (blocks.length) return Array.from(new Set(blocks)).join("\n");
  return $(selector).text().replace(/\s+/g, " ").trim();
}

function isLinkedIn(url: string) {
  try {
    return new URL(url).hostname.toLowerCase().endsWith("linkedin.com");
  } catch {
    return false;
  }
}

export async function fetchWebPage(
  url: string,
  sourceType: SourceDocument["sourceType"] = "personal_website"
): Promise<SourceDocument> {
  const id = stableId(sourceType, url);
  const fetchedAt = nowIso();
  const errors: string[] = [];

  if (isLinkedIn(url)) {
    sourceType = "linkedin";
  }

  if (sourceType === "resume_pdf" || /\.pdf($|\?)/i.test(url)) {
    return fetchPdfNote(url);
  }

  try {
    const response = await fetchWithTimeout(url);
    const contentType = response.headers.get("content-type") ?? "";

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      throw new Error(`Unsupported content-type: ${contentType || "unknown"}`);
    }

    const html = await readLimitedText(response);
    const first = extractHtml(url, html);
    const visited = new Set([url]);
    let rawText = [`URL: ${url}`, first.text].join("\n\n");

    for (const link of first.internalLinks) {
      if (rawText.length >= MAX_DOMAIN_TEXT_CHARS) break;
      if (visited.has(link)) continue;
      visited.add(link);

      try {
        const childResponse = await fetchWithTimeout(link);
        const childType = childResponse.headers.get("content-type") ?? "";
        if (!childResponse.ok || !childType.includes("text/html")) continue;
        const childHtml = await readLimitedText(childResponse);
        const child = extractHtml(link, childHtml);
        rawText += `\n\n--- Internal page: ${link} ---\n\n${child.text}`;
      } catch (error) {
        errors.push(`Internal link failed ${link}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return {
      id,
      sourceType,
      url,
      title: first.title || url,
      rawText: truncateText(rawText, MAX_DOMAIN_TEXT_CHARS),
      metadata: {
        metaDescription: first.metaDescription,
        crawledUrls: Array.from(visited)
      },
      errors: errors.length ? errors : undefined,
      fetchedAt
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const linkedInMessage =
      sourceType === "linkedin"
        ? "LinkedIn could not be fetched automatically; rely on founderContext/manual pasted data."
        : `Website could not be fetched automatically for ${url}.`;

    return {
      id,
      sourceType,
      url,
      title: sourceType === "linkedin" ? "LinkedIn fetch unavailable" : "Website fetch failed",
      rawText: linkedInMessage,
      errors: [message],
      fetchedAt
    };
  }
}

export async function fetchPdfNote(url: string): Promise<SourceDocument> {
  const id = stableId("resume_pdf", url);
  const fetchedAt = nowIso();

  try {
    const response = await fetchWithTimeout(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    const length = response.headers.get("content-length");

    return {
      id,
      sourceType: "resume_pdf",
      url,
      title: "Resume/PDF source",
      rawText:
        "PDF/resume URL was reachable, but PDF parsing is not enabled in this MVP. Paste resume text into founder context for best results.",
      metadata: { contentType, contentLength: length },
      fetchedAt
    };
  } catch (error) {
    return {
      id,
      sourceType: "resume_pdf",
      url,
      title: "Resume/PDF fetch failed",
      rawText:
        "PDF/resume could not be fetched or parsed automatically. Paste resume text into founder context for best results.",
      errors: [error instanceof Error ? error.message : String(error)],
      fetchedAt
    };
  }
}
