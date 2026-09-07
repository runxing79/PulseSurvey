import { NextResponse } from 'next/server';

import {
  canViewPrivateReport,
  PRIVATE_REPORT_HEADERS,
} from '@/lib/report-auth';
import { loadPrivateReport } from '@/lib/report-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CSV_HEADERS = {
  ...PRIVATE_REPORT_HEADERS,
  'Content-Type': 'text/csv; charset=utf-8',
  'Content-Disposition': 'attachment; filename="team-pulse-report.csv"',
  'X-Content-Type-Options': 'nosniff',
} as const;

function startsWithSpreadsheetFormula(value: string) {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 32 || codePoint === 127) continue;
    return '=+-@'.includes(character);
  }
  return false;
}

function csvCell(value: string | number) {
  const withoutNulls = String(value).replaceAll('\u0000', '');
  const spreadsheetSafe = startsWithSpreadsheetFormula(withoutNulls)
    ? `'${withoutNulls}`
    : withoutNulls;
  return `"${spreadsheetSafe.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  if (!canViewPrivateReport(request)) {
    return NextResponse.json(
      { status: 'unauthorized' },
      { status: 403, headers: PRIVATE_REPORT_HEADERS },
    );
  }

  try {
    const report = await loadPrivateReport();
    if (report.status === 'locked') {
      return NextResponse.json(
        { status: 'locked', minimumResponses: report.minimumResponses },
        { status: 409, headers: PRIVATE_REPORT_HEADERS },
      );
    }

    const rows: Array<Array<string | number>> = [
      ['Section', 'Measure', 'Count', 'Percent', 'Comment'],
      [
        'Overview',
        'Anonymous submissions included',
        report.responseCount,
        '',
        '',
      ],
      [
        'Overview',
        report.summary.manageableWorkload.label,
        report.summary.manageableWorkload.count,
        `${report.summary.manageableWorkload.percentage}%`,
        '',
      ],
      [
        'Overview',
        report.summary.highStress.label,
        report.summary.highStress.count,
        `${report.summary.highStress.percentage}%`,
        '',
      ],
      [
        'Overview',
        report.summary.capacityShortfall.label,
        report.summary.capacityShortfall.count,
        `${report.summary.capacityShortfall.percentage}%`,
        '',
      ],
    ];

    for (const distribution of report.distributions) {
      for (const value of distribution.values) {
        rows.push([
          distribution.title,
          value.label,
          value.count,
          `${value.percentage}%`,
          '',
        ]);
      }
    }

    for (const blocker of report.blockers) {
      rows.push([
        'Delivery blockers',
        blocker.label,
        blocker.count,
        `${blocker.percentage}%`,
        '',
      ]);
    }

    for (const group of report.commentGroups) {
      for (const comment of group.comments) {
        rows.push([
          'Comments — ' + group.title,
          group.question,
          '',
          '',
          comment,
        ]);
      }
    }

    const csv =
      '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    return new Response(csv, { status: 200, headers: CSV_HEADERS });
  } catch {
    return NextResponse.json(
      { status: 'error', message: 'The private report could not be exported.' },
      { status: 500, headers: PRIVATE_REPORT_HEADERS },
    );
  }
}
