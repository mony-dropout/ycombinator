# ycombinator.tech MVP

Barebones YC application engine and website.

Users paste founder links, founder context, startup idea, and extra idea context. The server fetches available sources, compiles a broad research dossier, generates YC-style application answers as if it were the founder, and scores the application with a strict judge.

## Run

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

For a production check:

```bash
npm run build
```

## Environment

Copy `.env.example` to `.env.local` and fill what you have:

```bash
OPENAI_API_KEY=
OPENAI_MODEL_EXTRACTOR=
OPENAI_MODEL_WRITER=
OPENAI_MODEL_JUDGE=
GITHUB_TOKEN=
```

Defaults:

- Extractor: `gpt-4.1-mini`
- Writer: `gpt-4.1`
- Judge: `gpt-4.1`

If `OPENAI_API_KEY` is missing, the app uses deterministic mock generation so the full UI still works locally.

`GITHUB_TOKEN` is optional and only used to raise GitHub API limits.

## YC Questions

Put `ycquestions.txt` in the project root. The loader reads this file server-side.

Supported formats:

- Section headings ending in `:`
- Bullet questions starting with `-` or `*`
- Numbered questions

If the file is missing or empty, the app falls back to a built-in set of common YC-style questions.

## Prompt Editing

Prompts live in:

- `lib/prompts/structureExtractor.ts`
- `lib/prompts/researchDossier.ts`
- `lib/prompts/applicationWriter.ts`
- `lib/prompts/judge.ts`
- `lib/prompts/questionGuidance.ts`

## Scoring

The judge scores seven components on a strict 0-100 scale:

- Founder: `founder_smartness`, `tech_ability`, `founder_pedigree`, `founder_exceptionalness`
- Business: `idea_good`, `founder_idea`, `traction`

Founder score is the weighted mean of founder components in a `1:1:1:2` ratio. Business score is the weighted mean of business components in a `2:1:2` ratio. If traction is genuinely missing/prelaunch, it is marked not applicable and the business weights rescale.

Final YC score is:

```text
ceil(((founderScoreRaw ^ 0.7) * (businessScoreRaw ^ 0.3)) * 100)
```

## Scraping Limits

- GitHub profiles and repos use the GitHub REST API.
- Generic websites are fetched with normal `fetch` and parsed with Cheerio.
- Website crawling is intentionally small: same-host links only, max depth 1, up to 12 internal links, and bounded content size.
- Bare domains like `monyatwu.com/coolshit` are normalized to `https://...`.
- The engine also attempts a small DuckDuckGo HTML search for competitor context. If search fails, it falls back to model/product judgment.
- LinkedIn is not aggressively scraped and bot protections are not bypassed. If public content is not accessible, the engine falls back to manual founder context.
- PDF/resume URLs are recorded, but PDF parsing is not enabled in this MVP. Paste resume text into founder context for best results.

## Current Limitations

- No auth, database, leaderboard, payments, or polished UI.
- Request/response only; long generations do not stream progress yet.
- AI output is validated with Zod, but malformed model output can still fail the request if repair does not work.
- Scores are for fun and product feedback, not an actual YC prediction.
