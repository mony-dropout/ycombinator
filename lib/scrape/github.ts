import type { SourceDocument } from "../schemas";
import { nowIso, stableId, truncateText } from "../utils";

const GITHUB_API = "https://api.github.com";
const MAX_README_CHARS = 20_000;

type GitHubRepo = {
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  topics?: string[];
  pushed_at: string | null;
  created_at: string | null;
  size: number;
  default_branch?: string;
};

type GitHubUser = {
  login: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  blog: string | null;
  location: string | null;
  public_repos: number;
  followers: number;
  following: number;
  html_url: string;
};

function githubHeaders() {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "ycombinator-tech-mvp"
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

async function githubJson<T>(path: string): Promise<T> {
  const response = await fetch(`${GITHUB_API}${path}`, {
    headers: githubHeaders(),
    next: { revalidate: 0 }
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`GitHub ${response.status} for ${path}: ${body.slice(0, 300)}`);
  }

  return (await response.json()) as T;
}

function parseGitHubUrl(url: string) {
  const parsed = new URL(url);
  const parts = parsed.pathname.split("/").filter(Boolean);
  return {
    owner: parts[0],
    repo: parts[1]
  };
}

async function fetchReadme(owner: string, repo: string) {
  try {
    const readme = await githubJson<{ content?: string; encoding?: string; html_url?: string }>(
      `/repos/${owner}/${repo}/readme`
    );
    if (!readme.content) return "";
    const decoded =
      readme.encoding === "base64" ? Buffer.from(readme.content, "base64").toString("utf8") : readme.content;
    return truncateText(decoded, MAX_README_CHARS);
  } catch (error) {
    return `README fetch failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function repoScore(repo: GitHubRepo) {
  return repo.stargazers_count * 3 + repo.forks_count * 2 + Math.min(repo.size / 100, 50);
}

export async function fetchGitHubProfile(url: string): Promise<SourceDocument> {
  const fetchedAt = nowIso();
  const { owner } = parseGitHubUrl(url);
  const id = stableId("github_profile", url);

  if (!owner) {
    return {
      id,
      sourceType: "github_profile",
      url,
      title: "Invalid GitHub profile URL",
      rawText: "Could not extract a GitHub username from this URL.",
      errors: ["Invalid GitHub profile URL"],
      fetchedAt
    };
  }

  try {
    const user = await githubJson<GitHubUser>(`/users/${owner}`);
    const repos = await githubJson<GitHubRepo[]>(
      `/users/${owner}/repos?sort=updated&per_page=20&type=owner`
    );
    const topReadmeRepos = [...repos].sort((a, b) => repoScore(b) - repoScore(a)).slice(0, 8);
    const readmes = await Promise.all(
      topReadmeRepos.map(async (repo) => ({
        repo: repo.name,
        readme: await fetchReadme(owner, repo.name)
      }))
    );

    const rawText = [
      `GitHub profile: ${user.login}`,
      `Name: ${user.name ?? ""}`,
      `Bio: ${user.bio ?? ""}`,
      `Company: ${user.company ?? ""}`,
      `Blog: ${user.blog ?? ""}`,
      `Location: ${user.location ?? ""}`,
      `Public repos: ${user.public_repos}`,
      `Followers: ${user.followers}`,
      `Following: ${user.following}`,
      "",
      "Recent repositories:",
      ...repos.map((repo) =>
        [
          `Repo: ${repo.name}`,
          `Description: ${repo.description ?? ""}`,
          `URL: ${repo.html_url}`,
          `Stars: ${repo.stargazers_count}`,
          `Forks: ${repo.forks_count}`,
          `Language: ${repo.language ?? ""}`,
          `Topics: ${(repo.topics ?? []).join(", ")}`,
          `Created: ${repo.created_at ?? ""}`,
          `Pushed: ${repo.pushed_at ?? ""}`,
          `Size: ${repo.size}`
        ].join("\n")
      ),
      "",
      "README excerpts:",
      ...readmes.map(({ repo, readme }) => `README for ${repo}:\n${readme}`)
    ].join("\n\n");

    return {
      id,
      sourceType: "github_profile",
      url,
      title: `GitHub profile: ${user.login}`,
      rawText: truncateText(rawText, 100_000),
      metadata: { user, repos },
      fetchedAt
    };
  } catch (error) {
    return {
      id,
      sourceType: "github_profile",
      url,
      title: `GitHub profile fetch failed: ${owner}`,
      rawText: `GitHub profile could not be fetched automatically for ${url}.`,
      errors: [error instanceof Error ? error.message : String(error)],
      fetchedAt
    };
  }
}

export async function fetchGitHubRepo(url: string): Promise<SourceDocument> {
  const fetchedAt = nowIso();
  const { owner, repo } = parseGitHubUrl(url);
  const id = stableId("github_repo", url);

  if (!owner || !repo) {
    return {
      id,
      sourceType: "github_repo",
      url,
      title: "Invalid GitHub repo URL",
      rawText: "Could not extract GitHub owner/repo from this URL.",
      errors: ["Invalid GitHub repo URL"],
      fetchedAt
    };
  }

  try {
    const repoData = await githubJson<GitHubRepo>(`/repos/${owner}/${repo}`);
    const readme = await fetchReadme(owner, repo);
    const rawText = [
      `GitHub repo: ${repoData.full_name}`,
      `Description: ${repoData.description ?? ""}`,
      `URL: ${repoData.html_url}`,
      `Stars: ${repoData.stargazers_count}`,
      `Forks: ${repoData.forks_count}`,
      `Language: ${repoData.language ?? ""}`,
      `Topics: ${(repoData.topics ?? []).join(", ")}`,
      `Created: ${repoData.created_at ?? ""}`,
      `Pushed: ${repoData.pushed_at ?? ""}`,
      `Size: ${repoData.size}`,
      "",
      `README:\n${readme}`
    ].join("\n");

    return {
      id,
      sourceType: "github_repo",
      url,
      title: `GitHub repo: ${repoData.full_name}`,
      rawText: truncateText(rawText, 60_000),
      metadata: { repo: repoData },
      fetchedAt
    };
  } catch (error) {
    return {
      id,
      sourceType: "github_repo",
      url,
      title: `GitHub repo fetch failed: ${owner}/${repo}`,
      rawText: `GitHub repository could not be fetched automatically for ${url}.`,
      errors: [error instanceof Error ? error.message : String(error)],
      fetchedAt
    };
  }
}
