import { pgTable, text } from 'drizzle-orm/pg-core';

export const surveyResponses = pgTable('survey_responses', {
  id: text('id').primaryKey(),
  workload: text('workload').notNull(),
  stress: text('stress').notNull(),
  capacity: text('capacity').notNull(),
  workingWell: text('working_well'),
  processChange: text('process_change'),
  deliveryBlockers: text('delivery_blockers').notNull(),
  otherBlocker: text('other_blocker'),
  improvement: text('improvement'),
});
