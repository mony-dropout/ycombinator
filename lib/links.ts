import type { SourceDocument } from "./schemas";

export type ParsedLink = {
  url: string;
  sourceType: SourceDocument["sourceType"];
};

const URL_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"')\]]*)?/gi;

export function parseLinks(input: string): ParsedLink[] {
  const matches = input.match(URL_REGEX) ?? [];
  const deduped = new Map<string, ParsedLink>();

  for (const match of matches) {
    const normalized = normalizeUrl(match);
    if (!normalized) continue;
    deduped.set(normalized, {
      url: normalized,
      sourceType: classifyUrl(normalized)
    });
  }

  return Array.from(deduped.values());
}

export function normalizeUrl(value: string) {
  const cleaned = value.trim().replace(/[.,;:]+$/, "");
  if (!cleaned) return null;

  try {
    const withProtocol = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    const url = new URL(withProtocol);
    url.hash = "";
    if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
      url.port = "";
    }
    url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString();
  } catch {
    return null;
  }
}

export function classifyUrl(value: string): SourceDocument["sourceType"] {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    const pathParts = url.pathname.split("/").filter(Boolean);
    const lowerPath = url.pathname.toLowerCase();

    if (lowerPath.endsWith(".pdf")) return "resume_pdf";
    if (hostname === "github.com") {
      if (pathParts.length >= 2) return "github_repo";
      if (pathParts.length === 1) return "github_profile";
    }
    if (hostname.endsWith("linkedin.com")) return "linkedin";
    if (lowerPath.includes("resume") || lowerPath.includes("cv")) return "resume_pdf";
    if (url.protocol === "http:" || url.protocol === "https:") return "personal_website";
  } catch {
    return "other";
  }

  return "other";
}
