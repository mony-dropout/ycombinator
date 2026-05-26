import { NextResponse } from "next/server";
import { z } from "zod";
import { runApplicationEngine } from "../../../lib/engine/runEngine";
import { EngineInputSchema } from "../../../lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const noStoreHeaders = {
  "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0"
};

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const input = EngineInputSchema.parse(body);
    const data = await runApplicationEngine(input);

    return NextResponse.json(
      {
        ok: true,
        data
      },
      { headers: noStoreHeaders }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    const debug = error instanceof z.ZodError ? error.flatten() : undefined;

    return NextResponse.json(
      {
        ok: false,
        error: message,
        debug
      },
      { status: 400, headers: noStoreHeaders }
    );
  }
}
