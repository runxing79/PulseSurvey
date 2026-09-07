import { NextResponse } from 'next/server';

import {
  canViewPrivateReport,
  PRIVATE_REPORT_HEADERS,
} from '@/lib/report-auth';
import { loadPrivateReport } from '@/lib/report-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!canViewPrivateReport(request)) {
    return NextResponse.json(
      { status: 'unauthorized' },
      { status: 403, headers: PRIVATE_REPORT_HEADERS },
    );
  }

  try {
    const report = await loadPrivateReport();
    return NextResponse.json(report, { headers: PRIVATE_REPORT_HEADERS });
  } catch {
    return NextResponse.json(
      { status: 'error', message: 'The private report could not be loaded.' },
      { status: 500, headers: PRIVATE_REPORT_HEADERS },
    );
  }
}
