import OpenAI from "openai";
import { z } from "zod";

export const DEFAULT_MODEL_EXTRACTOR = "gpt-4.1-mini";
export const DEFAULT_MODEL_WRITER = "gpt-4.1";
export const DEFAULT_MODEL_JUDGE = "gpt-4.1";

let cachedClient: OpenAI | null = null;

export function getModelNames() {
  return {
    extractor: process.env.OPENAI_MODEL_EXTRACTOR || DEFAULT_MODEL_EXTRACTOR,
    writer: process.env.OPENAI_MODEL_WRITER || DEFAULT_MODEL_WRITER,
    judge: process.env.OPENAI_MODEL_JUDGE || DEFAULT_MODEL_JUDGE
  };
}

export function hasOpenAIKey() {
  return Boolean(process.env.OPENAI_API_KEY);
}

function getClient() {
  if (!process.env.OPENAI_API_KEY) return null;
  cachedClient ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return cachedClient;
}

type MockValue<T> = T | (() => T | Promise<T>);

async function resolveMock<T>(mock: MockValue<T> | undefined): Promise<T> {
  if (typeof mock === "function") {
    return (mock as () => T | Promise<T>)();
  }
  if (mock !== undefined) return mock;
  throw new Error("OPENAI_API_KEY is missing and no mock output was provided.");
}

function extractJson(content: string) {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const objectStart = trimmed.indexOf("{");
    const objectEnd = trimmed.lastIndexOf("}");
    if (objectStart >= 0 && objectEnd > objectStart) {
      return JSON.parse(trimmed.slice(objectStart, objectEnd + 1));
    }

    const arrayStart = trimmed.indexOf("[");
    const arrayEnd = trimmed.lastIndexOf("]");
    if (arrayStart >= 0 && arrayEnd > arrayStart) {
      return JSON.parse(trimmed.slice(arrayStart, arrayEnd + 1));
    }
  }

  throw new Error("Model did not return parseable JSON.");
}

export async function generateText({
  model,
  system,
  user,
  mock,
  temperature = 0.2
}: {
  model?: string;
  system: string;
  user: string;
  mock?: MockValue<string>;
  temperature?: number;
}) {
  const client = getClient();
  if (!client) return resolveMock(mock);

  const response = await client.chat.completions.create({
    model: model || getModelNames().writer,
    temperature,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user }
    ]
  });

  return response.choices[0]?.message?.content ?? "";
}

export async function generateStructured<T>({
  model,
  system,
  user,
  schemaName,
  schema,
  mock,
  temperature = 0.2
}: {
  model?: string;
  system: string;
  user: string;
  schemaName: string;
  schema: z.ZodType<T>;
  mock?: MockValue<T>;
  temperature?: number;
}): Promise<T> {
  const client = getClient();
  if (!client) return resolveMock(mock);

  const response = await client.chat.completions.create({
    model: model || getModelNames().writer,
    temperature,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `${system}\n\nReturn only a valid JSON object for schema: ${schemaName}.`
      },
      { role: "user", content: user }
    ]
  });

  const content = response.choices[0]?.message?.content ?? "";

  try {
    return schema.parse(extractJson(content));
  } catch (firstError) {
    const repair = await client.chat.completions.create({
      model: model || getModelNames().writer,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You repair malformed JSON. Return only valid JSON matching schema ${schemaName}.`
        },
        {
          role: "user",
          content: `Validation or parsing failed:\n${String(firstError)}\n\nMalformed JSON/content:\n${content}`
        }
      ]
    });
    const repaired = repair.choices[0]?.message?.content ?? "";
    return schema.parse(extractJson(repaired));
  }
}
