export const MINIMUM_REPORT_RESPONSES = 5;

type Choice = {
  value: string;
  label: string;
};

export type SurveyResponseRow = {
  workload: string;
  stress: string;
  capacity: string;
  working_well: string | null;
  process_change: string | null;
  delivery_blockers: string;
  other_blocker: string | null;
  improvement: string | null;
};

export type ReportDatum = Choice & {
  count: number;
  percentage: number;
};

export type ReportDistribution = {
  key: 'workload' | 'stress' | 'capacity';
  title: string;
  question: string;
  values: ReportDatum[];
};

export type ReportCommentGroup = {
  key: 'working-well' | 'process-change' | 'improvement' | 'other-blocker';
  title: string;
  question: string;
  comments: string[];
};

export type ReportReadyPayload = {
  status: 'ready';
  responseCount: number;
  minimumResponses: number;
  summary: {
    manageableWorkload: ReportDatum;
    highStress: ReportDatum;
    capacityShortfall: ReportDatum;
  };
  distributions: ReportDistribution[];
  blockers: ReportDatum[];
  commentGroups: ReportCommentGroup[];
};

export type ReportLockedPayload = {
  status: 'locked';
  minimumResponses: number;
};

export type ReportPayload = ReportReadyPayload | ReportLockedPayload;

const workloadOptions: Choice[] = [
  { value: 'strongly-disagree', label: 'Strongly disagree' },
  { value: 'disagree', label: 'Disagree' },
  { value: 'neutral', label: 'Neither agree nor disagree' },
  { value: 'agree', label: 'Agree' },
  { value: 'strongly-agree', label: 'Strongly agree' },
  { value: 'prefer-not', label: 'Prefer not to answer' },
];

const stressOptions: Choice[] = [
  { value: 'very-low', label: 'Very low' },
  { value: 'low', label: 'Low' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'high', label: 'High' },
  { value: 'very-high', label: 'Very high' },
  { value: 'prefer-not', label: 'Prefer not to answer' },
];

const capacityOptions: Choice[] = [
  { value: 'much-less', label: 'Much less capacity than needed' },
  { value: 'slightly-less', label: 'Slightly less capacity than needed' },
  { value: 'about-right', label: 'About right' },
  { value: 'slightly-more', label: 'Slightly more capacity than needed' },
  { value: 'much-more', label: 'Much more capacity than needed' },
  { value: 'not-sure', label: 'Not sure' },
];

const blockerOptions: Choice[] = [
  { value: 'competing-priorities', label: 'Competing priorities' },
  { value: 'unclear-priorities', label: 'Unclear priorities or decisions' },
  { value: 'cross-team-dependencies', label: 'Dependencies on other teams' },
  { value: 'insufficient-capacity', label: 'Insufficient time or capacity' },
  { value: 'tool-limitations', label: 'Tools or system limitations' },
  {
    value: 'communication-gaps',
    label: 'Gaps in information or communication',
  },
  { value: 'rework', label: 'Rework or changing requirements' },
  { value: 'other', label: 'Something else' },
  { value: 'none', label: 'None at present' },
];

function percentage(count: number, total: number) {
  return total === 0 ? 0 : Math.round((count / total) * 100);
}

function distribution(
  rows: SurveyResponseRow[],
  key: 'workload' | 'stress' | 'capacity',
  options: Choice[],
  title: string,
  question: string,
): ReportDistribution {
  const counts = new Map(options.map((option) => [option.value, 0]));

  for (const row of rows) {
    if (counts.has(row[key])) {
      counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
    }
  }

  return {
    key,
    title,
    question,
    values: options.map((option) => {
      const count = counts.get(option.value) ?? 0;
      return { ...option, count, percentage: percentage(count, rows.length) };
    }),
  };
}

function parseBlockers(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter((item): item is string => typeof item === 'string'),
      ),
    );
  } catch {
    return [];
  }
}

function cleanComments(values: Array<string | null>) {
  return values
    .map((value) => value?.trim() ?? '')
    .filter((value) => value.length > 0);
}

function shuffled(values: string[]) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const random = new Uint32Array(1);
    globalThis.crypto.getRandomValues(random);
    const target = random[0] % (index + 1);
    [copy[index], copy[target]] = [copy[target], copy[index]];
  }
  return copy;
}

function combinedDatum(
  label: string,
  values: string[],
  accepted: Set<string>,
): ReportDatum {
  const count = values.filter((value) => accepted.has(value)).length;
  return {
    value: label.toLowerCase().replaceAll(' ', '-'),
    label,
    count,
    percentage: percentage(count, values.length),
  };
}

export function buildReport(rows: SurveyResponseRow[]): ReportReadyPayload {
  const responseCount = rows.length;
  const blockerCounts = new Map(
    blockerOptions.map((option) => [option.value, 0]),
  );

  for (const row of rows) {
    for (const blocker of parseBlockers(row.delivery_blockers)) {
      if (blockerCounts.has(blocker)) {
        blockerCounts.set(blocker, (blockerCounts.get(blocker) ?? 0) + 1);
      }
    }
  }

  const blockers = blockerOptions
    .map((option) => {
      const count = blockerCounts.get(option.value) ?? 0;
      return {
        ...option,
        count,
        percentage: percentage(count, responseCount),
      };
    })
    .sort((left, right) => {
      if (left.value === 'none') return 1;
      if (right.value === 'none') return -1;
      return right.count - left.count;
    });

  return {
    status: 'ready',
    responseCount,
    minimumResponses: MINIMUM_REPORT_RESPONSES,
    summary: {
      manageableWorkload: combinedDatum(
        'Manageable workload',
        rows.map((row) => row.workload),
        new Set(['agree', 'strongly-agree']),
      ),
      highStress: combinedDatum(
        'High stress',
        rows.map((row) => row.stress),
        new Set(['high', 'very-high']),
      ),
      capacityShortfall: combinedDatum(
        'Capacity shortfall',
        rows.map((row) => row.capacity),
        new Set(['much-less', 'slightly-less']),
      ),
    },
    distributions: [
      distribution(
        rows,
        'workload',
        workloadOptions,
        'Workload manageability',
        'Over the past two weeks, my workload has felt manageable.',
      ),
      distribution(
        rows,
        'stress',
        stressOptions,
        'Work-related stress',
        'How would you describe your current work-related stress?',
      ),
      distribution(
        rows,
        'capacity',
        capacityOptions,
        'Near-term capacity',
        'How does available capacity compare with the work expected?',
      ),
    ],
    blockers,
    commentGroups: [
      {
        key: 'working-well',
        title: 'What’s working well',
        question:
          'What is working well in the way the team plans, communicates, or delivers work?',
        comments: shuffled(cleanComments(rows.map((row) => row.working_well))),
      },
      {
        key: 'process-change',
        title: 'What should change',
        question:
          'What team process or way of working would be most helpful to change?',
        comments: shuffled(
          cleanComments(rows.map((row) => row.process_change)),
        ),
      },
      {
        key: 'improvement',
        title: 'Practical improvements',
        question:
          'What practical improvement would make the biggest positive difference?',
        comments: shuffled(cleanComments(rows.map((row) => row.improvement))),
      },
      {
        key: 'other-blocker',
        title: 'Other blockers',
        question: 'What other delivery blocker was described?',
        comments: shuffled(cleanComments(rows.map((row) => row.other_blocker))),
      },
    ],
  };
}
