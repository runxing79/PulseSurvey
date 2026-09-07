import { sql } from 'drizzle-orm';

import { getDb } from '@/db';
import { surveyResponses } from '@/db/schema';
import {
  buildReport,
  MINIMUM_REPORT_RESPONSES,
  type ReportPayload,
  type SurveyResponseRow,
} from '@/lib/report-data';

export async function loadPrivateReport(): Promise<ReportPayload> {
  const db = getDb();

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(surveyResponses);
  const responseCount = Number(countRow?.total ?? 0);

  if (responseCount < MINIMUM_REPORT_RESPONSES) {
    return {
      status: 'locked',
      minimumResponses: MINIMUM_REPORT_RESPONSES,
    };
  }

  const records = await db
    .select({
      workload: surveyResponses.workload,
      stress: surveyResponses.stress,
      capacity: surveyResponses.capacity,
      working_well: surveyResponses.workingWell,
      process_change: surveyResponses.processChange,
      delivery_blockers: surveyResponses.deliveryBlockers,
      other_blocker: surveyResponses.otherBlocker,
      improvement: surveyResponses.improvement,
    })
    .from(surveyResponses);

  const rows: SurveyResponseRow[] = records;

  if (rows.length < MINIMUM_REPORT_RESPONSES) {
    return {
      status: 'locked',
      minimumResponses: MINIMUM_REPORT_RESPONSES,
    };
  }

  return buildReport(rows);
}
