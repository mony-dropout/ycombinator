import { z } from "zod";
import { getModelNames, generateStructured } from "../ai/client";
import { APPLICATION_WRITER_SYSTEM_PROMPT } from "../prompts/applicationWriter";
import { getQuestionWritingGuidance } from "../prompts/questionGuidance";
import type { ApplicationAnswer, EngineInput, ResearchDossier, YCApplication, YCQuestion } from "../schemas";
import { YCApplicationSchema } from "../schemas";
import { truncateText } from "../utils";

export async function writeApplication({
  dossier,
  questions,
  input
}: {
  dossier: ResearchDossier;
  questions: YCQuestion[];
  input: EngineInput;
}): Promise<YCApplication> {
  return generateStructured<YCApplication>({
    model: getModelNames().writer,
    schemaName: "YCApplication",
    schema: createLooseYCApplicationSchema(dossier, questions, input),
    system: APPLICATION_WRITER_SYSTEM_PROMPT,
    user: buildWriterPrompt(dossier, questions, input),
    mock: () => buildMockApplication(dossier, questions, input)
  });
}

function buildWriterPrompt(dossier: ResearchDossier, questions: YCQuestion[], input: EngineInput) {
  return JSON.stringify(
    {
      instruction:
        "Write the strongest honest YC application as if you are the founder. Return strict JSON matching YCApplication. Preserve every questionId.",
      input,
      questionPrompts: questions.map((question) => ({
        ...question,
        systemPromptForThisQuestion: getQuestionWritingGuidance(question),
        maxCharacters: getQuestionMaxChars(question)
      })),
      researchDossier: dossierForWriter(dossier),
      outputRules: {
        answerEveryQuestion: true,
        preserveIds: true,
        noMarkdown: true,
        evidenceUsedCanBeEmpty: true,
        noRawDumps: true,
        copyPasteReady: true
      }
    },
    null,
    2
  );
}

function dossierForWriter(dossier: ResearchDossier) {
  return {
    sourceDigest: dossier.sourceDigest.map((source) => ({
      sourceType: source.sourceType,
      url: source.url,
      title: source.title,
      summary: source.summary,
      usefulDetails: source.usefulDetails.slice(0, 10),
      errors: source.errors
    })),
    founder: {
      name: dossier.founder.name,
      education: dossier.founder.education,
      educationSignal: dossier.founder.educationSignal,
      jobsExperience: dossier.founder.jobsExperience,
      projectsBuilt: dossier.founder.projectsBuilt.slice(0, 12),
      awardsExamsCompetitions: dossier.founder.awardsExamsCompetitions.slice(0, 12),
      testScores: dossier.founder.testScores.slice(0, 8),
      technicalProfile: truncateText(dossier.founder.technicalProfile, 1200),
      highAgencyStories: dossier.founder.highAgencyStories.slice(0, 8),
      socialProof: dossier.founder.socialProof.slice(0, 8),
      strongestSignals: dossier.founder.strongestSignals.slice(0, 10),
      weakOrMissingInfo: dossier.founder.weakOrMissingInfo
    },
    company: {
      ...dossier.company,
      rawIdeaDump: truncateText(dossier.company.rawIdeaDump, 1600)
    },
    applicationStrategy: dossier.applicationStrategy
  };
}

function createLooseYCApplicationSchema(
  dossier: ResearchDossier,
  questions: YCQuestion[],
  input: EngineInput
): z.ZodType<YCApplication> {
  return z.preprocess((value) => normalizeApplicationOutput(value, dossier, questions, input), YCApplicationSchema);
}

function normalizeApplicationOutput(
  value: unknown,
  dossier: ResearchDossier,
  questions: YCQuestion[],
  input: EngineInput
): YCApplication {
  const fallback = buildMockApplication(dossier, questions, input);
  const root = asRecord(value);
  const rawAnswers = getRawAnswers(root);

  const answers = questions.map((question, index) => {
    const fallbackAnswer = fallback.answers[index] ?? answerQuestion(question, dossier, input);
    const raw = findRawAnswer(rawAnswers, question, index);
    if (raw === undefined) return fallbackAnswer;

    const record = asRecord(raw);
    const rawAnswerText =
      typeof raw === "string"
        ? raw
        : asString(record.answer ?? record.response ?? record.text ?? record.value, fallbackAnswer.answer);
    const answer = cleanApplicationAnswer(question, rawAnswerText.trim(), dossier, input, fallbackAnswer);

    return {
      questionId: question.id,
      section: question.section,
      question: question.question,
      answer,
      status: normalizeStatus(record.status, answer, question.answerability, fallbackAnswer.status),
      confidence: normalizeConfidence(record.confidence, fallbackAnswer.confidence),
      evidenceUsed: asStringArray(record.evidenceUsed ?? record.evidence ?? record.sources ?? record.evidence_used),
      notes: optionalString(record.notes ?? record.note ?? record.missingDetail) ?? fallbackAnswer.notes
    };
  });

  return {
    answers,
    oneLineCompany: asString(root.oneLineCompany ?? root.one_line_company, fallback.oneLineCompany),
    founderSummary: asString(root.founderSummary ?? root.founder_summary, fallback.founderSummary),
    ideaSummary: asString(root.ideaSummary ?? root.idea_summary, fallback.ideaSummary),
    missingInfoQuestions: withFallback(
      asStringArray(root.missingInfoQuestions ?? root.missing_info_questions),
      answers.filter((answer) => answer.status === "needs_user").map((answer) => answer.notes || answer.question)
    )
  };
}

function getRawAnswers(root: Record<string, unknown>) {
  const candidate = root.answers ?? root.applicationAnswers ?? root.application_answers;
  if (Array.isArray(candidate)) return candidate;
  if (candidate && typeof candidate === "object") {
    return Object.entries(candidate as Record<string, unknown>).map(([key, value]) => ({
      ...asRecord(value),
      questionId: asRecord(value).questionId ?? key
    }));
  }
  return [];
}

function findRawAnswer(rawAnswers: unknown[], question: YCQuestion, index: number) {
  const byId = rawAnswers.find((item) => asString(asRecord(item).questionId) === question.id);
  if (byId !== undefined) return byId;

  const byQuestion = rawAnswers.find((item) => asString(asRecord(item).question).trim() === question.question);
  if (byQuestion !== undefined) return byQuestion;

  return rawAnswers[index];
}

function buildMockApplication(dossier: ResearchDossier, questions: YCQuestion[], input: EngineInput): YCApplication {
  const answers = questions.map((question) => answerQuestion(question, dossier, input));

  return {
    answers,
    oneLineCompany: oneLineCompany(dossier, input),
    founderSummary: founderSummary(dossier),
    ideaSummary: ideaSummary(dossier, input),
    missingInfoQuestions: answers
      .filter((answer) => answer.status === "needs_user")
      .map((answer) => answer.notes || answer.question)
  };
}

function answerQuestion(question: YCQuestion, dossier: ResearchDossier, input: EngineInput): ApplicationAnswer {
  const q = question.question.toLowerCase();

  if (question.answerability === "skip") {
    return buildAnswer(question, "", "skipped", "low", "Skipped because this requires an upload or external artifact.");
  }

  if (question.answerability === "needs_user") {
    return buildAnswer(question, "", "needs_user", "low", "This exact legal/fundraising/personal detail should not be inferred.");
  }

  if (/^name$|founder name/.test(q)) {
    return dossier.founder.name
      ? buildAnswer(question, dossier.founder.name, "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add founder name.");
  }

  if (/technical founder/.test(q)) {
    const answer = technicalFounderAnswer(dossier);
    return buildAnswer(question, answer, "answered", answer.startsWith("Yes") ? "high" : "medium");
  }

  if (/education|currently in school/.test(q)) {
    return dossier.founder.education
      ? buildAnswer(question, dossier.founder.education, "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add education/current school status.");
  }

  if (/most impressive|built or achieved/.test(q)) {
    const answer = mostImpressiveAnswer(dossier);
    return buildAnswer(question, answer, answer.includes("need to add") ? "needs_user" : "answered", "medium");
  }

  if (/things.*built|built before|include urls/.test(q)) {
    const projects = bestProjectLines(dossier);
    return projects.length
      ? buildAnswer(question, projects.join("\n"), "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add 2-4 strong projects with URLs/usage numbers.");
  }

  if (/competitions|awards|papers/.test(q)) {
    const awards = awardsAnswer(dossier);
    return awards
      ? buildAnswer(question, awards, "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add competitions, awards, papers, or say none.");
  }

  if (/test scores/.test(q)) {
    const scores = testScoresAnswer(dossier);
    return scores
      ? buildAnswer(question, scores, "answered", "medium")
      : buildAnswer(question, "No standardized test scores provided.", "answered", "medium");
  }

  if (/programs|clubs|hacker houses/.test(q)) {
    const programs = dossier.founder.rawFounderDump
      .split(/\n+/)
      .filter((line) => /(program|club|hacker house|yc|accelerator|fellowship)/i.test(line))
      .slice(0, 5);
    return programs.length
      ? buildAnswer(question, programs.join("\n"), "answered", "medium")
      : buildAnswer(question, "", "needs_user", "low", "Add programs/clubs/hacker houses, or say none.");
  }

  if (/company name/.test(q)) {
    return buildAnswer(question, input.companyName || dossier.company.name || generateCompanyName(dossier), "answered", "high");
  }

  if (/50 characters|describe what/.test(q)) {
    return buildAnswer(question, companyDescription50(dossier, input), "answered", "medium");
  }

  if (/company url|product.*url|link to the product/.test(q)) {
    const url = input.companyUrl || dossier.company.urls[0] || "";
    return url
      ? buildAnswer(question, url, "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add product/company URL, or leave blank if none exists.");
  }

  if (/what.*company.*make|going to make/.test(q)) {
    return buildAnswer(question, productDescription(dossier, input), "answered", "medium");
  }

  if (/where do you live|location|based/.test(q)) {
    return input.location
      ? buildAnswer(question, input.location, "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add current/company location.");
  }

  if (/how far along|how long/.test(q)) {
    return dossier.company.progress
      ? buildAnswer(question, dossier.company.progress, "answered", "medium")
      : buildAnswer(question, "", "needs_user", "low", "Add progress/time spent.");
  }

  if (/tech stack/.test(q)) {
    const stack = techStackAnswer(dossier);
    return stack
      ? buildAnswer(question, stack, "answered", "medium")
      : buildAnswer(question, "", "needs_user", "low", "Add planned/current tech stack.");
  }

  if (/people using|are people using/.test(q)) {
    const traction = dossier.company.traction || inferNoUsers(input.ideaContext);
    return traction
      ? buildAnswer(question, traction, "answered", "medium")
      : buildAnswer(question, "", "needs_user", "low", "Add users/waitlist/pilots or say no users yet.");
  }

  if (/revenue/.test(q)) {
    const revenue = dossier.company.revenue || inferNoRevenue(input.ideaContext);
    return revenue
      ? buildAnswer(question, revenue, "answered", "medium")
      : buildAnswer(question, "", "needs_user", "low", "Add revenue status or say no revenue yet.");
  }

  if (/why did you pick|picked this idea|why this idea/.test(q)) {
    return buildAnswer(question, whyThisIdea(dossier), "answered", "medium");
  }

  if (/competitors|what do you understand/.test(q)) {
    return buildAnswer(question, competitorsAnswer(dossier), "answered", "medium");
  }

  if (/make money|business model|how much could/.test(q)) {
    return buildAnswer(question, businessModelAnswer(dossier), "answered", "medium");
  }

  if (/other ideas/.test(q)) {
    return buildAnswer(question, "", "needs_user", "low", "List other ideas considered, or say none.");
  }

  if (/what batch/.test(q)) {
    return input.preferredBatch
      ? buildAnswer(question, input.preferredBatch, "answered", "high")
      : buildAnswer(question, "", "needs_user", "low", "Add preferred YC batch.");
  }

  if (/convinced.*apply|y combinator/.test(q)) {
    return buildAnswer(
      question,
      `YC seems like the highest-density place to turn ${dossier.company.name || "this"} from "this should exist" into a real company fast. I want the pressure, the blunt feedback, and the kind of people who will tell me exactly which parts are delusion and then help me make the non-delusional part huge.`,
      "answered",
      "medium"
    );
  }

  const generic = firstUseful(dossier.company.rawIdeaDump, dossier.founder.rawFounderDump);
  return generic
    ? buildAnswer(question, truncateText(generic, 900), "answered", "low")
    : buildAnswer(question, "", "needs_user", "low", "Add more context for this question.");
}

function buildAnswer(
  question: YCQuestion,
  answer: string,
  status: ApplicationAnswer["status"],
  confidence: ApplicationAnswer["confidence"],
  notes?: string
): ApplicationAnswer {
  return {
    questionId: question.id,
    section: question.section,
    question: question.question,
    answer,
    status,
    confidence,
    evidenceUsed: [],
    notes
  };
}

function cleanApplicationAnswer(
  question: YCQuestion,
  modelAnswer: string,
  dossier: ResearchDossier,
  input: EngineInput,
  fallbackAnswer: ApplicationAnswer
) {
  const q = question.question.toLowerCase();
  const exact = exactOrConstrainedAnswer(question, dossier, input);
  if (exact !== null) return exact;

  const maxChars = getQuestionMaxChars(question);
  const cleaned = cleanupText(modelAnswer);
  if (!cleaned || isDumpAnswer(cleaned, question) || cleaned.length > maxChars * 1.35) {
    return cleanupText(fallbackAnswer.answer).slice(0, maxChars).trim();
  }

  if (/competitors|make money|business model|why did you pick|company going to make|what.*make/i.test(q)) {
    return truncateAtSentence(cleaned, maxChars);
  }

  return cleaned;
}

function exactOrConstrainedAnswer(question: YCQuestion, dossier: ResearchDossier, input: EngineInput): string | null {
  const q = question.question.toLowerCase();

  if (/^name$|founder name/.test(q)) return dossier.founder.name;
  if (/technical founder/.test(q)) return technicalFounderAnswer(dossier);
  if (/education|currently in school/.test(q)) return dossier.founder.education;
  if (/most impressive|built or achieved/.test(q)) return mostImpressiveAnswer(dossier);
  if (/things.*built|built before|include urls/.test(q)) return bestProjectLines(dossier).join("\n");
  if (/competitions|awards|papers/.test(q)) return awardsAnswer(dossier);
  if (/test scores/.test(q)) return testScoresAnswer(dossier) || "No standardized test scores provided.";
  if (/programs|clubs|hacker houses/.test(q)) return programsAnswer(dossier);
  if (/company name/.test(q)) return input.companyName || dossier.company.name || generateCompanyName(dossier);
  if (/50 characters|describe what/.test(q)) return companyDescription50(dossier, input);
  if (/company url|product.*url|link to the product/.test(q)) return input.companyUrl || dossier.company.urls[0] || "";
  if (/where do you live|location|based/.test(q)) return input.location;
  if (/how far along|how long/.test(q)) return progressAnswer(dossier, input);
  if (/tech stack/.test(q)) return techStackAnswer(dossier);
  if (/people using|are people using/.test(q)) return dossier.company.traction || inferNoUsers(input.ideaContext);
  if (/revenue/.test(q)) return dossier.company.revenue || inferNoRevenue(input.ideaContext);
  if (/what batch/.test(q)) return input.preferredBatch;

  return null;
}

function technicalFounderAnswer(dossier: ResearchDossier) {
  const projectBits = [
    hasSignal(dossier, /(iitsocial|1500 users|4k users)/i) ? "iitsocial.com" : "",
    hasSignal(dossier, /(doimog|2900 users)/i) ? "doimog.com" : "",
    hasSignal(dossier, /(hinge|arcface|pgd|adversarial)/i) ? "HingeML" : "",
    hasSignal(dossier, /(exos|aave|erc|smart.?contract)/i) ? "EXOS" : "",
    hasSignal(dossier, /(ramsey|r\(3,t\)|r\(3,8\))/i) ? "Ramsey SAT" : ""
  ].filter(Boolean);

  if (!projectBits.length && !dossier.founder.technicalProfile) return "No.";
  return `Yes. I write code; I built ${projectBits.slice(0, 4).join(", ")}${projectBits.length ? "." : ""}`;
}

function mostImpressiveAnswer(dossier: ResearchDossier) {
  const iitSocial = pickLine(
    [...dossier.founder.projectsBuilt, ...dossier.founder.highAgencyStories, ...dossier.founder.socialProof],
    /(iitsocial|1500 users|4k users|80%|dean|frontpage)/i
  );
  if (iitSocial) {
    return `I built iitsocial.com, a campus social network where everyone at IIT Delhi got a page. It got 1500 users in 2 hours and about 4k users in 26 hours, over 80% of campus, before the Dean made me shut it down.`;
  }

  const doimog = pickLine(dossier.founder.projectsBuilt, /(doimog|2900 users|60%)/i);
  if (doimog) {
    return `I built doimog.com, a face-rating/leaderboard site that got over 2900 users in a week and more than 60% of IIT Delhi used it.`;
  }

  const hinge = pickLine(dossier.founder.projectsBuilt, /(hinge|face|arcface|pgd|adversarial)/i);
  if (hinge) {
    return `I built a black-box adversarial ML pipeline to bypass Hinge's face-recognition ban, implementing ArcFace, PGD, and EOT from papers in a local sandbox.`;
  }

  const award = pickLine(dossier.founder.awardsExamsCompetitions, /(inmo|inoi|apio|top|rank|selected)/i);
  if (award) return `My strongest non-startup achievement is ${compressLine(award, 220)}.`;

  return "I need to add the cleanest single achievement here.";
}

function bestProjectLines(dossier: ResearchDossier) {
  const candidates = [
    hasSignal(dossier, /(iitsocial|1500 users|4k users|80%|dean)/i)
      ? "iitsocial.com: anonymous campus social network for IIT Delhi. Scraped LDAP to create pages for students; got 1500 users in 2 hours and about 4k users in 26 hours before the Dean made me shut it down."
      : "",
    hasSignal(dossier, /(doimog|2900 users|60%|face)/i)
      ? "doimog.com: face-rating/leaderboard site that computed objective face metrics from photos. Got 2900+ users in a week and over 60% of IIT Delhi used it."
      : "",
    hasSignal(dossier, /(hinge|arcface|pgd|adversarial|face.?recognition)/i)
      ? "HingeML: black-box adversarial ML pipeline to bypass face-recognition bans; implemented ArcFace, PGD, and EOT from papers in a local sandbox."
      : "",
    hasSignal(dossier, /(exos|aave|erc|smart.?contract|cryptographic)/i)
      ? "EXOS: privacy-preserving lending/borrowing/swapping on Aave using cryptographic commitments, relayed execution, and ERC-4626 static wrappers."
      : "",
    hasSignal(dossier, /(ramsey|r\(3,t\)|r\(3,8\))/i)
      ? "Ramsey SAT: encoded the triangular Ramsey problem R(3,t) as SAT and found up to R(3,8) on my laptop."
      : ""
  ].filter(Boolean);

  return uniqueStrings(candidates)
    .slice(0, 4)
    .map((item) => compressProjectLine(item));
}

function awardsAnswer(dossier: ResearchDossier) {
  return uniqueStrings(
    dossier.founder.awardsExamsCompetitions.filter(isRealAwardLine)
  )
    .slice(0, 8)
    .map((item) => compressLine(item, 180))
    .join("\n");
}

function testScoresAnswer(dossier: ResearchDossier) {
  const scores = uniqueStrings(
    [...dossier.founder.testScores, ...dossier.founder.awardsExamsCompetitions].filter(isTestScoreLine)
  )
    .slice(0, 6)
    .map((item) => compressLine(item, 160))
    .join("\n");

  if (!scores) return "";
  if (!/(sat score|act score|jee)/i.test(scores)) return `No standardized test scores provided. Relevant exam/contest ranks:\n${scores}`;
  return scores;
}

function programsAnswer(dossier: ResearchDossier) {
  return uniqueStrings(
    dossier.founder.rawFounderDump
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => /(program|club|hacker house|accelerator|fellowship)/i.test(line))
  )
    .slice(0, 4)
    .join("\n");
}

function isRealAwardLine(item: string) {
  if (/(hinge|doimog|exos|ramsey|iitsocial|users|aave|erc|face|leaderboard|project euler|diestel|apostol|clrs|WORK EVERY)/i.test(item)) {
    return false;
  }

  return /(inmo|inoi|apio|smmc|putnam|elmo|olympiad|selected to represent|top \d+|worldwide|silver|paper published|published paper|won .*hackathon|hackathon winner)/i.test(
    item
  );
}

function isTestScoreLine(item: string) {
  if (/(ramsey sat|github|repo|doimog|exos|hinge|iitsocial|users|project|aave|erc|face|leaderboard|diestel|apostol|clrs|WORK EVERY)/i.test(item)) {
    return false;
  }

  return /(inmo|inoi|apio|smmc|putnam|elmo|jee|sat score|act score|top \d+|rank \d+|ranked)/i.test(item);
}

function hasSignal(dossier: ResearchDossier, pattern: RegExp) {
  return [
    ...dossier.founder.projectsBuilt,
    ...dossier.founder.highAgencyStories,
    ...dossier.founder.socialProof,
    dossier.founder.technicalProfile
  ].some((item) => pattern.test(item));
}

function oneLineCompany(dossier: ResearchDossier, input: EngineInput) {
  return companyDescription50(dossier, input);
}

function companyDescription50(dossier: ResearchDossier, input: EngineInput) {
  const raw = [
    dossier.company.oneLine,
    /quavil/i.test(dossier.company.name) ? "Personal AI memory pendant" : "",
    dossier.company.product,
    firstUsefulLine(input.idea)
  ].find((item) => item && !sameText(item, dossier.company.name));
  const line = cleanupText(raw || generateCompanyName(dossier));
  return line.length <= 50 ? line : line.slice(0, 50).trim();
}

function productDescription(dossier: ResearchDossier, input: EngineInput) {
  const product = firstProductLine(dossier, input);
  if (/quavil/i.test(dossier.company.name || input.companyName)) {
    return "Quavil is an AI pendant that listens throughout the day, builds a personal memory model, and lets you search your life like a database. The long-term version can use that context to help control coding agents and other workflows. I just started working on it and am building out the software.";
  }

  const parts = [
    `${dossier.company.name || input.companyName || "The company"} is building ${product}.`,
    dossier.company.targetUser ? `It is for ${dossier.company.targetUser}.` : "",
    dossier.company.coreInsight ? `The core insight is ${dossier.company.coreInsight}.` : "",
    dossier.company.progress ? `Current progress: ${dossier.company.progress}.` : ""
  ].filter(Boolean);
  return parts.join(" ");
}

function whyThisIdea(dossier: ResearchDossier) {
  return [
    dossier.company.problem ? `The problem is ${dossier.company.problem}.` : "",
    dossier.company.coreInsight ? `The non-obvious insight is ${dossier.company.coreInsight}.` : "",
    dossier.applicationStrategy.bestFounderAngle ? `I am a good fit because ${dossier.applicationStrategy.bestFounderAngle}.` : ""
  ]
    .filter(Boolean)
    .join(" ");
}

function competitorsAnswer(dossier: ResearchDossier) {
  const competitors = dossier.company.competitors.length
    ? dossier.company.competitors.join(", ")
    : "generic AI assistants, wearable AI recorders, personal CRM/memory tools, and human note-taking workflows";
  const insight =
    dossier.company.coreInsight ||
    "the product needs to build a persistent model of the person, not just record transcripts or answer one-off prompts";
  return `Competitors/alternatives include ${competitors}. What I think they miss: ${insight}.`;
}

function businessModelAnswer(dossier: ResearchDossier) {
  if (dossier.company.businessModel) return dossier.company.businessModel;

  const product = dossier.company.name || "the product";
  const user = dossier.company.targetUser || "power users";
  return `${product} can start as a paid subscription for ${user}. If users pay $20-50/month and this becomes daily-use memory/inference infrastructure, the path is first prosumers, then teams/companies that want personal context plugged into work. The upside is large if it becomes the interface through which people search memory and delegate actions.`;
}

function progressAnswer(dossier: ResearchDossier, input: EngineInput) {
  const explicit = dossier.company.progress || firstUsefulLine(input.ideaContext);
  if (/just started|trying to build|started working/i.test(explicit)) return "I just started working on this and am building out the software.";
  return explicit;
}

function techStackAnswer(dossier: ResearchDossier) {
  const text = [dossier.company.rawIdeaDump, dossier.founder.technicalProfile].join("\n");
  const stack = [
    /typescript|next\.?js|react/i.test(text) ? "TypeScript/React/Next.js" : "",
    /python/i.test(text) ? "Python" : "",
    /llm|openai|ai model|model/i.test(text) ? "LLMs/AI models" : "",
    /solidity|erc|smart.?contract/i.test(text) ? "Solidity/smart contracts" : "",
    /c\+\+|cpp/i.test(text) ? "C++" : ""
  ].filter(Boolean);

  if (stack.length) return uniqueStrings(stack).join(", ");
  return compressLine(dossier.founder.technicalProfile, 240);
}

function getQuestionMaxChars(question: YCQuestion) {
  const q = question.question.toLowerCase();
  if (/^name$|company name|company url|product.*url|50 characters|technical founder|school|education|revenue|people using|what batch|location/.test(q)) {
    return 220;
  }
  if (/most impressive|test scores|competitions|awards|programs|clubs/.test(q)) return 650;
  if (/things.*built|built before/.test(q)) return 1100;
  if (/competitors|make money|company going to make|why did you pick/.test(q)) return 1200;
  return 800;
}

function isDumpAnswer(answer: string, question: YCQuestion) {
  const q = question.question.toLowerCase();
  if (/README fetch failed|GitHub 404|Recent repositories|Public repos|WORK EVERY SINGLE MOMENT|Make a goal, answer two softball/i.test(answer)) {
    return true;
  }
  if (/(technical founder|test scores|50 characters|education|company name|company url)/.test(q) && answer.length > getQuestionMaxChars(question)) {
    return true;
  }
  if (!/(things.*built|awards|competitions)/.test(q) && answer.split(/\n/).length > 8) return true;
  const firstHalf = answer.slice(0, Math.floor(answer.length / 2));
  const secondHalf = answer.slice(Math.floor(answer.length / 2));
  return firstHalf.length > 120 && secondHalf.includes(firstHalf.slice(0, 120));
}

function cleanupText(value: string) {
  return value
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/README fetch failed:[^\n]+/gi, "")
    .trim();
}

function truncateAtSentence(value: string, maxChars: number) {
  if (value.length <= maxChars) return value;
  const clipped = value.slice(0, maxChars);
  const lastStop = Math.max(clipped.lastIndexOf("."), clipped.lastIndexOf("?"), clipped.lastIndexOf("!"));
  return (lastStop > maxChars * 0.55 ? clipped.slice(0, lastStop + 1) : clipped).trim();
}

function pickLine(lines: string[], pattern: RegExp) {
  return lines.find((line) => pattern.test(line)) ?? "";
}

function compressProjectLine(value: string) {
  const line = compressLine(value, 330);
  if (/iitsocial/i.test(line) && !/iitsocial\.com/i.test(line)) return `iitsocial.com: ${line}`;
  if (/doimog/i.test(line) && !/doimog\.com/i.test(line)) return `doimog.com: ${line}`;
  if (/exos/i.test(line) && !/^EXOS/i.test(line)) return `EXOS: ${line}`;
  if (/hinge/i.test(line) && !/^HingeML/i.test(line)) return `HingeML: ${line}`;
  if (/ramsey/i.test(line) && !/^Ramsey SAT/i.test(line)) return `Ramsey SAT: ${line}`;
  return line;
}

function compressLine(value: string, maxChars: number) {
  const cleaned = cleanupText(value)
    .replace(/^[-*]\s*/, "")
    .replace(/\s+\./g, ".")
    .trim();
  return truncateAtSentence(cleaned, maxChars);
}

function uniqueStrings(values: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    const cleaned = cleanupText(value);
    const key = cleaned.toLowerCase().replace(/\s+/g, " ").slice(0, 140);
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

function sameText(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function founderSummary(dossier: ResearchDossier) {
  return [dossier.founder.name, dossier.founder.education, ...dossier.founder.strongestSignals.slice(0, 4)]
    .filter(Boolean)
    .join(" | ");
}

function ideaSummary(dossier: ResearchDossier, input: EngineInput) {
  return [dossier.company.name, dossier.company.product || input.idea, dossier.company.coreInsight].filter(Boolean).join(" | ");
}

function generateCompanyName(dossier: ResearchDossier) {
  return dossier.company.product.split(/\s+/).slice(0, 2).join(" ") || "Unnamed company";
}

function inferNoUsers(text: string) {
  if (/no users|not.*users|just started|pre[- ]?launch/i.test(text)) return "No users yet.";
  return "";
}

function inferNoRevenue(text: string) {
  if (/no revenue|not.*revenue|just started|pre[- ]?revenue/i.test(text)) return "No revenue yet.";
  return "";
}

function firstUseful(...values: Array<string | undefined>) {
  return values.find((value) => value?.trim())?.trim() ?? "";
}

function firstUsefulLine(value: string) {
  return value
    .split(/\n+/)
    .map((line) => line.trim())
    .find(Boolean) ?? "";
}

function firstProductLine(dossier: ResearchDossier, input: EngineInput) {
  const companyName = (dossier.company.name || input.companyName).trim().toLowerCase();
  return (
    [dossier.company.product, ...input.idea.split(/\n+/)]
      .map((line) => line.trim())
      .find((line) => line && line.toLowerCase() !== companyName) ?? "the product"
  );
}

function normalizeStatus(
  value: unknown,
  answer: string,
  answerability: YCQuestion["answerability"],
  fallback: ApplicationAnswer["status"]
): ApplicationAnswer["status"] {
  if (answerability === "skip") return "skipped";
  if (!answer.trim()) return fallback;
  const text = asString(value).toLowerCase();
  if (text.includes("skip")) return "skipped";
  if (text.includes("need") || text.includes("missing") || text.includes("user")) return "needs_user";
  if (text.includes("answer")) return "answered";
  if (answerability === "needs_user") return "needs_user";
  if (answer.trim()) return "answered";
  return fallback;
}

function normalizeConfidence(value: unknown, fallback: ApplicationAnswer["confidence"]): ApplicationAnswer["confidence"] {
  if (typeof value === "number") {
    const normalized = value <= 1 ? value : value / 100;
    if (normalized >= 0.75) return "high";
    if (normalized >= 0.4) return "medium";
    return "low";
  }

  const text = asString(value).toLowerCase();
  if (text.includes("high") || text.includes("strong") || text.includes("certain")) return "high";
  if (text.includes("medium") || text.includes("moderate") || text.includes("some")) return "medium";
  if (text.includes("low") || text.includes("weak") || text.includes("uncertain")) return "low";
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
