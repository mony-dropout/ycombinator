import { z } from "zod";
import { getModelNames, generateStructured } from "../ai/client";
import { RESEARCH_DOSSIER_SYSTEM_PROMPT } from "../prompts/researchDossier";
import type { EngineInput, ResearchDossier, SourceDocument, SourceDigest } from "../schemas";
import { ResearchDossierSchema } from "../schemas";
import { truncateText } from "../utils";

const MAX_SOURCE_CHARS = 45_000;
const MAX_TOTAL_SOURCE_CHARS = 180_000;

export async function compileResearchDossier(
  sources: SourceDocument[],
  input: EngineInput
): Promise<ResearchDossier> {
  return generateStructured<ResearchDossier>({
    model: getModelNames().extractor,
    schemaName: "ResearchDossier",
    schema: createLooseDossierSchema(sources, input),
    system: RESEARCH_DOSSIER_SYSTEM_PROMPT,
    user: buildDossierPrompt(sources, input),
    mock: () => buildMockDossier(sources, input)
  });
}

function buildDossierPrompt(sources: SourceDocument[], input: EngineInput) {
  let remaining = MAX_TOTAL_SOURCE_CHARS;
  const sourcePayload = sources.map((source) => {
    const maxForSource = Math.max(0, Math.min(MAX_SOURCE_CHARS, remaining));
    const rawText = truncateText(source.rawText, maxForSource);
    remaining -= rawText.length;

    return {
      id: source.id,
      sourceType: source.sourceType,
      url: source.url,
      title: source.title,
      rawText,
      metadata: source.metadata,
      errors: source.errors
    };
  });

  return JSON.stringify(
    {
      instruction:
        "Compile a dense research dossier. Do not write YC answers yet. Preserve concrete facts, numbers, projects, awards, and funny/high-agency details.",
      userInput: input,
      sources: sourcePayload
    },
    null,
    2
  );
}

function createLooseDossierSchema(sources: SourceDocument[], input: EngineInput): z.ZodType<ResearchDossier> {
  return z.preprocess((value) => normalizeDossier(value, sources, input), ResearchDossierSchema);
}

function normalizeDossier(value: unknown, sources: SourceDocument[], input: EngineInput): ResearchDossier {
  const fallback = buildMockDossier(sources, input);
  const root = asRecord(value);
  const founder = asRecord(root.founder);
  const company = asRecord(root.company ?? root.idea ?? root.startup);
  const strategy = asRecord(root.applicationStrategy ?? root.application_strategy);

  return {
    sourceDigest: normalizeSourceDigest(root.sourceDigest ?? root.source_digest, sources),
    founder: {
      name: asString(founder.name, fallback.founder.name),
      education: asString(founder.education, fallback.founder.education),
      educationSignal: asString(founder.educationSignal ?? founder.education_signal, fallback.founder.educationSignal),
      jobsExperience: asString(founder.jobsExperience ?? founder.jobs_experience, fallback.founder.jobsExperience),
      projectsBuilt: withFallback(
        mergeStringLists(
          fallback.founder.projectsBuilt,
          asStringArray(founder.projectsBuilt ?? founder.projects_built ?? founder.projects)
        ),
        fallback.founder.projectsBuilt
      ),
      awardsExamsCompetitions: withFallback(
        mergeStringLists(
          fallback.founder.awardsExamsCompetitions,
          asStringArray(
            founder.awardsExamsCompetitions ??
              founder.awards_exams_competitions ??
              founder.awards ??
              founder.competitions
          )
        ),
        fallback.founder.awardsExamsCompetitions
      ),
      testScores: withFallback(asStringArray(founder.testScores ?? founder.test_scores), fallback.founder.testScores),
      technicalProfile: asString(
        founder.technicalProfile ?? founder.technical_profile,
        fallback.founder.technicalProfile
      ),
      highAgencyStories: withFallback(
        mergeStringLists(
          fallback.founder.highAgencyStories,
          asStringArray(founder.highAgencyStories ?? founder.high_agency_stories)
        ),
        fallback.founder.highAgencyStories
      ),
      socialProof: withFallback(
        mergeStringLists(fallback.founder.socialProof, asStringArray(founder.socialProof ?? founder.social_proof)),
        fallback.founder.socialProof
      ),
      strongestSignals: withFallback(
        mergeStringLists(
          fallback.founder.strongestSignals,
          asStringArray(founder.strongestSignals ?? founder.strongest_signals)
        ),
        fallback.founder.strongestSignals
      ),
      weakOrMissingInfo: withFallback(
        asStringArray(founder.weakOrMissingInfo ?? founder.weak_or_missing_info),
        fallback.founder.weakOrMissingInfo
      ),
      rawFounderDump: asString(founder.rawFounderDump ?? founder.raw_founder_dump, fallback.founder.rawFounderDump)
    },
    company: {
      name: asString(company.name, input.companyName || fallback.company.name),
      urls: withFallback(asStringArray(company.urls ?? company.url), fallback.company.urls),
      product: asString(company.product, fallback.company.product),
      oneLine: asString(company.oneLine ?? company.one_line, fallback.company.oneLine),
      targetUser: asString(company.targetUser ?? company.target_user, fallback.company.targetUser),
      problem: asString(company.problem, fallback.company.problem),
      solution: asString(company.solution, fallback.company.solution),
      coreInsight: asString(company.coreInsight ?? company.core_insight ?? company.insight, fallback.company.coreInsight),
      progress: asString(company.progress, fallback.company.progress),
      traction: asString(company.traction, fallback.company.traction),
      revenue: asString(company.revenue, fallback.company.revenue),
      competitors: withFallback(asStringArray(company.competitors), fallback.company.competitors),
      businessModel: asString(company.businessModel ?? company.business_model, fallback.company.businessModel),
      distribution: asString(company.distribution, fallback.company.distribution),
      whyNow: asString(company.whyNow ?? company.why_now, fallback.company.whyNow),
      risks: withFallback(asStringArray(company.risks), fallback.company.risks),
      rawIdeaDump: asString(company.rawIdeaDump ?? company.raw_idea_dump, fallback.company.rawIdeaDump)
    },
    applicationStrategy: {
      bestFounderAngle: asString(
        strategy.bestFounderAngle ?? strategy.best_founder_angle,
        fallback.applicationStrategy.bestFounderAngle
      ),
      bestIdeaAngle: asString(strategy.bestIdeaAngle ?? strategy.best_idea_angle, fallback.applicationStrategy.bestIdeaAngle),
      strongestPossibleAnswers: withFallback(
        asStringArray(strategy.strongestPossibleAnswers ?? strategy.strongest_possible_answers),
        fallback.applicationStrategy.strongestPossibleAnswers
      ),
      toneNotes: asString(strategy.toneNotes ?? strategy.tone_notes, fallback.applicationStrategy.toneNotes),
      unansweredDetails: withFallback(
        asStringArray(strategy.unansweredDetails ?? strategy.unanswered_details),
        fallback.applicationStrategy.unansweredDetails
      )
    },
    sources
  };
}

function normalizeSourceDigest(value: unknown, sources: SourceDocument[]): SourceDigest[] {
  const raw = Array.isArray(value) ? value : [];
  const byId = new Map(raw.map((item) => [asString(asRecord(item).sourceId ?? asRecord(item).id), asRecord(item)]));

  return sources.map((source) => {
    const record = byId.get(source.id) ?? {};
    return {
      sourceId: source.id,
      sourceType: source.sourceType,
      url: source.url,
      title: source.title,
      summary: asString(record.summary, summarizeSource(source)),
      usefulDetails: withFallback(asStringArray(record.usefulDetails ?? record.useful_details), extractUsefulLines(source.rawText)),
      errors: source.errors
    };
  });
}

function buildMockDossier(sources: SourceDocument[], input: EngineInput): ResearchDossier {
  const founderText = sources
    .filter((source) => source.sourceType !== "idea" && source.sourceType !== "manual_idea_context")
    .map((source) => source.rawText)
    .join("\n\n");
  const ideaText = [input.idea, input.ideaContext, ...sources.filter((source) => source.sourceType === "idea" || source.sourceType === "manual_idea_context" || source.url === input.companyUrl).map((source) => source.rawText)]
    .filter(Boolean)
    .join("\n\n");
  const projects = extractLines(founderText, /(built|launched|project|github|repo|users|iitsocial|doimog|ramsey|exos|hinge|site|app|tool)/i, 10);
  const awards = extractLines(founderText, /(award|olympiad|inmo|inoi|apio|smmc|putnam|elmo|rank|selected|top \d+|paper|published|score|won .*hackathon|hackathon winner)/i, 10);
  const socialProof = extractLines(founderText, /(users|revenue|frontpage|grant|followers|selected|accepted|used it|over \d+|%)/i, 8);
  const highAgency = extractLines(founderText, /(built|launched|scraped|bypass|broke|hacked|shut down|dean|speedran|learnt|implemented)/i, 8);

  return {
    sourceDigest: normalizeSourceDigest([], sources),
    founder: {
      name: extractName(input, founderText),
      education: firstLine(founderText, /(iit|mit|stanford|harvard|school|college|university|btech|phd|degree)/i),
      educationSignal: "Unknown unless explicitly listed. Strong schools like IIT Delhi, MIT, Stanford, Harvard, etc. should be treated as strong signal.",
      jobsExperience: firstLine(founderText, /(intern|worked|job|role|engineer|founder|company)/i),
      projectsBuilt: projects,
      awardsExamsCompetitions: awards,
      testScores: extractLines(founderText, /(sat|act|jee|rank|score|test)/i, 5),
      technicalProfile: extractTechnicalProfile(founderText),
      highAgencyStories: highAgency,
      socialProof,
      strongestSignals: [...awards.slice(0, 3), ...projects.slice(0, 3), ...socialProof.slice(0, 3)].slice(0, 8),
      weakOrMissingInfo: [
        !founderText.trim() ? "Founder context is sparse." : "",
        !projects.length ? "Need stronger project list." : "",
        !awards.length ? "Awards/exams/competitions not found." : ""
      ].filter(Boolean),
      rawFounderDump: truncateText(founderText || input.founderContext, 18_000)
    },
    company: {
      name: input.companyName || "Unnamed company",
      urls: [input.companyUrl, ...sources.map((source) => source.url).filter((url): url is string => Boolean(url))]
        .filter(Boolean)
        .slice(0, 8),
      product: firstUsefulLine(input.idea) || input.companyName,
      oneLine: truncateText(firstUsefulLine(input.idea) || input.companyName || "Startup product", 50),
      targetUser: firstLine(ideaText, /(for|users?|customers?|founders|students|developers|teams)/i),
      problem: firstLine(ideaText, /(problem|pain|hard|broken|solve)/i),
      solution: firstLine(ideaText, /(build|building|product|solution|assistant|app|platform|pendant)/i) || input.idea,
      coreInsight: firstLine(ideaText, /(insight|different|already has context|why|non-obvious)/i),
      progress: firstLine(ideaText, /(started|mvp|prototype|built|launched|working|shipped)/i),
      traction: firstLine(ideaText, /(users?|revenue|waitlist|pilot|customer|traction)/i),
      revenue: firstLine(ideaText, /(revenue|money|paid|mrr|arr|sales)/i),
      competitors: extractLines(ideaText, /(competitor|alternative|chatgpt|replika|humane|rabbit|omi|limitless|consultant)/i, 8),
      businessModel: firstLine(ideaText, /(charge|subscription|business model|pricing|ads|revenue|make money)/i),
      distribution: firstLine(ideaText, /(distribution|wedge|viral|campus|seo|sales|community|channel)/i),
      whyNow: firstLine(ideaText, /(why now|now|timing|llm|ai|recent)/i),
      risks: extractLines(ideaText, /(risk|hard|challenge|competitor|privacy|battery|trust)/i, 8),
      rawIdeaDump: truncateText(ideaText, 18_000)
    },
    applicationStrategy: {
      bestFounderAngle: [...awards, ...highAgency, ...projects].slice(0, 3).join(" | "),
      bestIdeaAngle: input.idea || "Explain the product in plain terms.",
      strongestPossibleAnswers: [...awards.slice(0, 2), ...projects.slice(0, 3), input.idea].filter(Boolean),
      toneNotes: "Plainspoken, sharp, specific, slightly cheeky when the facts support it.",
      unansweredDetails: [
        !input.ideaContext.match(/revenue/i) ? "Revenue status" : "",
        !input.ideaContext.match(/users|waitlist|pilot/i) ? "Users/traction status" : ""
      ].filter(Boolean)
    },
    sources
  };
}

function summarizeSource(source: SourceDocument) {
  if (source.errors?.length) return `${source.title ?? source.sourceType}: fetch failed or partial.`;
  return `${source.title ?? source.sourceType}: ${truncateText(source.rawText.replace(/\s+/g, " ").trim(), 280)}`;
}

function extractUsefulLines(text: string) {
  return extractLines(
    text,
    /(built|launched|users|revenue|award|olympiad|rank|selected|github|project|product|problem|competitor|money|school|university|iit|mit|stanford|harvard)/i,
    12
  );
}

function extractLines(text: string, pattern: RegExp, limit: number) {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 6 && pattern.test(line) && !isBoilerplateLine(line))
    .sort((a, b) => signalScore(b) - signalScore(a))
    .slice(0, limit);
}

function firstLine(text: string, pattern: RegExp) {
  return extractLines(text, pattern, 1)[0] ?? "";
}

function firstUsefulLine(text: string) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .find(Boolean) ?? "";
}

function extractName(input: EngineInput, founderText: string) {
  const cofounder = firstUsefulLine(input.cofounderContext);
  if (cofounder) return cofounder;
  const profileName = founderText.match(/Name:\s*([^\n]+)/i)?.[1]?.trim();
  return profileName || "";
}

function extractTechnicalProfile(text: string) {
  const signals = extractLines(
    text,
    /(typescript|javascript|python|react|next|node|c\+\+|rust|go|ml|machine learning|smart contract|solidity|github|repo|implemented|built|coded|code)/i,
    10
  );
  return signals.length ? signals.join("\n") : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown, fallback = "") {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => {
        if (typeof item === "string") return [item];
        const record = asRecord(item);
        return [record.text, record.claim, record.name, record.summary, record.description].map((entry) => asString(entry));
      })
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(/\n|;/)
      .map((item) => item.replace(/^[-*]\s*/, "").trim())
      .filter(Boolean);
  }
  return [];
}

function withFallback<T>(value: T[], fallback: T[]) {
  return value.length ? value : fallback;
}

function mergeStringLists(preferred: string[], extra: string[]) {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const item of [...preferred, ...extra]) {
    const cleaned = item.replace(/\s+/g, " ").trim();
    if (!cleaned || isBoilerplateLine(cleaned)) continue;
    const key = cleaned.toLowerCase().slice(0, 220);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(cleaned);
  }

  return merged.sort((a, b) => signalScore(b) - signalScore(a));
}

function isBoilerplateLine(line: string) {
  return /^(url|github profile|name|bio|company|blog|location|public repos|followers|following|recent repositories|repo|description|stars|forks|language|topics|created|pushed|size|readme excerpts|readme for)[\s:]/i.test(
    line
  );
}

function signalScore(line: string) {
  let score = 0;
  if (/(inmo|inoi|apio|smmc|putnam|elmo|olympiad|top \d+|rank|selected|worldwide|silver)/i.test(line)) score += 30;
  if (/(iitsocial|doimog|exos|hingeml|hinge|ramsey|lifeatuni|msgeveryone)/i.test(line)) score += 25;
  if (/(\d+[,.]?\d*\s*(users|people)|users|%|frontpage|grant|revenue|waitlist|pilot|customer)/i.test(line)) score += 20;
  if (/(implemented|scraped|launched|built|bypass|cryptographic|smart-contract|machine learning|sat|pgd|arcface)/i.test(line)) score += 15;
  if (line.length > 120) score += 5;
  return score;
}
