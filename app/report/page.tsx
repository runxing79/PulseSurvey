'use client';

import {
  ArrowLeft,
  BarChart3,
  Download,
  HeartPulse,
  LockKeyhole,
  MessageSquareText,
  RefreshCw,
  Scale,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  ReportCommentGroup,
  ReportDatum,
  ReportDistribution,
  ReportPayload,
  ReportReadyPayload,
} from '@/lib/report-data';
import { cn } from '@/lib/utils';

type ReportState =
  | { kind: 'loading' }
  | { kind: 'unauthorized' }
  | { kind: 'locked'; minimumResponses: number }
  | { kind: 'ready'; report: ReportReadyPayload }
  | { kind: 'error' };

const distributionColors: Record<string, Record<string, string>> = {
  workload: {
    'strongly-disagree': '#d94b3a',
    disagree: '#f08a51',
    neutral: '#aeb9c5',
    agree: '#3985b8',
    'strongly-agree': '#16a394',
    'prefer-not': '#68778a',
  },
  stress: {
    'very-low': '#16a394',
    low: '#61b9ae',
    moderate: '#f3b33e',
    high: '#f08a51',
    'very-high': '#d94b3a',
    'prefer-not': '#68778a',
  },
  capacity: {
    'much-less': '#d94b3a',
    'slightly-less': '#f08a51',
    'about-right': '#16a394',
    'slightly-more': '#3985b8',
    'much-more': '#21345b',
    'not-sure': '#68778a',
  },
};

async function requestReport(signal?: AbortSignal) {
  const response = await fetch('/api/report', {
    cache: 'no-store',
    signal,
  });

  if (response.status === 403) {
    return { kind: 'unauthorized' } as const;
  }

  if (!response.ok) {
    throw new Error('Report request failed.');
  }

  const payload = (await response.json()) as ReportPayload;
  if (payload.status === 'locked') {
    return {
      kind: 'locked',
      minimumResponses: payload.minimumResponses,
    } as const;
  }

  if (payload.status === 'ready') {
    return { kind: 'ready', report: payload } as const;
  }

  throw new Error('Unexpected report response.');
}

function ReportShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen px-3 py-3 sm:px-6 sm:py-6 lg:px-10 lg:py-8">
      <div className="mx-auto min-h-[calc(100vh-1.5rem)] max-w-[1440px] overflow-hidden rounded-[1.5rem] border border-white/70 bg-white shadow-[0_30px_90px_rgba(20,33,61,0.14)] sm:min-h-[calc(100vh-3rem)] sm:rounded-[2rem]">
        <header className="relative overflow-hidden bg-sidebar px-5 py-5 text-sidebar-foreground sm:px-8 lg:px-10">
          <div
            className="absolute -right-12 -top-20 size-56 rounded-full border-[34px] border-[#78d9cd]/10"
            aria-hidden="true"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-[#ff715b] font-mono text-sm font-bold text-white">
                TP
              </span>
              <div>
                <p className="text-lg font-semibold leading-none tracking-tight">
                  Team Pulse
                </p>
                <p className="mt-1 text-xs text-white/55">
                  Reporting workspace
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/7 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a6eee5]">
              <LockKeyhole className="size-3.5" aria-hidden="true" />
              Private report
            </span>
          </div>
        </header>
        {children}
      </div>
    </main>
  );
}

function LoadingState() {
  return (
    <ReportShell>
      <div className="px-5 py-9 sm:px-8 lg:px-10 lg:py-12">
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#2c7394]">
          Private report
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">
          Opening your team pulse…
        </h1>
        <output className="mt-3 block text-muted-foreground">
          Checking access and the anonymity threshold.
        </output>
        <div className="mt-9 grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="rounded-2xl border border-border p-5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-5 h-10 w-24" />
              <Skeleton className="mt-4 h-3 w-full" />
            </div>
          ))}
        </div>
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {[0, 1].map((item) => (
            <div key={item} className="rounded-2xl border border-border p-5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="mt-6 h-5 w-full" />
              <Skeleton className="mt-6 h-28 w-full" />
            </div>
          ))}
        </div>
      </div>
    </ReportShell>
  );
}

function PasscodeForm({ onUnlocked }: { onUnlocked: () => void }) {
  const [passcode, setPasscode] = useState('');
  const [status, setStatus] = useState<'idle' | 'checking'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === 'checking' || passcode.length === 0) return;

    setStatus('checking');
    setError(null);

    try {
      const response = await fetch('/api/report/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });

      if (response.ok) {
        setPasscode('');
        onUnlocked();
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      setError(payload?.message ?? 'That passcode is not correct.');
    } catch {
      setError('The passcode could not be checked. Try again.');
    } finally {
      setStatus('idle');
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto mt-8 flex w-full max-w-sm flex-col gap-3"
    >
      <label htmlFor="report-passcode" className="sr-only">
        Owner passcode
      </label>
      <Input
        id="report-passcode"
        type="password"
        autoComplete="current-password"
        placeholder="Owner passcode"
        value={passcode}
        onChange={(event) => setPasscode(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'report-passcode-error' : undefined}
        className="h-11 rounded-full px-5 text-center"
      />
      {error ? (
        <p
          id="report-passcode-error"
          role="alert"
          className="text-sm text-[#c84632]"
        >
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        size="lg"
        disabled={status === 'checking' || passcode.length === 0}
        className="h-11 rounded-full px-5"
      >
        {status === 'checking' ? (
          <RefreshCw data-icon="inline-start" className="animate-spin" />
        ) : (
          <LockKeyhole data-icon="inline-start" />
        )}
        {status === 'checking' ? 'Checking…' : 'Unlock report'}
      </Button>
    </form>
  );
}

function StateCard({
  kind,
  minimumResponses,
  onRetry,
}: {
  kind: 'unauthorized' | 'locked' | 'error';
  minimumResponses?: number;
  onRetry: () => void;
}) {
  const content = {
    unauthorized: {
      icon: LockKeyhole,
      eyebrow: 'Owner access only',
      title: 'This report is private',
      body: 'Enter the owner passcode to view aggregated results. Survey participants cannot open this reporting area.',
    },
    locked: {
      icon: ShieldCheck,
      eyebrow: 'Anonymity threshold',
      title: `Results unlock at ${minimumResponses ?? 5} submissions`,
      body: 'No totals, charts, or comments are revealed while the response pool is small. Refresh after more anonymous submissions arrive.',
    },
    error: {
      icon: TriangleAlert,
      eyebrow: 'Report unavailable',
      title: 'We couldn’t load the report',
      body: 'The survey data is unchanged. Try loading the private report again.',
    },
  }[kind];
  const Icon = content.icon;

  return (
    <ReportShell>
      <div className="grid min-h-[36rem] place-items-center px-5 py-12 sm:px-8">
        <section className="w-full max-w-2xl rounded-[1.75rem] border border-border bg-[#fbfdff] p-7 text-center shadow-[0_18px_50px_rgba(20,33,61,0.08)] sm:p-10">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#d8f6f1] text-[#14796f]">
            <Icon className="size-7" aria-hidden="true" />
          </span>
          <p className="mt-6 font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#2c7394]">
            {content.eyebrow}
          </p>
          <h1
            id={`report-${kind}-heading`}
            tabIndex={-1}
            className="mt-3 text-3xl font-semibold tracking-[-0.04em] outline-none sm:text-4xl"
          >
            {content.title}
          </h1>
          <p className="mx-auto mt-4 max-w-lg text-base leading-7 text-muted-foreground">
            {content.body}
          </p>
          {kind === 'unauthorized' ? (
            <PasscodeForm onUnlocked={onRetry} />
          ) : null}
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            {kind !== 'unauthorized' ? (
              <Button
                type="button"
                size="lg"
                onClick={onRetry}
                className="h-11 rounded-full px-5"
              >
                <RefreshCw data-icon="inline-start" />
                Try again
              </Button>
            ) : null}
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: 'outline', size: 'lg' }),
                'h-11 rounded-full px-5',
              )}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to survey
            </Link>
          </div>
        </section>
      </div>
    </ReportShell>
  );
}

function MetricCard({
  datum,
  responseCount,
  description,
  icon: Icon,
  tone,
}: {
  datum: ReportDatum;
  responseCount: number;
  description: string;
  icon: typeof HeartPulse;
  tone: 'mint' | 'coral' | 'blue';
}) {
  const styles = {
    mint: 'bg-[#e8faf7] text-[#14796f]',
    coral: 'bg-[#fff0ed] text-[#c84632]',
    blue: 'bg-[#eaf5fb] text-[#2c7394]',
  }[tone];

  return (
    <article className="rounded-2xl border border-border bg-white p-5 shadow-[0_10px_35px_rgba(20,33,61,0.05)] sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-muted-foreground">
            {datum.label}
          </p>
          <p className="mt-2 text-4xl font-semibold tracking-[-0.05em]">
            {datum.percentage}%
          </p>
        </div>
        <span
          className={cn('grid size-10 place-items-center rounded-xl', styles)}
        >
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">
        <span className="font-semibold text-foreground">
          {datum.count} of {responseCount}
        </span>{' '}
        submissions · {description}
      </p>
    </article>
  );
}

function DistributionFigure({
  distribution,
  responseCount,
}: {
  distribution: ReportDistribution;
  responseCount: number;
}) {
  const colors = distributionColors[distribution.key];

  return (
    <figure className="rounded-2xl border border-border bg-white p-5 sm:p-6">
      <figcaption>
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2c7394]">
          {distribution.title}
        </p>
        <h3 className="mt-2 text-lg font-semibold leading-7">
          {distribution.question}
        </h3>
      </figcaption>
      <div
        className="mt-6 flex h-4 w-full overflow-hidden rounded-full bg-muted"
        aria-hidden="true"
      >
        {distribution.values
          .filter((value) => value.count > 0)
          .map((value) => (
            <span
              key={value.value}
              style={{
                backgroundColor: colors[value.value] ?? '#68778a',
                flexBasis: 0,
                flexGrow: value.count,
              }}
            />
          ))}
      </div>
      <ul
        className="mt-6 space-y-3"
        aria-label={`${distribution.title} values`}
      >
        {distribution.values.map((value) => (
          <li
            key={value.value}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm"
          >
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: colors[value.value] ?? '#68778a' }}
              aria-hidden="true"
            />
            <span className="leading-5">{value.label}</span>
            <span className="font-mono text-xs font-semibold text-muted-foreground">
              {value.count} / {responseCount} · {value.percentage}%
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function BlockerChart({
  blockers,
  responseCount,
}: {
  blockers: ReportDatum[];
  responseCount: number;
}) {
  return (
    <section
      id="blockers"
      aria-labelledby="blockers-heading"
      className="rounded-2xl border border-border bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2c7394]">
            Delivery friction
          </p>
          <h2 id="blockers-heading" className="mt-2 text-2xl font-semibold">
            Blockers affecting delivery
          </h2>
        </div>
        <span className="rounded-full bg-[#edf3f8] px-3 py-1.5 text-xs font-semibold text-muted-foreground">
          Multiple selections allowed
        </span>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        Each bar shows the share of submissions selecting that blocker.
        Percentages may add to more than 100%.
      </p>
      <ul className="mt-7 space-y-5">
        {blockers.map((blocker) => (
          <li
            key={blocker.value}
            className={cn(
              blocker.value === 'none' &&
                'border-t border-dashed border-border pt-5',
            )}
          >
            <div className="flex items-end justify-between gap-4 text-sm">
              <span className="font-medium leading-5">{blocker.label}</span>
              <span className="shrink-0 font-mono text-xs font-semibold text-muted-foreground">
                {blocker.count} of {responseCount} · {blocker.percentage}%
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  'h-full rounded-full',
                  blocker.value === 'none' ? 'bg-[#16a394]' : 'bg-[#3985b8]',
                )}
                style={{
                  width: `${blocker.count > 0 ? Math.max(blocker.percentage, 2) : 0}%`,
                }}
                aria-hidden="true"
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CommentPanel({ group }: { group: ReportCommentGroup }) {
  const [expanded, setExpanded] = useState(false);
  const visibleComments = expanded
    ? group.comments
    : group.comments.slice(0, 3);
  const hasMore = group.comments.length > 3;

  return (
    <section className="rounded-2xl border border-border bg-[#fbfdff] p-5 sm:p-6">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2c7394]">
        {group.comments.length}{' '}
        {group.comments.length === 1 ? 'comment' : 'comments'}
      </p>
      <h3 className="mt-2 text-xl font-semibold">{group.title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {group.question}
      </p>

      {group.comments.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-border bg-white p-5 text-sm text-muted-foreground">
          No comments were submitted for this question.
        </p>
      ) : (
        <div className="mt-6 space-y-3">
          {visibleComments.map((comment, index) => (
            <blockquote
              key={`${group.key}-${index}`}
              className="whitespace-pre-wrap break-words rounded-xl border border-border bg-white p-4 text-sm leading-6 text-foreground shadow-[0_6px_18px_rgba(20,33,61,0.04)]"
            >
              {comment}
            </blockquote>
          ))}
        </div>
      )}

      {hasMore ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          className="mt-4 min-h-11 rounded-full px-4 text-[#2c7394]"
        >
          {expanded ? 'Show fewer' : `Show all (${group.comments.length})`}
        </Button>
      ) : null}
    </section>
  );
}

function ReadyReport({ report }: { report: ReportReadyPayload }) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshWarning, setRefreshWarning] = useState('');
  const [currentReport, setCurrentReport] = useState(report);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshWarning('');
    try {
      const next = await requestReport();
      if (next.kind === 'ready') {
        setCurrentReport(next.report);
      } else {
        setRefreshWarning(
          'The refreshed report is not available for this account.',
        );
      }
    } catch {
      setRefreshWarning('Couldn’t refresh; showing the previous results.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <ReportShell>
      <div className="bg-[#f8fbfd] px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#2c7394]">
              Aggregated anonymous responses
            </p>
            <h1
              id="report-ready-heading"
              tabIndex={-1}
              className="mt-3 text-4xl font-semibold tracking-[-0.05em] outline-none sm:text-5xl"
            >
              Team pulse report
            </h1>
            <p className="mt-3 text-base text-muted-foreground">
              {currentReport.responseCount} anonymous submissions included
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={refresh}
              disabled={refreshing}
              className="h-11 rounded-full bg-white px-4"
            >
              <RefreshCw
                data-icon="inline-start"
                className={cn(refreshing && 'animate-spin')}
              />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
            <a
              href="/api/report/export"
              download="team-pulse-report.csv"
              className={cn(
                buttonVariants({ size: 'lg' }),
                'h-11 rounded-full px-4',
              )}
            >
              <Download className="size-4" aria-hidden="true" />
              Export CSV
            </a>
          </div>
        </div>

        {refreshWarning ? (
          <Alert className="mt-6 border-[#f3cf84] bg-[#fff9e9]">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>Refresh incomplete</AlertTitle>
            <AlertDescription>{refreshWarning}</AlertDescription>
          </Alert>
        ) : null}

        <Alert className="mt-7 border-[#b9dce4] bg-[#f3fbfc] text-[#164763]">
          <ShieldCheck aria-hidden="true" />
          <AlertTitle>Private, threshold-protected view</AlertTitle>
          <AlertDescription className="leading-6 text-[#31596b]">
            Only the Site owner can open this report. Answers are aggregated,
            and comments are shuffled within each question so responses are
            never linked across questions. Five submissions protect small
            groups, but free text may still contain identifying details.
          </AlertDescription>
        </Alert>

        <nav aria-label="Report sections" className="mt-7 flex flex-wrap gap-2">
          {[
            ['#overview', 'Overview'],
            ['#distributions', 'Distributions'],
            ['#blockers', 'Blockers'],
            ['#comments', 'Comments'],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-full border border-border bg-white px-3.5 py-2 text-sm font-medium text-muted-foreground transition hover:border-[#78b8c8] hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {label}
            </a>
          ))}
        </nav>

        <section
          id="overview"
          aria-labelledby="overview-heading"
          className="mt-10"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-[#eaf5fb] text-[#2c7394]">
              <BarChart3 className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2c7394]">
                At a glance
              </p>
              <h2 id="overview-heading" className="text-2xl font-semibold">
                Current signals
              </h2>
            </div>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <MetricCard
              datum={currentReport.summary.manageableWorkload}
              responseCount={currentReport.responseCount}
              description="agree or strongly agree"
              icon={Scale}
              tone="mint"
            />
            <MetricCard
              datum={currentReport.summary.highStress}
              responseCount={currentReport.responseCount}
              description="report high or very high stress"
              icon={HeartPulse}
              tone="coral"
            />
            <MetricCard
              datum={currentReport.summary.capacityShortfall}
              responseCount={currentReport.responseCount}
              description="report less capacity than needed"
              icon={BarChart3}
              tone="blue"
            />
          </div>
        </section>

        <section
          id="distributions"
          aria-labelledby="distributions-heading"
          className="mt-12"
        >
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2c7394]">
            Full picture
          </p>
          <h2
            id="distributions-heading"
            className="mt-2 text-2xl font-semibold"
          >
            Response distributions
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Counts use all {currentReport.responseCount} submissions as the
            denominator. Percentages are rounded to whole numbers.
          </p>
          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            {currentReport.distributions.map((distribution) => (
              <DistributionFigure
                key={distribution.key}
                distribution={distribution}
                responseCount={currentReport.responseCount}
              />
            ))}
          </div>
        </section>

        <div className="mt-5">
          <BlockerChart
            blockers={currentReport.blockers}
            responseCount={currentReport.responseCount}
          />
        </div>

        <section
          id="comments"
          aria-labelledby="comments-heading"
          className="mt-12"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-[#e8faf7] text-[#14796f]">
              <MessageSquareText className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2c7394]">
                In their words
              </p>
              <h2 id="comments-heading" className="text-2xl font-semibold">
                Anonymous comments
              </h2>
            </div>
          </div>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">
            Comments are shown verbatim and grouped only by question. Anonymous
            does not guarantee unidentifiable—handle details thoughtfully.
          </p>
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
            {currentReport.commentGroups.map((group) => (
              <CommentPanel key={group.key} group={group} />
            ))}
          </div>
        </section>

        <footer className="mt-12 flex flex-col justify-between gap-4 border-t border-border pt-7 text-sm text-muted-foreground sm:flex-row sm:items-center">
          <p>Keep this report within the designated feedback review group.</p>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-[#2c7394] hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Return to survey
          </Link>
        </footer>
      </div>
    </ReportShell>
  );
}

export default function ReportPage() {
  const [state, setState] = useState<ReportState>({ kind: 'loading' });

  const load = async () => {
    setState({ kind: 'loading' });
    try {
      setState(await requestReport());
    } catch {
      setState({ kind: 'error' });
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void requestReport(controller.signal)
      .then(setState)
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          setState({ kind: 'error' });
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (state.kind === 'loading' || state.kind === 'ready') return;
    document.getElementById(`report-${state.kind}-heading`)?.focus();
  }, [state.kind]);

  if (state.kind === 'loading') return <LoadingState />;
  if (state.kind === 'ready') return <ReadyReport report={state.report} />;

  return (
    <StateCard
      kind={state.kind}
      minimumResponses={
        state.kind === 'locked' ? state.minimumResponses : undefined
      }
      onRetry={() => void load()}
    />
  );
}
