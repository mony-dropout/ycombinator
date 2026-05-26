import { getModelNames } from "../ai/client";
import { parseLinks } from "../links";
import type { EngineInput, EngineResult, SourceDocument } from "../schemas";
import { EngineInputSchema, EngineResultSchema } from "../schemas";
import { collectCompetitorResearch } from "../research/competitors";
import { collectSourceDocuments } from "../scrape";
import { nowIso, stableId } from "../utils";
import { loadYCQuestions } from "../yc/questions";
import { compileResearchDossier } from "./compileDossier";
import { scoreApplication } from "./score";
import { writeApplication } from "./writeApplication";

export async function runApplicationEngine(rawInput: EngineInput): Promise<EngineResult> {
  const input = EngineInputSchema.parse(rawInput);
  const startedAt = nowIso();

  const parsedLinks = parseLinks([input.founderLinks, input.companyUrl].filter(Boolean).join("\n"));
  const sourceDocuments = await collectSourceDocuments(parsedLinks.map((link) => link.url));
  const competitorResearch = await collectCompetitorResearch(input);
  const manualSources = buildManualSources(input);
  const allSources = [...sourceDocuments, ...(competitorResearch ? [competitorResearch] : []), ...manualSources];

  const researchDossier = await compileResearchDossier(allSources, input);
  const questions = await loadYCQuestions();
  const application = await writeApplication({ dossier: researchDossier, questions, input });
  const scorecard = await scoreApplication({ dossier: researchDossier, application });

  const fetchedDocuments = [...sourceDocuments, ...(competitorResearch ? [competitorResearch] : [])];
  const failedUrls = fetchedDocuments
    .filter((source) => source.errors?.length)
    .map((source) => source.url)
    .filter((url): url is string => Boolean(url));
  const warnings = [
    ...fetchedDocuments.flatMap((source) => source.errors?.map((error) => `${source.url ?? source.id}: ${error}`) ?? []),
    !process.env.OPENAI_API_KEY ? "OPENAI_API_KEY is missing; deterministic mock generation was used." : ""
  ].filter(Boolean);

  return EngineResultSchema.parse({
    researchDossier,
    application,
    scorecard,
    metadata: {
      startedAt,
      completedAt: nowIso(),
      sourceCount: allSources.length,
      fetchedUrls: fetchedDocuments.map((source) => source.url).filter(Boolean),
      failedUrls,
      modelNames: getModelNames(),
      warnings
    }
  });
}

function buildManualSources(input: EngineInput): SourceDocument[] {
  const fetchedAt = nowIso();
  const sources: SourceDocument[] = [];

  if (input.founderContext.trim() || input.cofounderContext.trim()) {
    const rawText = [input.founderContext, input.cofounderContext ? `Cofounders:\n${input.cofounderContext}` : ""]
      .filter(Boolean)
      .join("\n\n");
    sources.push({
      id: stableId("manual_founder_context", rawText),
      sourceType: "manual_founder_context",
      title: "Manual founder context",
      rawText,
      fetchedAt
    });
  }

  if (input.idea.trim()) {
    sources.push({
      id: stableId("idea", input.idea),
      sourceType: "idea",
      title: "Startup idea",
      rawText: input.idea,
      fetchedAt
    });
  }

  if (input.ideaContext.trim()) {
    sources.push({
      id: stableId("manual_idea_context", input.ideaContext),
      sourceType: "manual_idea_context",
      title: "Manual idea context",
      rawText: input.ideaContext,
      fetchedAt
    });
  }

  return sources;
}
