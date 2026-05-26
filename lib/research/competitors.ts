import * as cheerio from "cheerio";
import type { EngineInput, SourceDocument } from "../schemas";
import { nowIso, stableId, truncateText } from "../utils";

const SEARCH_TIMEOUT_MS = 8000;

export async function collectCompetitorResearch(input: EngineInput): Promise<SourceDocument | null> {
  const query = buildCompetitorQuery(input);
  if (!query) return null;

  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const fetchedAt = nowIso();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "ycombinator-tech-mvp/0.1 (+https://ycombinator.tech)"
      },
      next: { revalidate: 0 }
    });
    clearTimeout(timeout);

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const html = await response.text();
    const $ = cheerio.load(html);
    const results = $(".result")
      .map((_, el) => {
        const title = $(el).find(".result__a").first().text().trim();
        const href = $(el).find(".result__a").first().attr("href")?.trim();
        const snippet = $(el).find(".result__snippet").first().text().trim();
        return [title, href, snippet].filter(Boolean).join("\n");
      })
      .get()
      .filter(Boolean)
      .slice(0, 8);

    if (!results.length) throw new Error("No search results parsed");

    return {
      id: stableId("competitor_research", query),
      sourceType: "other",
      url,
      title: `Light competitor search: ${query}`,
      rawText: truncateText([`Search query: ${query}`, ...results].join("\n\n---\n\n"), 20_000),
      metadata: { query, resultCount: results.length },
      fetchedAt
    };
  } catch (error) {
    return {
      id: stableId("competitor_research_failed", query),
      sourceType: "other",
      url,
      title: `Competitor search failed: ${query}`,
      rawText:
        "Light competitor research could not be fetched. The writer should infer competitor categories from the idea and product context.",
      metadata: { query },
      errors: [error instanceof Error ? error.message : String(error)],
      fetchedAt
    };
  }
}

function buildCompetitorQuery(input: EngineInput) {
  const idea = [input.companyName, input.idea, input.ideaContext]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!idea) return "";
  return `${idea.slice(0, 180)} competitors alternatives startup`;
}
