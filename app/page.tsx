"use client";

import { useMemo, useState } from "react";
import type { EngineResult } from "../lib/schemas";

type ApiResponse =
  | {
      ok: true;
      data: EngineResult;
    }
  | {
      ok: false;
      error: string;
      debug?: unknown;
    };

const phases = ["fetching links", "structuring context", "writing application", "judging score"];

const initialForm = {
  founderLinks: "",
  founderContext: "",
  idea: "",
  ideaContext: "",
  companyName: "",
  companyUrl: "",
  preferredBatch: "",
  location: "",
  cofounderContext: ""
};

export default function HomePage() {
  const [form, setForm] = useState(initialForm);
  const [result, setResult] = useState<EngineResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [phaseIndex, setPhaseIndex] = useState(0);
  const rawJson = useMemo(() => (result ? JSON.stringify(result, null, 2) : ""), [result]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    setPhaseIndex(0);

    const timer = window.setInterval(() => {
      setPhaseIndex((current) => Math.min(current + 1, phases.length - 1));
    }, 3500);

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });
      const payload = (await response.json()) as ApiResponse;

      if (!payload.ok) {
        throw new Error(payload.error);
      }

      setResult(payload.data);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Something failed.");
    } finally {
      window.clearInterval(timer);
      setLoading(false);
    }
  }

  function updateField(name: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  return (
    <main className="page-shell">
      <section className="intro">
        <div>
          <p className="eyebrow">ycombinator.tech</p>
          <h1>YC application engine</h1>
          <p>
            Paste founder links, founder proof, and startup context. The engine fetches what it can,
            writes YC-style answers, and scores the application with a strict judge.
          </p>
        </div>
      </section>

      <form className="form-grid" onSubmit={submit}>
        <TextArea
          label="Founder links"
          value={form.founderLinks}
          onChange={(value) => updateField("founderLinks", value)}
          placeholder={"GitHub\nLinkedIn\nPersonal website\nResume PDF"}
          helper="Add one or more links. GitHub is fetched through the API; LinkedIn is only fetched if public."
        />

        <TextArea
          label="Founder extra context"
          value={form.founderContext}
          onChange={(value) => updateField("founderContext", value)}
          placeholder={[
            "What is the hardest thing you've built?",
            "What are your strongest achievements?",
            "Awards, Olympiads, exams, hackathons, papers?",
            "Any weird high-agency story?",
            "What should YC definitely know about you?"
          ].join("\n")}
        />

        <TextArea
          label="Idea"
          value={form.idea}
          onChange={(value) => updateField("idea", value)}
          placeholder={[
            "What are you building?",
            "Who is it for?",
            "What painful problem does it solve?",
            "What exists already?",
            "What is your core non-obvious insight?"
          ].join("\n")}
        />

        <TextArea
          label="Idea extra context"
          value={form.ideaContext}
          onChange={(value) => updateField("ideaContext", value)}
          placeholder={[
            "How far along are you?",
            "Any users/revenue/waitlist?",
            "Why now?",
            "Why you?",
            "What is your distribution wedge?",
            "Who are competitors and why are you different?"
          ].join("\n")}
        />

        <div className="field-row">
          <Input label="Company name" value={form.companyName} onChange={(value) => updateField("companyName", value)} />
          <Input
            label="Company/product URL"
            value={form.companyUrl}
            onChange={(value) => updateField("companyUrl", value)}
          />
        </div>

        <div className="field-row">
          <Input
            label="Preferred batch"
            value={form.preferredBatch}
            onChange={(value) => updateField("preferredBatch", value)}
          />
          <Input label="City/location" value={form.location} onChange={(value) => updateField("location", value)} />
        </div>

        <TextArea
          label="Cofounder names/details"
          value={form.cofounderContext}
          onChange={(value) => updateField("cofounderContext", value)}
          placeholder="Names, roles, founder split, who writes code, how you know each other."
          compact
        />

        <div className="actions">
          <button className="primary-button" type="submit" disabled={loading}>
            {loading ? `Generating: ${phases[phaseIndex]}` : "Generate YC App"}
          </button>
          {loading ? <span className="phase-note">This can take a minute when fetching websites.</span> : null}
        </div>
      </form>

      {error ? <div className="error-box">{error}</div> : null}
      {result ? <ResultView result={result} rawJson={rawJson} /> : null}
    </main>
  );
}

function Input({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  placeholder,
  helper,
  compact
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  helper?: string;
  compact?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {helper ? <small>{helper}</small> : null}
      <textarea
        className={compact ? "compact-textarea" : undefined}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function ResultView({ result, rawJson }: { result: EngineResult; rawJson: string }) {
  const answersBySection = result.application.answers.reduce<Record<string, typeof result.application.answers>>(
    (groups, answer) => {
      groups[answer.section] ??= [];
      groups[answer.section].push(answer);
      return groups;
    },
    {}
  );

  async function copyJson() {
    await navigator.clipboard.writeText(rawJson);
  }

  return (
    <section className="results">
      <div className="score-panel">
        <div>
          <p className="eyebrow">YC score</p>
          <div className="score-number">{result.scorecard.finalScore}</div>
          <div className="score-breakdown">
            <span>Founder {result.scorecard.founderScore}</span>
            <span>Business {result.scorecard.businessScore}</span>
          </div>
          <h2>{result.scorecard.verdictLabel}</h2>
          <p>{result.scorecard.summary}</p>
        </div>
        {result.scorecard.memeRoast ? <p className="roast">{result.scorecard.memeRoast}</p> : null}
      </div>

      <div className="columns">
        <ListBlock title="Strengths" items={result.scorecard.strongestSignals} />
        <ListBlock title="Weaknesses" items={result.scorecard.biggestWeaknesses} />
        <ListBlock title="Ways to improve" items={result.scorecard.waysToImprove} />
      </div>

      <section className="section-block">
        <h2>Research Dossier</h2>
        <div className="dossier-grid">
          <DossierBlock title="Founder" items={[
            result.researchDossier.founder.name && `Name: ${result.researchDossier.founder.name}`,
            result.researchDossier.founder.education && `Education: ${result.researchDossier.founder.education}`,
            result.researchDossier.founder.technicalProfile && `Technical: ${result.researchDossier.founder.technicalProfile}`
          ].filter((item): item is string => Boolean(item))} />
          <DossierBlock title="Projects" items={result.researchDossier.founder.projectsBuilt} />
          <DossierBlock title="Awards / Exams" items={result.researchDossier.founder.awardsExamsCompetitions} />
          <DossierBlock title="Company" items={[
            result.researchDossier.company.name && `Name: ${result.researchDossier.company.name}`,
            result.researchDossier.company.product && `Product: ${result.researchDossier.company.product}`,
            result.researchDossier.company.coreInsight && `Insight: ${result.researchDossier.company.coreInsight}`,
            result.researchDossier.company.businessModel && `Business model: ${result.researchDossier.company.businessModel}`
          ].filter((item): item is string => Boolean(item))} />
        </div>
      </section>

      <section className="section-block">
        <h2>Component Scores</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Component</th>
                <th>Score</th>
                <th>Group weight</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {result.scorecard.components.map((component) => (
                <tr key={component.name}>
                  <td>{component.name}</td>
                  <td>{component.score}</td>
                  <td>{Math.round(component.weight * 100)}%</td>
                  <td>{component.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section-block">
        <h2>Generated YC Application</h2>
        {Object.entries(answersBySection).map(([section, answers]) => (
          <div className="answer-section" key={section}>
            <h3>{section}</h3>
            {answers.map((answer) => (
              <article className="answer-card" key={answer.questionId}>
                <div className="answer-head">
                  <h4>{answer.question}</h4>
                  <span className={`pill ${answer.status}`}>{answer.status}</span>
                  <span className="pill">{answer.confidence}</span>
                </div>
                {answer.answer ? <p className="answer-text">{answer.answer}</p> : null}
                {answer.notes ? <p className="notes">{answer.notes}</p> : null}
                {answer.evidenceUsed.length ? (
                  <details>
                    <summary>Evidence used</summary>
                    <ul>
                      {answer.evidenceUsed.map((evidence, index) => (
                        <li key={`${answer.questionId}-${index}`}>{evidence}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </article>
            ))}
          </div>
        ))}
      </section>

      <section className="section-block">
        <h2>Needs Human Input</h2>
        <ul>
          {result.application.missingInfoQuestions.length ? (
            result.application.missingInfoQuestions.map((question, index) => <li key={index}>{question}</li>)
          ) : (
            <li>No obvious missing questions.</li>
          )}
        </ul>
      </section>

      <section className="section-block">
        <h2>Evidence / Sources Used</h2>
        <div className="source-list">
          {result.researchDossier.sources.map((source) => (
            <article className="source-card" key={source.id}>
              <strong>{source.title || source.sourceType}</strong>
              <span>{source.sourceType}</span>
              {source.url ? <a href={source.url}>{source.url}</a> : null}
              <SourceCrawlInfo metadata={source.metadata} />
              {source.errors?.length ? <p className="notes">Errors: {source.errors.join("; ")}</p> : null}
              <details>
                <summary>Scraped text preview</summary>
                <p className="source-preview">{source.rawText.slice(0, 1800)}</p>
              </details>
            </article>
          ))}
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading-row">
          <h2>Raw JSON</h2>
          <button className="secondary-button" type="button" onClick={copyJson}>
            Copy JSON
          </button>
        </div>
        <textarea className="json-output" readOnly value={rawJson} />
      </section>
    </section>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="mini-panel">
      <h2>{title}</h2>
      <ul>
        {items.length ? items.map((item, index) => <li key={index}>{item}</li>) : <li>Nothing yet.</li>}
      </ul>
    </section>
  );
}

function DossierBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <article className="dossier-block">
      <h3>{title}</h3>
      <ul>
        {items.length ? items.slice(0, 8).map((item, index) => <li key={index}>{item}</li>) : <li>Nothing extracted.</li>}
      </ul>
    </article>
  );
}

function SourceCrawlInfo({ metadata }: { metadata?: Record<string, unknown> }) {
  const crawledUrls = metadata?.crawledUrls;
  if (!Array.isArray(crawledUrls) || !crawledUrls.length) return null;

  return (
    <details>
      <summary>Crawled URLs</summary>
      <ul>
        {crawledUrls.map((url, index) => (
          <li key={index}>{String(url)}</li>
        ))}
      </ul>
    </details>
  );
}
