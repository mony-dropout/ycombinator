import { z } from "zod";
import { getModelNames, generateStructured } from "../ai/client";
import { JUDGE_COMPONENT_GUIDANCE, JUDGE_SYSTEM_PROMPT } from "../prompts/judge";
import type { ResearchDossier, Scorecard, YCApplication } from "../schemas";
import { ScorecardSchema } from "../schemas";
import { clamp } from "../utils";

const FOUNDER_COMPONENTS = [
  { name: "founder_smartness", groupWeight: 1 },
  { name: "tech_ability", groupWeight: 1 },
  { name: "founder_pedigree", groupWeight: 1 },
  { name: "founder_exceptionalness", groupWeight: 2 }
];

const BUSINESS_COMPONENTS = [
  { name: "idea_good", groupWeight: 2 },
  { name: "founder_idea", groupWeight: 1 },
  { name: "traction", groupWeight: 2 }
];

const COMPONENTS = [...FOUNDER_COMPONENTS, ...BUSINESS_COMPONENTS];

type FormulaComponent = (typeof COMPONENTS)[number];

export async function scoreApplication({
  dossier,
  application
}: {
  dossier: ResearchDossier;
  application: YCApplication;
}): Promise<Scorecard> {
  const raw = await generateStructured<Scorecard>({
    model: getModelNames().judge,
    schemaName: "Scorecard",
    schema: createLooseScorecardSchema(dossier, application),
    system: JUDGE_SYSTEM_PROMPT,
    user: JSON.stringify(
      {
        instruction:
          "Score each component strictly across the full 0-100 range. Mark traction not applicable only if there is no real traction/proxy traction. The app computes founderScore, businessScore, and finalScore from the formula.",
        requiredComponents: COMPONENTS.map((component) => ({
          ...component,
          guidance: JUDGE_COMPONENT_GUIDANCE[component.name as keyof typeof JUDGE_COMPONENT_GUIDANCE]
        })),
        researchDossier: dossier,
        generatedApplication: application
      },
      null,
      2
    ),
    mock: () => buildMockScorecard(dossier, application)
  });

  return normalizeScorecard(raw, dossier);
}

function createLooseScorecardSchema(dossier: ResearchDossier, application: YCApplication): z.ZodType<Scorecard> {
  return z.preprocess((value) => normalizeScorecardOutput(value, dossier, application), ScorecardSchema);
}

function normalizeScorecardOutput(value: unknown, dossier: ResearchDossier, application: YCApplication): Scorecard {
  const fallback = buildMockScorecard(dossier, application);
  const root = asRecord(value);
  const rawComponents = getRawComponents(root);

  return {
    finalScore: 0,
    founderScore: 0,
    businessScore: 0,
    founderScoreRaw: 0,
    businessScoreRaw: 0,
    components: COMPONENTS.map((component) => {
      const fallbackComponent = fallback.components.find((item) => item.name === component.name);
      const raw = findRawComponent(rawComponents, component.name);
      const record = asRecord(raw);
      const applicable = normalizeApplicable(record.applicable, component.name, dossier);

      return {
        name: component.name,
        score: clamp(parseScore(record.score ?? record.value, fallbackComponent?.score ?? 50), 0, 100),
        weight: component.groupWeight,
        explanation: asString(
          record.explanation ?? record.reason ?? record.why,
          fallbackComponent?.explanation ?? "No explanation returned."
        ),
        evidenceUsed: withFallback(
          asStringArray(record.evidenceUsed ?? record.evidence ?? record.signals ?? record.evidence_used),
          fallbackComponent?.evidenceUsed ?? []
        ),
        applicable
      };
    }),
    verdictLabel: asString(root.verdictLabel ?? root.verdict_label, fallback.verdictLabel),
    summary: asString(root.summary, fallback.summary),
    strongestSignals: withFallback(
      asStringArray(root.strongestSignals ?? root.strongest_signals),
      fallback.strongestSignals
    ),
    biggestWeaknesses: withFallback(
      asStringArray(root.biggestWeaknesses ?? root.biggest_weaknesses),
      fallback.biggestWeaknesses
    ),
    waysToImprove: withFallback(asStringArray(root.waysToImprove ?? root.ways_to_improve), fallback.waysToImprove),
    memeRoast: optionalString(root.memeRoast ?? root.meme_roast) ?? fallback.memeRoast
  };
}

function buildMockScorecard(dossier: ResearchDossier, application: YCApplication): Scorecard {
  const projects = dossier.founder.projectsBuilt.join("\n");
  const awards = dossier.founder.awardsExamsCompetitions.join("\n");
  const technical = dossier.founder.technicalProfile;
  const pedigreeText = [dossier.founder.education, dossier.founder.jobsExperience].join("\n");
  const tractionText = [dossier.company.traction, dossier.company.revenue].join("\n");

  const scores: Record<string, number> = {
    founder_smartness: 25 + signalBoost(awards, /(top|rank|olympiad|inmo|inoi|apio|smmc|putnam|elmo|selected|math|cs|paper)/i, 60),
    tech_ability: 25 + signalBoost(`${technical}\n${projects}`, /(built|implemented|github|repo|ml|c\+\+|python|typescript|smart contract|sat|users)/i, 60),
    founder_pedigree: 20 + signalBoost(pedigreeText, /(iit|mit|stanford|harvard|berkeley|phd|btech|intern|research|engineer)/i, 55),
    founder_exceptionalness:
      25 + signalBoost([...dossier.founder.highAgencyStories, ...dossier.founder.socialProof, projects].join("\n"), /(users|%|dean|frontpage|broke|bypass|launched|grant|speed|shut down|viral)/i, 65),
    idea_good: 30 + signalBoost([dossier.company.product, dossier.company.coreInsight, dossier.company.problem].join("\n"), /(memory|database|agent|pain|workflow|daily|model|context|control|pendant)/i, 45),
    founder_idea: 30 + signalBoost(`${technical}\n${dossier.applicationStrategy.bestFounderAngle}\n${dossier.company.product}`, /(ai|ml|agent|context|built|implemented|technical|users|model)/i, 45),
    traction: hasTraction(dossier) ? 25 + signalBoost(tractionText, /(users|revenue|waitlist|pilot|customer|mrr|paid|\d)/i, 60) : 0
  };

  const components = COMPONENTS.map((component) => ({
    name: component.name,
    weight: component.groupWeight,
    score: clamp(Math.round(scores[component.name] ?? 50), 0, 100),
    explanation: mockExplanation(component.name, scores[component.name] ?? 50, dossier),
    evidenceUsed: pickSignals(component.name, dossier, application),
    applicable: normalizeApplicable(undefined, component.name, dossier)
  }));

  return normalizeScorecard(
    {
      finalScore: 0,
      founderScore: 0,
      businessScore: 0,
      founderScoreRaw: 0,
      businessScoreRaw: 0,
      components,
      verdictLabel: "",
      summary: "Mock score generated because OPENAI_API_KEY is missing.",
      strongestSignals: [
        ...dossier.founder.strongestSignals,
        ...dossier.founder.projectsBuilt.slice(0, 2),
        dossier.company.coreInsight
      ].filter(Boolean).slice(0, 8),
      biggestWeaknesses: [
        !hasTraction(dossier) ? "No explicit product traction yet." : "",
        !dossier.company.businessModel ? "Business model is still mostly inferred." : "",
        !dossier.company.competitors.length ? "Competitor analysis needs sharper names." : ""
      ].filter(Boolean),
      waysToImprove: [
        "Add exact product progress, users, waitlist, revenue, or no-yet status.",
        "Make the one non-obvious insight painfully clear.",
        "Add product demo URL and strongest technical proof."
      ],
      memeRoast: "Founder signal is doing pushups; product traction still needs to show up to the gym."
    },
    dossier
  );
}

function normalizeScorecard(scorecard: Scorecard, dossier: ResearchDossier): Scorecard {
  const byName = new Map(scorecard.components.map((component) => [normalizeComponentName(component.name), component]));
  const completed = COMPONENTS.map((component) => {
    const existing = byName.get(component.name);
    const applicable = normalizeApplicable(existing?.applicable, component.name, dossier);
    return {
      name: component.name,
      weight: component.groupWeight,
      score: clamp(Math.round(existing?.score ?? 50), 0, 100),
      explanation: existing?.explanation || "No model explanation returned.",
      evidenceUsed: existing?.evidenceUsed ?? [],
      applicable
    };
  });
  const components = normalizeDisplayWeights(completed);
  const founderScoreRaw = weightedGroupScore(completed, FOUNDER_COMPONENTS);
  const businessScoreRaw = weightedGroupScore(completed, BUSINESS_COMPONENTS);
  const ycScoreRaw = Math.pow(founderScoreRaw, 0.7) * Math.pow(businessScoreRaw, 0.3);
  const founderScore = Math.round(founderScoreRaw * 100);
  const businessScore = Math.round(businessScoreRaw * 100);
  const finalScore = Math.ceil(ycScoreRaw * 100);

  return {
    ...scorecard,
    finalScore,
    founderScore,
    businessScore,
    founderScoreRaw,
    businessScoreRaw,
    components,
    verdictLabel: verdictLabel(finalScore)
  };
}

function verdictLabel(score: number) {
  if (score >= 90) return "Basically cracked";
  if (score >= 82) return "Fundable if the story survives diligence";
  if (score >= 72) return "Real interview-shaped signal";
  if (score >= 62) return "Interesting but still risky";
  if (score >= 45) return "Some signal, weak application";
  return "Default dead unless hidden context is huge";
}

function normalizeApplicable(value: unknown, name: string, dossier: ResearchDossier) {
  if (typeof value === "boolean") return value;
  const text = asString(value).toLowerCase();
  if (["false", "no", "not applicable", "n/a"].includes(text)) return false;
  if (["true", "yes", "applicable"].includes(text)) return true;
  if (name === "traction") return hasTraction(dossier);
  return true;
}

function hasTraction(dossier: ResearchDossier) {
  const text = [dossier.company.traction, dossier.company.revenue].join(" ");
  if (!text.trim()) return false;
  if (/(no users?|no revenue|not yet|pre[- ]?launch|pre[- ]?revenue|just started|building out the software)/i.test(text)) {
    return false;
  }
  return Boolean(
    text.match(
      /(\d[\d,.\s]*(users?|customers?|waitlist|mrr|arr|revenue|paid|pilots?|signups?))|revenue|waitlist|pilot|customer|mrr|arr|paid/i
    )
  );
}

function signalBoost(text: string, pattern: RegExp, max: number) {
  const matches = text
    .split(/\n+/)
    .filter((line) => pattern.test(line))
    .slice(0, 10).length;
  return Math.min(max, matches * Math.ceil(max / 8));
}

function mockExplanation(name: string, score: number, dossier: ResearchDossier) {
  const guidance = JUDGE_COMPONENT_GUIDANCE[name as keyof typeof JUDGE_COMPONENT_GUIDANCE];
  const prefix = score >= 75 ? "Strong" : score >= 60 ? "Decent" : "Weak or underspecified";
  return `${prefix} ${name}. ${guidance ?? ""}`.trim();
}

function pickSignals(name: string, dossier: ResearchDossier, application: YCApplication) {
  if (name === "idea_good" || name === "founder_idea") {
    return [dossier.company.product, dossier.company.coreInsight, application.ideaSummary].filter(Boolean).slice(0, 4);
  }
  if (name === "traction") return [dossier.company.traction, dossier.company.revenue].filter(Boolean);
  return [
    ...dossier.founder.strongestSignals,
    ...dossier.founder.awardsExamsCompetitions.slice(0, 3),
    ...dossier.founder.projectsBuilt.slice(0, 3)
  ].filter(Boolean).slice(0, 6);
}

function getRawComponents(root: Record<string, unknown>) {
  const candidate = root.components ?? root.componentScores ?? root.component_scores;
  if (Array.isArray(candidate)) return candidate;
  if (candidate && typeof candidate === "object") {
    return Object.entries(candidate as Record<string, unknown>).map(([key, value]) => ({
      ...asRecord(value),
      name: asRecord(value).name ?? key
    }));
  }
  return [];
}

function findRawComponent(rawComponents: unknown[], name: string) {
  return rawComponents.find((item) => normalizeComponentName(asString(asRecord(item).name)) === name);
}

function normalizeDisplayWeights(
  components: Array<Scorecard["components"][number] & { weight: number }>
): Scorecard["components"] {
  return components.map((component) => {
    const group = FOUNDER_COMPONENTS.some((item) => item.name === component.name)
      ? FOUNDER_COMPONENTS
      : BUSINESS_COMPONENTS;
    const activeTotal =
      group
        .filter((item) => components.find((componentItem) => componentItem.name === item.name)?.applicable !== false)
        .reduce((sum, item) => sum + item.groupWeight, 0) || 1;
    return {
      ...component,
      weight: component.applicable === false ? 0 : component.weight / activeTotal
    };
  });
}

function weightedGroupScore(
  components: Array<Scorecard["components"][number] & { weight: number }>,
  group: FormulaComponent[]
) {
  const active = group
    .map((item) => ({
      ...item,
      component: components.find((component) => component.name === item.name)
    }))
    .filter((item) => item.component && item.component.applicable !== false);
  const totalWeight = active.reduce((sum, item) => sum + item.groupWeight, 0) || 1;
  return clamp(
    active.reduce((sum, item) => sum + ((item.component?.score ?? 0) / 100) * item.groupWeight, 0) / totalWeight,
    0,
    1
  );
}

function normalizeComponentName(name: string) {
  const normalized = name.trim().toLowerCase();
  if (normalized === "idea_quality") return "idea_good";
  if (normalized === "founder_idea_fit") return "founder_idea";
  return normalized;
}

function parseScore(value: unknown, fallback: number) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string") {
    const match = value.match(/\d+(?:\.\d+)?/);
    if (match) return Math.round(Number(match[0]));
  }
  return fallback;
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

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => asString(item))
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
