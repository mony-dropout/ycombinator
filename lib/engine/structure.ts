import { z } from "zod";
import { getModelNames, generateStructured } from "../ai/client";
import { STRUCTURE_EXTRACTOR_SYSTEM_PROMPT } from "../prompts/structureExtractor";
import type { EngineInput, EvidenceFact, ProjectFact, SourceDocument, StructuredContext } from "../schemas";
import { EvidenceFactSchema, ProjectFactSchema, StructuredContextSchema } from "../schemas";
import { truncateText } from "../utils";

export async function structureContext(
  sources: SourceDocument[],
  input: EngineInput
): Promise<StructuredContext> {
  return generateStructured<StructuredContext>({
    model: getModelNames().extractor,
    schemaName: "StructuredContext",
    schema: createLooseStructuredContextSchema(sources, input),
    system: STRUCTURE_EXTRACTOR_SYSTEM_PROMPT,
    user: buildStructurePrompt(sources, input),
    mock: () => buildMockStructuredContext(sources, input)
  });
}

function createLooseStructuredContextSchema(sources: SourceDocument[], input: EngineInput): z.ZodType<StructuredContext> {
  return z.preprocess((value) => normalizeStructuredContext(value, sources, input), StructuredContextSchema);
}

function normalizeStructuredContext(
  value: unknown,
  sources: SourceDocument[],
  input: EngineInput
): StructuredContext {
  const fallback = buildMockStructuredContext(sources, input);
  const root = asRecord(value);
  const founder = asRecord(root.founder);
  const idea = asRecord(root.idea);

  return {
    founder: {
      summary: asString(founder.summary, fallback.founder.summary),
      links: withFallback(asStringArray(founder.links), fallback.founder.links),
      education: normalizeFactArray(founder.education, "education", fallback.founder.education),
      work: normalizeFactArray(founder.work, "work", fallback.founder.work),
      projects: normalizeProjectArray(founder.projects, fallback.founder.projects),
      awards: normalizeFactArray(founder.awards, "award", fallback.founder.awards),
      technicalSkills: normalizeFactArray(founder.technicalSkills, "technical_skill", fallback.founder.technicalSkills),
      highAgencySignals: normalizeFactArray(founder.highAgencySignals, "high_agency", fallback.founder.highAgencySignals),
      unusualSignals: normalizeFactArray(founder.unusualSignals, "unusual", fallback.founder.unusualSignals),
      socialProof: normalizeFactArray(founder.socialProof, "social_proof", fallback.founder.socialProof),
      missingFounderInfo: withFallback(
        asStringArray(founder.missingFounderInfo ?? founder.missingFounderInformation),
        fallback.founder.missingFounderInfo
      )
    },
    idea: {
      summary: asString(idea.summary, fallback.idea.summary),
      product: asString(idea.product, fallback.idea.product),
      targetUser: asString(idea.targetUser, fallback.idea.targetUser),
      problem: asString(idea.problem, fallback.idea.problem),
      solution: asString(idea.solution, fallback.idea.solution),
      insight: asString(idea.insight, fallback.idea.insight),
      competitors: withFallback(asStringArray(idea.competitors), fallback.idea.competitors),
      businessModel: asString(idea.businessModel, fallback.idea.businessModel),
      traction: asString(idea.traction, fallback.idea.traction),
      techStack: asString(idea.techStack, fallback.idea.techStack),
      progress: asString(idea.progress, fallback.idea.progress),
      distribution: asString(idea.distribution, fallback.idea.distribution),
      whyNow: asString(idea.whyNow, fallback.idea.whyNow),
      risks: withFallback(asStringArray(idea.risks), fallback.idea.risks),
      missingIdeaInfo: withFallback(asStringArray(idea.missingIdeaInfo), fallback.idea.missingIdeaInfo)
    },
    sources
  };
}

function normalizeFactArray(value: unknown, category: string, fallback: EvidenceFact[]): EvidenceFact[] {
  const items = Array.isArray(value) ? value : typeof value === "string" ? splitUsefulLines(value) : [];
  const facts = items
    .map((item) => normalizeFact(item, category))
    .filter((item): item is EvidenceFact => Boolean(item))
    .slice(0, 24);

  return mergeFacts(facts, fallback).slice(0, 24);
}

function normalizeProjectArray(value: unknown, fallback: ProjectFact[]): ProjectFact[] {
  const items = Array.isArray(value) ? value : typeof value === "string" ? splitUsefulLines(value) : [];
  const projects = items
    .map(normalizeProject)
    .filter((item): item is ProjectFact => Boolean(item))
    .slice(0, 16);

  return mergeFacts(projects, fallback).slice(0, 16);
}

function normalizeFact(value: unknown, category: string): EvidenceFact | null {
  const record = asRecord(value);
  const rawClaim =
    typeof value === "string"
      ? value
      : asString(record.claim ?? record.name ?? record.title ?? record.skill ?? record.text ?? record.description);
  const claim = rawClaim.trim();
  if (!claim) return null;

  const candidate = {
    claim,
    category: asString(record.category, category) || category,
    evidenceText: asString(record.evidenceText ?? record.evidence ?? record.sourceText ?? record.reason, claim),
    sourceId: optionalString(record.sourceId),
    sourceUrl: optionalString(record.sourceUrl ?? record.url),
    confidence: normalizeConfidence(record.confidence)
  };

  return EvidenceFactSchema.parse(candidate);
}

function normalizeProject(value: unknown): ProjectFact | null {
  const fact = normalizeFact(value, "project");
  if (!fact) return null;
  const record = asRecord(value);

  return ProjectFactSchema.parse({
    ...fact,
    name: optionalString(record.name ?? record.title),
    url: optionalString(record.url ?? record.html_url),
    technicalDifficulty: optionalNumber(record.technicalDifficulty ?? record.technical_difficulty),
    impressiveness: optionalNumber(record.impressiveness),
    notes: optionalString(record.notes)
  });
}

function normalizeConfidence(value: unknown): EvidenceFact["confidence"] {
  if (typeof value === "number") {
    const normalized = value <= 1 ? value : value / 100;
    if (normalized >= 0.75) return "high";
    if (normalized >= 0.4) return "medium";
    return "low";
  }

  const text = String(value ?? "").toLowerCase();
  if (text.includes("high") || text.includes("strong") || text.includes("certain")) return "high";
  if (text.includes("medium") || text.includes("moderate") || text.includes("some")) return "medium";
  return "low";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown, fallback = "") {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function optionalString(value: unknown) {
  const text = asString(value).trim();
  return text || undefined;
}

function optionalNumber(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.max(0, Math.min(10, number));
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => asString(item))
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (typeof value === "string") return splitUsefulLines(value);
  return [];
}

function splitUsefulLines(value: string) {
  return value
    .split(/\n|;/)
    .map((item) => item.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);
}

function withFallback<T>(value: T[], fallback: T[]) {
  return value.length ? value : fallback;
}

function mergeFacts<T extends EvidenceFact>(primary: T[], fallback: T[]) {
  const seen = new Set<string>();
  const merged: T[] = [];

  for (const item of [...primary, ...fallback]) {
    const key = item.claim.toLowerCase().replace(/\s+/g, " ").slice(0, 180);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }

  return merged;
}

function buildStructurePrompt(sources: SourceDocument[], input: EngineInput) {
  const sourcePayload = sources.map((source) => ({
    id: source.id,
    sourceType: source.sourceType,
    url: source.url,
    title: source.title,
    rawText: truncateText(source.rawText, 25_000),
    metadata: source.metadata,
    errors: source.errors
  }));

  return JSON.stringify(
    {
      instruction:
        "Extract the structured context exactly in the requested schema. Use evidence snippets and source IDs. Do not invent missing facts. Treat personal websites, resume pages, GitHub READMEs, and pages named accomplishments/coolshit/projects as high-value evidence; aggressively extract awards, shipped projects, usage numbers, unusual technical work, and social proof from them.",
      userInput: input,
      sources: sourcePayload
    },
    null,
    2
  );
}

function buildMockStructuredContext(sources: SourceDocument[], input: EngineInput): StructuredContext {
  const links = sources.map((source) => source.url).filter((url): url is string => Boolean(url));
  const founderManual = [input.founderContext, input.cofounderContext].filter(Boolean).join("\n\n");
  const founderSourceText = sources
    .filter((source) =>
      [
        "github_profile",
        "github_repo",
        "linkedin",
        "personal_website",
        "resume_pdf",
        "manual_founder_context"
      ].includes(source.sourceType)
    )
    .map((source) => source.rawText)
    .join("\n\n");
  const allFounderText = [founderManual, founderSourceText].filter(Boolean).join("\n\n");
  const ideaManual = [input.idea, input.ideaContext].filter(Boolean).join("\n\n");
  const githubProjects = extractGitHubProjects(sources);
  const skills = extractSkills(sources, allFounderText);
  const awards = extractSignals(
    allFounderText,
    /(award|olympiad|inmo|inoi|usamo|usaco|apio|smmc|putnam|elmo|hackathon|paper|published|rank|medal|winner|won|selected|top \d+|worldwide|silver)/i,
    "award"
  );
  const highAgency = extractSignals(
    allFounderText,
    /(built|shipped|launched|sold|automated|scraped|cold|hacked|grew|scaled|started|users|frontpage|grant|bypass|implemented|rewrote)/i,
    "high_agency"
  );

  const founderSummary =
    founderManual.trim() ||
    (githubProjects.length ? `Founder has public GitHub projects including ${githubProjects[0]?.name ?? "repos"}.` : "");

  return {
    founder: {
      summary: founderSummary || "Founder context is sparse. Add concrete achievements, shipped projects, and background.",
      links,
      education: extractSignals(allFounderText, /(school|college|university|iit|mit|stanford|degree|student|education)/i, "education"),
      work: extractSignals(allFounderText, /(worked|intern|job|company|role|engineer|founder)/i, "work"),
      projects: githubProjects.length ? githubProjects : extractManualProjects(allFounderText, links),
      awards,
      technicalSkills: skills,
      highAgencySignals: highAgency,
      unusualSignals: extractSignals(allFounderText, /(weird|unusual|high agency|hacked|non-computer|arbitrage|facebanned|bypass)/i, "unusual"),
      socialProof: extractSignals(allFounderText, /(followers|users|stars|accepted|selected|press|customer|revenue|frontpage|grant|used it)/i, "social_proof"),
      missingFounderInfo: [
        !founderManual.trim() ? "Paste founder background, achievements, and what you have built." : "",
        !skills.length ? "Add concrete technical skills or proof of technical work." : "",
        !awards.length ? "Add awards, papers, exam scores, or competitions if any." : ""
      ].filter(Boolean)
    },
    idea: {
      summary: input.idea || input.ideaContext || "Idea context is sparse.",
      product: pickLine(input.idea) || input.companyName || "",
      targetUser: matchLine(ideaManual, /(for|users?|customers?|target)/i),
      problem: matchLine(ideaManual, /(problem|pain|painful|broken|hard)/i),
      solution: matchLine(ideaManual, /(solution|build|building|product|workflow)/i) || input.idea,
      insight: matchLine(ideaManual, /(insight|non-obvious|different|believe|why)/i),
      competitors: extractCompetitors(ideaManual),
      businessModel: matchLine(ideaManual, /(business model|pricing|charge|subscription|revenue|make money)/i),
      traction: matchLine(ideaManual, /(users?|revenue|waitlist|pilot|customer|traction|growth)/i),
      techStack: matchLine(ideaManual, /(stack|typescript|python|react|next|postgres|llm|ai|model|api)/i),
      progress: matchLine(ideaManual, /(progress|built|prototype|launched|mvp|shipped|demo)/i),
      distribution: matchLine(ideaManual, /(distribution|wedge|go-to-market|sales|seo|community|channel)/i),
      whyNow: matchLine(ideaManual, /(why now|timing|now because|recently|tailwind)/i),
      risks: extractRisks(ideaManual),
      missingIdeaInfo: [
        !input.idea.trim() ? "Describe what you are building in one plain sentence." : "",
        !matchLine(ideaManual, /(users?|customers?|target)/i) ? "Who exactly is the first user?" : "",
        !matchLine(ideaManual, /(users?|revenue|waitlist|pilot|customer|traction|growth)/i)
          ? "Add traction, users, revenue, waitlist, pilots, or explicit none-yet status."
          : "",
        !matchLine(ideaManual, /(competitor|alternative|exists already)/i) ? "Add competitors or alternatives." : ""
      ].filter(Boolean)
    },
    sources
  };
}

function extractGitHubProjects(sources: SourceDocument[]): ProjectFact[] {
  const projects: ProjectFact[] = [];

  for (const source of sources.filter((item) => item.sourceType === "github_profile" || item.sourceType === "github_repo")) {
    const repoBlocks = source.rawText.split(/\n\n+/).filter((block) => block.startsWith("Repo:") || block.startsWith("GitHub repo:"));
    for (const block of repoBlocks.slice(0, 8)) {
      const name = matchValue(block, /(?:Repo|GitHub repo):\s*(.+)/i);
      const url = matchValue(block, /URL:\s*(.+)/i);
      const stars = Number(matchValue(block, /Stars:\s*(\d+)/i) || 0);
      const language = matchValue(block, /Language:\s*(.+)/i);
      const description = matchValue(block, /Description:\s*(.+)/i);
      const difficulty = Math.min(10, Math.max(3, Math.round(4 + Math.log10(stars + 1) * 2 + (language ? 1 : 0))));

      projects.push({
        claim: `${name ?? "GitHub repo"}${description ? `: ${description}` : ""}`,
        category: "project",
        evidenceText: truncateText(block, 800),
        sourceId: source.id,
        sourceUrl: source.url,
        confidence: "high",
        name,
        url,
        technicalDifficulty: difficulty,
        impressiveness: Math.min(10, difficulty + (stars > 10 ? 1 : 0)),
        notes: language ? `Primary language: ${language}` : undefined
      });
    }
  }

  return projects;
}

function extractSkills(sources: SourceDocument[], manual: string): EvidenceFact[] {
  const skills = new Set<string>();
  const text = `${manual}\n${sources.map((source) => source.rawText).join("\n")}`;

  for (const skill of [
    "TypeScript",
    "JavaScript",
    "Python",
    "React",
    "Next.js",
    "Node",
    "Rust",
    "Go",
    "C++",
    "Machine learning",
    "LLMs",
    "Postgres",
    "AWS",
    "Docker"
  ]) {
    if (new RegExp(skill.replace("+", "\\+"), "i").test(text)) skills.add(skill);
  }

  for (const match of text.matchAll(/Language:\s*([^\n]+)/gi)) {
    if (match[1]?.trim()) skills.add(match[1].trim());
  }

  return Array.from(skills).slice(0, 12).map((skill) => ({
    claim: skill,
    category: "technical_skill",
    evidenceText: `Mentioned in provided context or source text: ${skill}`,
    confidence: "medium"
  }));
}

function extractManualProjects(text: string, links: string[]): ProjectFact[] {
  if (!text.trim()) return [];
  const projectLines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => /(built|shipped|launched|project|github|app|website|tool)/i.test(line))
    .slice(0, 5);

  return projectLines.map((line, index) => ({
    claim: line,
    category: "project",
    evidenceText: line,
    sourceUrl: links[index],
    confidence: "medium",
    technicalDifficulty: 5,
    impressiveness: 5
  }));
}

function extractSignals(text: string, pattern: RegExp, category: string): EvidenceFact[] {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 8 && pattern.test(line))
    .slice(0, 8)
    .map((line) => ({
      claim: line,
      category,
      evidenceText: line,
      confidence: "medium" as const
    }));
}

function extractCompetitors(text: string) {
  const line = matchLine(text, /(competitor|alternative|exists already|compete)/i);
  if (!line) return [];
  return line
    .replace(/competitors?|alternatives?|exists already|:/gi, "")
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function extractRisks(text: string) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => /(risk|hard|unclear|challenge|worry|competitor)/i.test(line))
    .slice(0, 5);
}

function matchLine(text: string, pattern: RegExp) {
  return (
    text
      .split(/\n+/)
      .map((line) => line.trim())
      .find((line) => pattern.test(line)) ?? ""
  );
}

function pickLine(text: string) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .find(Boolean);
}

function matchValue(text: string, pattern: RegExp) {
  return text.match(pattern)?.[1]?.trim();
}
