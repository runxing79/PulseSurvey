import { NextResponse } from 'next/server';

import {
  createSessionToken,
  isReportAccessConfigured,
  PRIVATE_REPORT_HEADERS,
  REPORT_SESSION_COOKIE,
  sessionMaxAge,
  verifyPasscode,
} from '@/lib/report-auth';

export const dynamic = 'force-dynamic';

function cookieOptions(maxAge: number) {
  return {
    name: REPORT_SESSION_COOKIE,
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

export async function POST(request: Request) {
  if (!isReportAccessConfigured()) {
    return NextResponse.json(
      {
        status: 'unconfigured',
        message:
          'Report access is not configured. Set REPORT_ACCESS_PASSCODE on the service.',
      },
      { status: 503, headers: PRIVATE_REPORT_HEADERS },
    );
  }

  let passcode: unknown;
  try {
    const payload = (await request.json()) as Record<string, unknown>;
    passcode = payload.passcode;
  } catch {
    passcode = undefined;
  }

  if (!verifyPasscode(passcode)) {
    return NextResponse.json(
      { status: 'unauthorized', message: 'That passcode is not correct.' },
      { status: 401, headers: PRIVATE_REPORT_HEADERS },
    );
  }

  const response = NextResponse.json(
    { status: 'ok' },
    { headers: PRIVATE_REPORT_HEADERS },
  );
  response.cookies.set({
    ...cookieOptions(sessionMaxAge()),
    value: createSessionToken(),
  });

  return response;
}

export async function DELETE() {
  const response = NextResponse.json(
    { status: 'ok' },
    { headers: PRIVATE_REPORT_HEADERS },
  );
  response.cookies.set({ ...cookieOptions(0), value: '' });

  return response;
}
