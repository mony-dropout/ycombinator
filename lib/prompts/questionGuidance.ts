import type { YCQuestion } from "../schemas";

export function getQuestionWritingGuidance(question: YCQuestion): string {
  const text = question.question.toLowerCase();

  if (/(legal entity|formed any|incorporat|equity|investment|fundraising|fundraise|phone|gender)/i.test(text)) {
    return "Do not infer legal, equity, fundraising, phone, or demographic details. Mark needs_user unless explicitly provided.";
  }

  if (/^name$|founder name/i.test(text)) {
    return "Write only the founder name if found. If not found, needs_user.";
  }

  if (/education|school/i.test(text)) {
    return "Write exact education/school/degree/status from the dossier. Keep it factual.";
  }

  if (/(technical founder|writes code|technical work|tech stack)/i.test(text)) {
    return "For technical founder, answer yes/no in one sentence. Mention only 1-2 strongest technical proofs. Do not list every project.";
  }

  if (/(most impressive|built or achieved)/i.test(text)) {
    return "Pick one strongest non-current-startup achievement. Write 1-2 sentences. Do not list multiple unrelated achievements.";
  }

  if (/(things.*built|built before|include urls)/i.test(text)) {
    return "Choose exactly the best 2-4 projects. One short line each. Include name/URL, usage number, and technical depth when available. Do not paste raw notes, README fragments, source errors, or generic project lists.";
  }

  if (/(competitions|awards|papers|test scores|programs|clubs|hacker houses)/i.test(text)) {
    return "List only the items asked for. For awards: ranks/selections/publications. For test scores: only test scores/exam ranks. Do not include projects.";
  }

  if (/(company going to make|what.*make|product)/i.test(text)) {
    return "Describe the actual product, user, workflow, and what it will do. First sentence should be literal and impossible to misunderstand. Avoid market fluff.";
  }

  if (/(how far along|progress|users|revenue|waitlist)/i.test(text)) {
    return "Answer only from founder-provided or product context. If missing, mark needs_user or leave blank.";
  }

  if (/(competitors|different|understand.*business)/i.test(text)) {
    return "Think about direct and adjacent competitors. Use dossier/search snippets if present. Then state the non-obvious thing this founder believes.";
  }

  if (/(why.*pick|why this idea)/i.test(text)) {
    return "Connect founder fit, user pain, and the core non-obvious insight. Avoid generic market-size language.";
  }

  if (/(money|business model|how much could you make)/i.test(text)) {
    return "Give a plausible business model and rough scale math. It can be grand but must sound realistic and connected to the product.";
  }

  if (/(50 characters|one line|describe what)/i.test(text)) {
    return "Write a short literal product description under 50 characters. Not the company name unless the name itself describes the product.";
  }

  if (/(convinced).*apply|why.*y combinator|apply to y combinator/i.test(text)) {
    return "Write a specific, cheeky, founder-voiced answer about speed, pressure, users, and brutal feedback.";
  }

  return "Answer concisely from the dossier. Use judgment. Only mark needs_user for exact details that cannot be inferred.";
}
