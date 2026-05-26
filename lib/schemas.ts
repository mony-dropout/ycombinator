import { z } from "zod";

export const EngineInputSchema = z.object({
  founderLinks: z.string().default(""),
  founderContext: z.string().default(""),
  idea: z.string().default(""),
  ideaContext: z.string().default(""),
  companyName: z.string().optional().default(""),
  companyUrl: z.string().optional().default(""),
  preferredBatch: z.string().optional().default(""),
  location: z.string().optional().default(""),
  cofounderContext: z.string().optional().default("")
});

export type EngineInput = z.infer<typeof EngineInputSchema>;

export const SourceTypeSchema = z.enum([
  "github_profile",
  "github_repo",
  "linkedin",
  "personal_website",
  "resume_pdf",
  "manual_founder_context",
  "manual_idea_context",
  "idea",
  "other"
]);

export const SourceDocumentSchema = z.object({
  id: z.string(),
  sourceType: SourceTypeSchema,
  url: z.string().optional(),
  title: z.string().optional(),
  rawText: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  errors: z.array(z.string()).optional(),
  fetchedAt: z.string()
});

export type SourceDocument = z.infer<typeof SourceDocumentSchema>;

export const EvidenceFactSchema = z.object({
  claim: z.string(),
  category: z.string(),
  evidenceText: z.string(),
  sourceId: z.string().optional(),
  sourceUrl: z.string().optional(),
  confidence: z.enum(["high", "medium", "low"])
});

export type EvidenceFact = z.infer<typeof EvidenceFactSchema>;

export const ProjectFactSchema = EvidenceFactSchema.extend({
  name: z.string().optional(),
  url: z.string().optional(),
  technicalDifficulty: z.number().min(0).max(10).optional(),
  impressiveness: z.number().min(0).max(10).optional(),
  notes: z.string().optional()
});

export type ProjectFact = z.infer<typeof ProjectFactSchema>;

export const StructuredContextSchema = z.object({
  founder: z.object({
    summary: z.string(),
    links: z.array(z.string()),
    education: z.array(EvidenceFactSchema),
    work: z.array(EvidenceFactSchema),
    projects: z.array(ProjectFactSchema),
    awards: z.array(EvidenceFactSchema),
    technicalSkills: z.array(EvidenceFactSchema),
    highAgencySignals: z.array(EvidenceFactSchema),
    unusualSignals: z.array(EvidenceFactSchema),
    socialProof: z.array(EvidenceFactSchema),
    missingFounderInfo: z.array(z.string())
  }),
  idea: z.object({
    summary: z.string(),
    product: z.string(),
    targetUser: z.string(),
    problem: z.string(),
    solution: z.string(),
    insight: z.string(),
    competitors: z.array(z.string()),
    businessModel: z.string(),
    traction: z.string(),
    techStack: z.string(),
    progress: z.string(),
    distribution: z.string(),
    whyNow: z.string(),
    risks: z.array(z.string()),
    missingIdeaInfo: z.array(z.string())
  }),
  sources: z.array(SourceDocumentSchema)
});

export type StructuredContext = z.infer<typeof StructuredContextSchema>;

export const SourceDigestSchema = z.object({
  sourceId: z.string(),
  sourceType: SourceTypeSchema,
  url: z.string().optional(),
  title: z.string().optional(),
  summary: z.string(),
  usefulDetails: z.array(z.string()),
  errors: z.array(z.string()).optional()
});

export const ResearchDossierSchema = z.object({
  sourceDigest: z.array(SourceDigestSchema),
  founder: z.object({
    name: z.string(),
    education: z.string(),
    educationSignal: z.string(),
    jobsExperience: z.string(),
    projectsBuilt: z.array(z.string()),
    awardsExamsCompetitions: z.array(z.string()),
    testScores: z.array(z.string()),
    technicalProfile: z.string(),
    highAgencyStories: z.array(z.string()),
    socialProof: z.array(z.string()),
    strongestSignals: z.array(z.string()),
    weakOrMissingInfo: z.array(z.string()),
    rawFounderDump: z.string()
  }),
  company: z.object({
    name: z.string(),
    urls: z.array(z.string()),
    product: z.string(),
    oneLine: z.string(),
    targetUser: z.string(),
    problem: z.string(),
    solution: z.string(),
    coreInsight: z.string(),
    progress: z.string(),
    traction: z.string(),
    revenue: z.string(),
    competitors: z.array(z.string()),
    businessModel: z.string(),
    distribution: z.string(),
    whyNow: z.string(),
    risks: z.array(z.string()),
    rawIdeaDump: z.string()
  }),
  applicationStrategy: z.object({
    bestFounderAngle: z.string(),
    bestIdeaAngle: z.string(),
    strongestPossibleAnswers: z.array(z.string()),
    toneNotes: z.string(),
    unansweredDetails: z.array(z.string())
  }),
  sources: z.array(SourceDocumentSchema)
});

export type SourceDigest = z.infer<typeof SourceDigestSchema>;
export type ResearchDossier = z.infer<typeof ResearchDossierSchema>;

export const YCQuestionSchema = z.object({
  id: z.string(),
  section: z.string(),
  question: z.string(),
  answerability: z.enum(["answer", "needs_user", "skip"])
});

export type YCQuestion = z.infer<typeof YCQuestionSchema>;

export const ApplicationAnswerSchema = z.object({
  questionId: z.string(),
  section: z.string(),
  question: z.string(),
  answer: z.string(),
  status: z.enum(["answered", "needs_user", "skipped"]),
  confidence: z.enum(["high", "medium", "low"]),
  evidenceUsed: z.array(z.string()),
  notes: z.string().optional()
});

export type ApplicationAnswer = z.infer<typeof ApplicationAnswerSchema>;

export const YCApplicationSchema = z.object({
  answers: z.array(ApplicationAnswerSchema),
  oneLineCompany: z.string(),
  founderSummary: z.string(),
  ideaSummary: z.string(),
  missingInfoQuestions: z.array(z.string())
});

export type YCApplication = z.infer<typeof YCApplicationSchema>;

export const ScoreComponentSchema = z.object({
  name: z.string(),
  score: z.number().min(0).max(100),
  weight: z.number(),
  explanation: z.string(),
  evidenceUsed: z.array(z.string()),
  applicable: z.boolean().optional()
});

export type ScoreComponent = z.infer<typeof ScoreComponentSchema>;

export const ScorecardSchema = z.object({
  finalScore: z.number().min(0).max(100),
  founderScore: z.number().min(0).max(100),
  businessScore: z.number().min(0).max(100),
  founderScoreRaw: z.number().min(0).max(1).optional(),
  businessScoreRaw: z.number().min(0).max(1).optional(),
  components: z.array(ScoreComponentSchema),
  verdictLabel: z.string(),
  summary: z.string(),
  strongestSignals: z.array(z.string()),
  biggestWeaknesses: z.array(z.string()),
  waysToImprove: z.array(z.string()),
  memeRoast: z.string().optional()
});

export type Scorecard = z.infer<typeof ScorecardSchema>;

export const EngineMetadataSchema = z.object({
  startedAt: z.string(),
  completedAt: z.string(),
  sourceCount: z.number(),
  fetchedUrls: z.array(z.string()),
  failedUrls: z.array(z.string()),
  modelNames: z.object({
    extractor: z.string(),
    writer: z.string(),
    judge: z.string()
  }),
  warnings: z.array(z.string())
});

export type EngineMetadata = z.infer<typeof EngineMetadataSchema>;

export const EngineResultSchema = z.object({
  researchDossier: ResearchDossierSchema,
  application: YCApplicationSchema,
  scorecard: ScorecardSchema,
  metadata: EngineMetadataSchema
});

export type EngineResult = z.infer<typeof EngineResultSchema>;
