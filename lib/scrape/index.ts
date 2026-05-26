import { classifyUrl, normalizeUrl } from "../links";
import type { SourceDocument } from "../schemas";
import { fetchGitHubProfile, fetchGitHubRepo } from "./github";
import { fetchWebPage } from "./web";

export async function collectSourceDocuments(urls: string[]): Promise<SourceDocument[]> {
  const normalized = Array.from(new Set(urls.map((url) => normalizeUrl(url)).filter((url): url is string => Boolean(url))));

  const documents = await Promise.all(
    normalized.map(async (url) => {
      const sourceType = classifyUrl(url);
      if (sourceType === "github_profile") return fetchGitHubProfile(url);
      if (sourceType === "github_repo") return fetchGitHubRepo(url);
      return fetchWebPage(url, sourceType);
    })
  );

  return documents;
}
