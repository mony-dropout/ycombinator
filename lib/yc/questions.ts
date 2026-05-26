import { readFile } from "fs/promises";
import path from "path";
import type { YCQuestion } from "../schemas";
import { stableId } from "../utils";

const FALLBACK_QUESTIONS: Array<{ section: string; question: string }> = [
  { section: "Founder/accomplishments", question: "What is your title, or if you haven't set it yet, main responsibility?" },
  { section: "Founder/accomplishments", question: "Are you a technical founder?" },
  { section: "Founder/accomplishments", question: "Are you currently in school?" },
  {
    section: "Founder/accomplishments",
    question: "Please tell us about a time you most successfully hacked some non-computer system to your advantage."
  },
  {
    section: "Founder/accomplishments",
    question:
      "Please tell us in one or two sentences about the most impressive thing other than this startup that you have built or achieved."
  },
  { section: "Founder/accomplishments", question: "Tell us about things you've built before. Include URLs if possible." },
  {
    section: "Founder/accomplishments",
    question: "List any competitions/awards you have won, or papers you've published."
  },
  { section: "Founder/accomplishments", question: "List any relevant or impressive test scores." },
  {
    section: "Founder/accomplishments",
    question:
      "List any entrepreneurship programs, clubs, or hacker houses you have participated in or are currently participating in."
  },
  { section: "Founder/accomplishments", question: "Who writes code, or does other technical work on your product?" },
  { section: "Company", question: "Company name" },
  { section: "Company", question: "Describe what your company does in 50 characters or less." },
  { section: "Company", question: "Company URL, if any" },
  { section: "Company", question: "Please provide a link to the product, if any." },
  { section: "Company", question: "What is your company going to make?" },
  { section: "Company", question: "Where do you live now, and where would the company be based after YC?" },
  { section: "Company", question: "Explain your decision regarding location." },
  { section: "Progress", question: "How far along are you?" },
  { section: "Progress", question: "How long have each of you been working on this?" },
  { section: "Progress", question: "What tech stack are you using, or planning to use?" },
  { section: "Progress", question: "Are people using your product?" },
  { section: "Progress", question: "Do you have revenue?" },
  { section: "Idea", question: "Why did you pick this idea to work on?" },
  { section: "Idea", question: "Who are your competitors? What do you understand about your business that they don't?" },
  { section: "Idea", question: "How do or will you make money? How much could you make?" },
  { section: "Idea", question: "If you had any other ideas you considered applying with, please list them." },
  { section: "Equity/curious", question: "Have you formed ANY legal entity yet?" },
  { section: "Equity/curious", question: "Have you taken any investment yet?" },
  { section: "Equity/curious", question: "Are you currently fundraising?" },
  { section: "Equity/curious", question: "What convinced you to apply to Y Combinator?" },
  { section: "Equity/curious", question: "How did you hear about Y Combinator?" },
  { section: "Equity/curious", question: "What batch do you want to apply for?" }
];

export async function loadYCQuestions(): Promise<YCQuestion[]> {
  const filePath = path.join(process.cwd(), "ycquestions.txt");

  try {
    const content = await readFile(filePath, "utf8");
    const parsed = parseYCQuestions(content);
    if (parsed.length) return parsed;
  } catch {
    // Fall through to built-in defaults.
  }

  return FALLBACK_QUESTIONS.map((item, index) => buildQuestion(item.section, item.question, index));
}

export function parseYCQuestions(content: string): YCQuestion[] {
  const questions: YCQuestion[] = [];
  let section = "General";

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const bullet = line.match(/^[-*]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    const heading = line.match(/^(.{2,80}):$/);

    if (heading && !bullet) {
      section = toTitleCase(heading[1].trim());
      continue;
    }

    const question = bullet?.[1]?.trim() ?? numbered?.[1]?.trim() ?? line;
    questions.push(buildQuestion(section, question, questions.length));
  }

  return questions;
}

function buildQuestion(section: string, question: string, index: number): YCQuestion {
  return {
    id: stableId(`q${index}`, `${section}:${question}`),
    section,
    question,
    answerability: inferAnswerability(question)
  };
}

function inferAnswerability(question: string): YCQuestion["answerability"] {
  const lower = question.toLowerCase();

  if (/(video|demo).*upload|founder video|application video|recording/.test(lower)) {
    return "skip";
  }

  if (
    /(legal entity|formed any|incorporat|equity|investment|investor|fundraising|fundraise|runway|bank|ssn|phone|gender|race|ethnicity|date of birth|address)/.test(
      lower
    )
  ) {
    return "needs_user";
  }

  return "answer";
}

function toTitleCase(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}
