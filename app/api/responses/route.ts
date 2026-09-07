import { NextResponse } from 'next/server';

import { getDb } from '@/db';
import { surveyResponses } from '@/db/schema';

const workloadValues = new Set([
  'strongly-disagree',
  'disagree',
  'neutral',
  'agree',
  'strongly-agree',
  'prefer-not',
]);

const stressValues = new Set([
  'very-low',
  'low',
  'moderate',
  'high',
  'very-high',
  'prefer-not',
]);

const capacityValues = new Set([
  'much-less',
  'slightly-less',
  'about-right',
  'slightly-more',
  'much-more',
  'not-sure',
]);

const blockerValues = new Set([
  'competing-priorities',
  'unclear-priorities',
  'cross-team-dependencies',
  'insufficient-capacity',
  'tool-limitations',
  'communication-gaps',
  'rework',
  'none',
  'other',
]);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type JsonRecord = Record<string, unknown>;

class InvalidPayloadError extends Error {}

function requiredChoice(
  payload: JsonRecord,
  key: string,
  allowed: Set<string>,
) {
  const value = payload[key];
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new InvalidPayloadError(`Invalid ${key}`);
  }
  return value;
}

function optionalText(payload: JsonRecord, key: string, maxLength: number) {
  const value = payload[key];
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new InvalidPayloadError(`Invalid ${key}`);
  }
  return value.trim() || null;
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > 12_000) {
    return NextResponse.json(
      { ok: false, error: 'The response is too large.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let payload: JsonRecord;
  try {
    payload = (await request.json()) as JsonRecord;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid submission.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const submissionId = payload.submissionId;

    if (
      typeof submissionId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        submissionId,
      )
    ) {
      return NextResponse.json(
        { ok: false, error: 'Invalid submission.' },
        { status: 400 },
      );
    }

    const workload = requiredChoice(payload, 'workload', workloadValues);
    const stress = requiredChoice(payload, 'stress', stressValues);
    const capacity = requiredChoice(payload, 'capacity', capacityValues);
    const workingWell = optionalText(payload, 'workingWell', 500);
    const processChange = optionalText(payload, 'processChange', 500);
    const otherBlocker = optionalText(payload, 'otherBlocker', 180);
    const improvement = optionalText(payload, 'improvement', 500);

    if (!Array.isArray(payload.blockers)) {
      throw new InvalidPayloadError('Invalid blockers');
    }

    const blockers = Array.from(new Set(payload.blockers));
    if (
      blockers.length > blockerValues.size ||
      blockers.some(
        (value) => typeof value !== 'string' || !blockerValues.has(value),
      ) ||
      (blockers.includes('none') && blockers.length > 1) ||
      (otherBlocker && !blockers.includes('other'))
    ) {
      throw new InvalidPayloadError('Invalid blockers');
    }

    const db = getDb();
    await db
      .insert(surveyResponses)
      .values({
        id: submissionId,
        workload,
        stress,
        capacity,
        workingWell,
        processChange,
        deliveryBlockers: JSON.stringify(blockers),
        otherBlocker,
        improvement,
      })
      .onConflictDoNothing({ target: surveyResponses.id });

    return NextResponse.json(
      { ok: true, recorded: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const invalidPayload = error instanceof InvalidPayloadError;
    return NextResponse.json(
      { ok: false, error: 'The response could not be recorded.' },
      {
        status: invalidPayload ? 400 : 500,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }
}
