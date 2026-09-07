'use client';

import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock3,
  EyeOff,
  Lightbulb,
  Loader2,
  LockKeyhole,
  Pencil,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';

type Choice = {
  value: string;
  label: string;
};

type SurveyAnswers = {
  workload: string;
  stress: string;
  capacity: string;
  workingWell: string;
  processChange: string;
  blockers: string[];
  otherBlocker: string;
  improvement: string;
};

type ModelTool = {
  name: string;
  title?: string;
  description: string;
  inputSchema: object;
  annotations?: {
    readOnlyHint?: boolean;
    untrustedContentHint?: boolean;
  };
  execute(input: unknown): unknown | Promise<unknown>;
};

declare global {
  interface Document {
    readonly modelContext?: {
      registerTool(
        tool: ModelTool,
        options?: { signal?: AbortSignal },
      ): void | Promise<void>;
    };
  }
}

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
  {
    value: 'cross-team-dependencies',
    label: 'Dependencies on other teams',
  },
  {
    value: 'insufficient-capacity',
    label: 'Insufficient time or capacity',
  },
  { value: 'tool-limitations', label: 'Tools or system limitations' },
  {
    value: 'communication-gaps',
    label: 'Gaps in information or communication',
  },
  { value: 'rework', label: 'Rework or changing requirements' },
  { value: 'none', label: 'None at present' },
  { value: 'other', label: 'Something else' },
];

const sidebarSteps = [
  { label: 'Capacity & wellbeing', detail: 'Questions 1–3' },
  { label: 'Ways of working', detail: 'Questions 4–5' },
  { label: 'Delivery friction', detail: 'Question 6' },
  { label: 'Practical improvement', detail: 'Question 7' },
  { label: 'Review & send', detail: 'Check your response' },
];

const initialAnswers: SurveyAnswers = {
  workload: '',
  stress: '',
  capacity: '',
  workingWell: '',
  processChange: '',
  blockers: [],
  otherBlocker: '',
  improvement: '',
};

const progressValues = [15, 35, 55, 75, 95];
const allowedWorkload = new Set(workloadOptions.map((option) => option.value));
const allowedStress = new Set(stressOptions.map((option) => option.value));
const allowedCapacity = new Set(capacityOptions.map((option) => option.value));
const allowedBlockers = new Set(blockerOptions.map((option) => option.value));

function choiceLabel(options: Choice[], value: string) {
  return (
    options.find((option) => option.value === value)?.label ?? 'Not answered'
  );
}

function validateToolInput(input: unknown): SurveyAnswers {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Survey input must be an object.');
  }

  const source = input as Record<string, unknown>;

  const requiredChoice = (key: string, allowed: Set<string>) => {
    const value = source[key];
    if (typeof value !== 'string' || !allowed.has(value)) {
      throw new Error('Invalid value for ' + key + '.');
    }
    return value;
  };

  const optionalText = (key: string, maxLength: number) => {
    const value = source[key];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string' || value.length > maxLength) {
      throw new Error('Invalid value for ' + key + '.');
    }
    return value;
  };

  const blockersValue = source.blockers;
  if (!Array.isArray(blockersValue)) {
    throw new Error('Blockers must be an array.');
  }

  const blockers = Array.from(new Set(blockersValue));
  if (
    blockers.length > blockerOptions.length ||
    blockers.some(
      (value) => typeof value !== 'string' || !allowedBlockers.has(value),
    ) ||
    (blockers.includes('none') && blockers.length > 1)
  ) {
    throw new Error('Invalid blockers selection.');
  }

  const otherBlocker = optionalText('otherBlocker', 180);
  if (otherBlocker && !blockers.includes('other')) {
    throw new Error('Select “Something else” before adding another blocker.');
  }

  return {
    workload: requiredChoice('workload', allowedWorkload),
    stress: requiredChoice('stress', allowedStress),
    capacity: requiredChoice('capacity', allowedCapacity),
    workingWell: optionalText('workingWell', 500),
    processChange: optionalText('processChange', 500),
    blockers: blockers as string[],
    otherBlocker,
    improvement: optionalText('improvement', 500),
  };
}

async function postSurvey(answers: SurveyAnswers, submissionId: string) {
  const response = await fetch('/api/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...answers, submissionId }),
  });

  if (!response.ok) {
    throw new Error('The response could not be recorded.');
  }
}

function ScaleQuestion({
  number,
  title,
  value,
  onChange,
  options,
  fieldName,
  error,
}: {
  number: string;
  title: string;
  value: string;
  onChange: (value: string) => void;
  options: Choice[];
  fieldName: string;
  error: boolean;
}) {
  return (
    <fieldset
      className="border-b border-border pb-10 last:border-b-0 last:pb-0"
      aria-describedby={error ? fieldName + '-error' : undefined}
    >
      <legend className="w-full">
        <span className="font-mono text-sm font-semibold text-[#2c7394]">
          {number}
        </span>
        <span className="mt-2 block max-w-3xl text-xl font-semibold leading-8 tracking-[-0.02em] sm:text-2xl">
          {title}
        </span>
      </legend>
      <RadioGroup
        value={value}
        onValueChange={onChange}
        aria-label={title}
        aria-invalid={error}
        className="mt-5 grid gap-3 sm:grid-cols-2"
      >
        {options.map((option, index) => (
          <label
            key={option.value}
            htmlFor={fieldName + '-' + index}
            className="group flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border bg-white px-4 py-3 text-base font-medium transition hover:border-[#78b8c8] hover:bg-[#f7fbfd] has-[[data-checked]]:border-primary has-[[data-checked]]:bg-[#fff5f2]"
          >
            <RadioGroupItem
              id={fieldName + '-' + index}
              value={option.value}
              aria-label={option.label}
              className="size-5"
            />
            <span>{option.label}</span>
          </label>
        ))}
      </RadioGroup>
      {error ? (
        <p
          id={fieldName + '-error'}
          role="alert"
          className="mt-3 text-sm font-medium text-destructive"
        >
          Choose an answer to continue. “Prefer not to answer” is available.
        </p>
      ) : null}
    </fieldset>
  );
}

function CommentField({
  id,
  label,
  prompt,
  value,
  onChange,
  maxLength = 500,
}: {
  id: string;
  label: string;
  prompt: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
}) {
  return (
    <div className="border-b border-border pb-10 last:border-b-0 last:pb-0">
      <div className="flex items-center gap-3">
        <label
          htmlFor={id}
          className="text-xl font-semibold leading-8 tracking-[-0.02em] sm:text-2xl"
        >
          {label}
        </label>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Optional
        </span>
      </div>
      <p
        id={id + '-hint'}
        className="mt-2 text-base leading-7 text-muted-foreground"
      >
        {prompt}
      </p>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        rows={5}
        aria-describedby={id + '-hint ' + id + '-count'}
        className="mt-5 min-h-36 resize-y rounded-2xl border-input bg-[#fbfdff] px-4 py-4 text-base leading-7 shadow-inner shadow-[#14213d]/3 focus-visible:bg-white"
      />
      <p
        id={id + '-count'}
        className="mt-2 text-right font-mono text-xs text-muted-foreground"
      >
        {value.length} / {maxLength}
      </p>
    </div>
  );
}

function ReviewSection({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border bg-[#fbfdff] p-5 sm:p-6">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-lg font-semibold">{title}</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onEdit}
          className="rounded-full text-[#2c7394]"
        >
          <Pencil data-icon="inline-start" />
          Edit
        </Button>
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

function ReviewAnswer({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </p>
      <div className="mt-1 whitespace-pre-wrap text-base leading-7 text-foreground">
        {children}
      </div>
    </div>
  );
}

export default function Home() {
  const [answers, setAnswers] = useState<SurveyAnswers>(initialAnswers);
  const [step, setStep] = useState(0);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const submissionId = useRef<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  useEffect(() => {
    const context = document.modelContext;
    if (!context?.registerTool) return;

    const lifecycle = new AbortController();

    void Promise.resolve(
      context.registerTool(
        {
          name: 'submit_anonymous_team_pulse',
          title: 'Submit anonymous team pulse',
          description:
            'Validate and submit one anonymous team pulse response, then show the same success state as the survey form.',
          inputSchema: {
            type: 'object',
            properties: {
              workload: {
                type: 'string',
                enum: workloadOptions.map((option) => option.value),
              },
              stress: {
                type: 'string',
                enum: stressOptions.map((option) => option.value),
              },
              capacity: {
                type: 'string',
                enum: capacityOptions.map((option) => option.value),
              },
              workingWell: { type: 'string', maxLength: 500 },
              processChange: { type: 'string', maxLength: 500 },
              blockers: {
                type: 'array',
                uniqueItems: true,
                maxItems: blockerOptions.length,
                items: {
                  type: 'string',
                  enum: blockerOptions.map((option) => option.value),
                },
              },
              otherBlocker: { type: 'string', maxLength: 180 },
              improvement: { type: 'string', maxLength: 500 },
            },
            required: ['workload', 'stress', 'capacity', 'blockers'],
            additionalProperties: false,
          },
          annotations: {
            readOnlyHint: false,
            untrustedContentHint: false,
          },
          async execute(input) {
            const normalized = validateToolInput(input);
            setAnswers(normalized);
            setSubmitError('');
            setSubmitting(true);
            try {
              await postSurvey(normalized, crypto.randomUUID());
              setStep(4);
              setSubmitted(true);
              return { status: 'recorded', anonymousFields: true };
            } catch {
              setSubmitError(
                'Your response was not recorded. Your answers are still here—please try again.',
              );
              throw new Error('The survey response could not be recorded.');
            } finally {
              setSubmitting(false);
            }
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => undefined);

    return () => lifecycle.abort();
  }, []);

  const updateAnswer = <K extends keyof SurveyAnswers>(
    key: K,
    value: SurveyAnswers[K],
  ) => {
    setAnswers((current) => ({ ...current, [key]: value }));
    if (
      (key === 'workload' || key === 'stress' || key === 'capacity') &&
      typeof value === 'string'
    ) {
      setMissingFields((current) => current.filter((field) => field !== key));
    }
  };

  const validateCapacityStep = () => {
    const missing = ['workload', 'stress', 'capacity'].filter(
      (field) => !answers[field as 'workload' | 'stress' | 'capacity'],
    );
    setMissingFields(missing);

    if (missing.length > 0) {
      window.setTimeout(() => {
        document.getElementById(missing[0] + '-0')?.focus();
      }, 0);
      return false;
    }
    return true;
  };

  const goToStep = (nextStep: number) => {
    setMissingFields([]);
    setSubmitError('');
    setStep(nextStep);
  };

  const handleNext = () => {
    if (step === 0 && !validateCapacityStep()) return;
    goToStep(Math.min(step + 1, sidebarSteps.length - 1));
  };

  const toggleBlocker = (value: string, checked: boolean) => {
    setAnswers((current) => {
      if (value === 'none') {
        return { ...current, blockers: checked ? ['none'] : [] };
      }

      const withoutNone = current.blockers.filter((item) => item !== 'none');
      return {
        ...current,
        blockers: checked
          ? Array.from(new Set([...withoutNone, value]))
          : withoutNone.filter((item) => item !== value),
      };
    });
  };

  const handleSubmit = async () => {
    if (submitting || submitted) return;
    if (!validateCapacityStep()) {
      setSubmitError('');
      setStep(0);
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    submissionId.current ??= crypto.randomUUID();

    try {
      await postSurvey(
        {
          ...answers,
          otherBlocker: answers.blockers.includes('other')
            ? answers.otherBlocker
            : '',
        },
        submissionId.current,
      );
      setSubmitted(true);
    } catch {
      setSubmitError(
        'Your response was not recorded. Your answers are still here—please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (step === 4) void handleSubmit();
  };

  const blockerLabels = answers.blockers.map((value) =>
    choiceLabel(blockerOptions, value),
  );

  return (
    <main className="min-h-screen px-3 py-3 sm:px-6 sm:py-6 lg:px-10 lg:py-8">
      <div className="mx-auto grid min-h-[calc(100vh-1.5rem)] max-w-[1440px] overflow-hidden rounded-[1.5rem] border border-white/70 bg-white shadow-[0_30px_90px_rgba(20,33,61,0.14)] sm:min-h-[calc(100vh-3rem)] sm:rounded-[2rem] lg:grid-cols-[23rem_minmax(0,1fr)]">
        <aside className="relative overflow-hidden bg-sidebar px-5 py-5 text-sidebar-foreground sm:px-8 lg:flex lg:flex-col lg:px-10 lg:py-10">
          <div
            className="absolute -right-16 -top-16 size-56 rounded-full border-[34px] border-[#78d9cd]/10"
            aria-hidden="true"
          />
          <div className="relative flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-[#ff715b] font-mono text-sm font-bold text-white">
                TP
              </span>
              <span className="text-lg font-semibold tracking-tight">
                Team Pulse
              </span>
            </div>
            <span className="rounded-full border border-white/15 bg-white/7 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-white/70">
              Anonymous
            </span>
          </div>

          <div className="relative mt-12 hidden max-w-sm lg:block">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#78d9cd]">
              Speak freely
            </p>
            <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-[-0.04em]">
              A clearer picture starts with an honest pulse.
            </h1>
            <p className="mt-4 max-w-xs text-base leading-7 text-white/65">
              Share how work feels right now and where the team can make
              practical improvements.
            </p>
          </div>

          <nav
            aria-label="Survey sections"
            className="relative mt-12 hidden lg:block"
          >
            <ol className="space-y-1">
              {sidebarSteps.map((item, index) => {
                const isCurrent = index === step;
                const isComplete = index < step || submitted;
                return (
                  <li key={item.label}>
                    <button
                      type="button"
                      disabled={index > step || submitted}
                      onClick={() => goToStep(index)}
                      aria-current={isCurrent ? 'step' : undefined}
                      className="group flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition enabled:hover:bg-white/7 disabled:cursor-default"
                    >
                      <span
                        className={
                          'grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold ' +
                          (isComplete
                            ? 'border-[#78d9cd] bg-[#78d9cd] text-[#0d1d36]'
                            : isCurrent
                              ? 'border-[#ff715b] bg-[#ff715b] text-white'
                              : 'border-white/20 text-white/45')
                        }
                      >
                        {isComplete ? <Check className="size-4" /> : index + 1}
                      </span>
                      <span>
                        <span
                          className={
                            'block text-sm font-medium ' +
                            (isCurrent ? 'text-white' : 'text-white/62')
                          }
                        >
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-xs text-white/35">
                          {item.detail}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="relative mt-5 hidden space-y-3 text-sm text-white/70 lg:mt-auto lg:block">
            <div className="flex items-center gap-3">
              <ShieldCheck className="size-5 text-[#78d9cd]" />
              <span>No names or account IDs requested</span>
            </div>
            <div className="flex items-center gap-3">
              <Clock3 className="size-5 text-[#78d9cd]" />
              <span>About 3 minutes</span>
            </div>
          </div>
        </aside>

        <section className="flex min-w-0 flex-col bg-white">
          <header className="border-b border-border px-5 py-5 sm:px-10 lg:px-14">
            <div className="flex items-center justify-between gap-5">
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                  {submitted
                    ? 'Complete'
                    : String(step + 1).padStart(2, '0') +
                      ' · ' +
                      sidebarSteps[step].label}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {submitted
                    ? 'Your response has been recorded'
                    : 'Step ' + (step + 1) + ' of ' + sidebarSteps.length}
                </p>
              </div>
              <span className="hidden rounded-full bg-secondary px-3 py-1.5 text-sm font-medium text-secondary-foreground sm:inline">
                {step === 4
                  ? 'Nothing is sent until you confirm'
                  : 'Your answers stay together'}
              </span>
            </div>
            <Progress
              value={submitted ? 100 : progressValues[step]}
              className="mt-5 [&_[data-slot=progress-indicator]]:bg-primary [&_[data-slot=progress-track]]:h-1.5"
              aria-label={
                submitted
                  ? 'Survey complete'
                  : 'Survey progress: step ' +
                    (step + 1) +
                    ' of ' +
                    sidebarSteps.length
              }
            />
          </header>

          {submitted ? (
            <div
              className="flex flex-1 items-center px-5 py-12 sm:px-10 lg:px-14"
              aria-live="polite"
            >
              <div className="mx-auto w-full max-w-2xl text-center">
                <span className="mx-auto grid size-20 place-items-center rounded-full bg-secondary text-[#14796f]">
                  <CheckCircle2 className="size-10" />
                </span>
                <p className="mt-8 font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                  Response recorded
                </p>
                <h2 className="mt-3 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">
                  Thank you for saying what matters.
                </h2>
                <p className="mx-auto mt-5 max-w-xl text-lg leading-8 text-muted-foreground">
                  Your response is stored without a name, email address, account
                  ID, or submission time. It will help the team see patterns and
                  choose practical improvements.
                </p>
                <div className="mx-auto mt-8 grid max-w-lg gap-3 text-left sm:grid-cols-2">
                  <div className="rounded-2xl border border-border bg-[#fbfdff] p-4">
                    <EyeOff className="size-5 text-[#2c7394]" />
                    <p className="mt-3 text-sm font-semibold">
                      No response ID shown
                    </p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      There is nothing you need to save or share.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border bg-[#fbfdff] p-4">
                    <LockKeyhole className="size-5 text-[#2c7394]" />
                    <p className="mt-3 text-sm font-semibold">Team-level use</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Insights are intended to be considered in aggregate.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleFormSubmit}
              className="flex flex-1 flex-col"
              noValidate
            >
              <div className="flex-1 px-5 py-8 sm:px-10 sm:py-10 lg:px-14 lg:py-12">
                <div className="mx-auto w-full max-w-4xl">
                  {step === 0 ? (
                    <div>
                      <h2
                        ref={headingRef}
                        tabIndex={-1}
                        className="text-3xl font-semibold tracking-[-0.04em] outline-none sm:text-4xl"
                      >
                        How is the pace landing?
                      </h2>
                      <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
                        Think about the past two weeks and the work immediately
                        ahead.
                      </p>

                      {missingFields.length > 0 ? (
                        <Alert variant="destructive" className="mt-7 p-4">
                          <AlertTitle>
                            Three quick choices are needed
                          </AlertTitle>
                          <AlertDescription>
                            Answer the highlighted questions to continue.
                            “Prefer not to answer” is available where relevant.
                          </AlertDescription>
                        </Alert>
                      ) : null}

                      <div className="mt-9 space-y-10">
                        <ScaleQuestion
                          number="01"
                          title="Over the past two weeks, my workload has felt manageable."
                          value={answers.workload}
                          onChange={(value) => updateAnswer('workload', value)}
                          options={workloadOptions}
                          fieldName="workload"
                          error={missingFields.includes('workload')}
                        />
                        <ScaleQuestion
                          number="02"
                          title="How would you describe your current work-related stress?"
                          value={answers.stress}
                          onChange={(value) => updateAnswer('stress', value)}
                          options={stressOptions}
                          fieldName="stress"
                          error={missingFields.includes('stress')}
                        />
                        <ScaleQuestion
                          number="03"
                          title="Looking at the next two weeks, how does the team’s available capacity compare with the work expected?"
                          value={answers.capacity}
                          onChange={(value) => updateAnswer('capacity', value)}
                          options={capacityOptions}
                          fieldName="capacity"
                          error={missingFields.includes('capacity')}
                        />
                      </div>

                      <details className="mt-10 rounded-2xl border border-[#b9dce4] bg-[#f3fbfc] p-5 text-sm">
                        <summary className="cursor-pointer font-semibold text-[#164763]">
                          Privacy, plainly
                        </summary>
                        <div className="mt-4 grid gap-3 leading-6 text-[#31596b] sm:grid-cols-2">
                          <p>
                            The survey database stores no respondent name,
                            email, account ID, or submission time.
                          </p>
                          <p>
                            This site uses no analytics or respondent cookie.
                            Routine hosting services may still process network
                            data to deliver the page.
                          </p>
                          <p>
                            Free-text comments may identify people. Avoid names
                            or distinctive details.
                          </p>
                          <p>
                            Results are intended for team-level review after at
                            least five responses. Raw responses should be
                            deleted within 90 days.
                          </p>
                        </div>
                      </details>
                    </div>
                  ) : null}

                  {step === 1 ? (
                    <div>
                      <h2
                        ref={headingRef}
                        tabIndex={-1}
                        className="text-3xl font-semibold tracking-[-0.04em] outline-none sm:text-4xl"
                      >
                        What should we keep—and rethink?
                      </h2>
                      <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
                        Short examples are useful. Skip either question if
                        nothing comes to mind.
                      </p>
                      <div className="mt-9 space-y-10">
                        <CommentField
                          id="working-well"
                          label="What is working well in the way the team plans, communicates, or delivers work?"
                          prompt="Share a practice worth keeping or doing more often. Avoid names or identifying details."
                          value={answers.workingWell}
                          onChange={(value) =>
                            updateAnswer('workingWell', value)
                          }
                        />
                        <CommentField
                          id="process-change"
                          label="What is one team process or way of working that would be most helpful to change?"
                          prompt="Focus on the process rather than a person."
                          value={answers.processChange}
                          onChange={(value) =>
                            updateAnswer('processChange', value)
                          }
                        />
                      </div>
                    </div>
                  ) : null}

                  {step === 2 ? (
                    <div>
                      <h2
                        ref={headingRef}
                        tabIndex={-1}
                        className="text-3xl font-semibold tracking-[-0.04em] outline-none sm:text-4xl"
                      >
                        What is making delivery harder?
                      </h2>
                      <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
                        Choose every factor that applies. This question is
                        optional.
                      </p>
                      <fieldset className="mt-8">
                        <legend className="sr-only">
                          Current delivery blockers
                        </legend>
                        <div className="grid gap-3 sm:grid-cols-2">
                          {blockerOptions.map((option) => {
                            const checked = answers.blockers.includes(
                              option.value,
                            );
                            return (
                              <label
                                key={option.value}
                                htmlFor={'blocker-' + option.value}
                                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border bg-white px-4 py-3 text-base font-medium transition hover:border-[#78b8c8] hover:bg-[#f7fbfd] has-[[data-checked]]:border-primary has-[[data-checked]]:bg-[#fff5f2]"
                              >
                                <Checkbox
                                  id={'blocker-' + option.value}
                                  checked={checked}
                                  onCheckedChange={(nextChecked) =>
                                    toggleBlocker(
                                      option.value,
                                      nextChecked === true,
                                    )
                                  }
                                  className="size-5"
                                />
                                <span>{option.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>

                      {answers.blockers.includes('other') ? (
                        <div className="mt-6 rounded-2xl border border-border bg-[#fbfdff] p-5">
                          <label
                            htmlFor="other-blocker"
                            className="text-base font-semibold"
                          >
                            What else is getting in the way?
                          </label>
                          <p
                            id="other-blocker-hint"
                            className="mt-1 text-sm leading-6 text-muted-foreground"
                          >
                            Optional. Keep it general and avoid identifying
                            details.
                          </p>
                          <Textarea
                            id="other-blocker"
                            value={answers.otherBlocker}
                            onChange={(event) =>
                              updateAnswer('otherBlocker', event.target.value)
                            }
                            maxLength={180}
                            rows={3}
                            aria-describedby="other-blocker-hint other-blocker-count"
                            className="mt-4 min-h-24 resize-y rounded-xl bg-white px-4 py-3 text-base"
                          />
                          <p
                            id="other-blocker-count"
                            className="mt-2 text-right font-mono text-xs text-muted-foreground"
                          >
                            {answers.otherBlocker.length} / 180
                          </p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {step === 3 ? (
                    <div>
                      <h2
                        ref={headingRef}
                        tabIndex={-1}
                        className="text-3xl font-semibold tracking-[-0.04em] outline-none sm:text-4xl"
                      >
                        Name the change with the biggest upside.
                      </h2>
                      <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
                        A small, specific improvement is often the most useful.
                      </p>
                      <div className="mt-9">
                        <CommentField
                          id="improvement"
                          label="What practical improvement to our tools, processes, or communication would make the biggest positive difference?"
                          prompt="Optional. One clear suggestion is enough."
                          value={answers.improvement}
                          onChange={(value) =>
                            updateAnswer('improvement', value)
                          }
                        />
                      </div>
                      <div className="mt-8 flex gap-4 rounded-2xl bg-secondary p-5 text-secondary-foreground">
                        <Lightbulb className="mt-0.5 size-5 shrink-0" />
                        <p className="text-sm leading-6">
                          Think about a change the team could try within the
                          next month: one meeting, handoff, decision rule, tool,
                          or communication habit.
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {step === 4 ? (
                    <div>
                      <h2
                        ref={headingRef}
                        tabIndex={-1}
                        className="text-3xl font-semibold tracking-[-0.04em] outline-none sm:text-4xl"
                      >
                        Review before you send.
                      </h2>
                      <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
                        Check for names or details that could identify you or
                        someone else. Nothing has been sent yet.
                      </p>

                      {submitError ? (
                        <Alert variant="destructive" className="mt-7 p-4">
                          <AlertTitle>
                            We could not record your response
                          </AlertTitle>
                          <AlertDescription>{submitError}</AlertDescription>
                        </Alert>
                      ) : null}

                      <div className="mt-8 grid gap-4">
                        <ReviewSection
                          title="Capacity & wellbeing"
                          onEdit={() => goToStep(0)}
                        >
                          <ReviewAnswer label="Workload">
                            {choiceLabel(workloadOptions, answers.workload)}
                          </ReviewAnswer>
                          <ReviewAnswer label="Stress">
                            {choiceLabel(stressOptions, answers.stress)}
                          </ReviewAnswer>
                          <ReviewAnswer label="Forward capacity">
                            {choiceLabel(capacityOptions, answers.capacity)}
                          </ReviewAnswer>
                        </ReviewSection>

                        <ReviewSection
                          title="Ways of working"
                          onEdit={() => goToStep(1)}
                        >
                          <ReviewAnswer label="Working well">
                            {answers.workingWell || (
                              <span className="italic text-muted-foreground">
                                Skipped
                              </span>
                            )}
                          </ReviewAnswer>
                          <ReviewAnswer label="Helpful change">
                            {answers.processChange || (
                              <span className="italic text-muted-foreground">
                                Skipped
                              </span>
                            )}
                          </ReviewAnswer>
                        </ReviewSection>

                        <ReviewSection
                          title="Delivery friction"
                          onEdit={() => goToStep(2)}
                        >
                          <ReviewAnswer label="Selected blockers">
                            {blockerLabels.length > 0 ? (
                              <ul className="space-y-1">
                                {blockerLabels.map((label) => (
                                  <li key={label} className="flex gap-2">
                                    <span
                                      className="mt-2 size-1.5 shrink-0 rounded-full bg-primary"
                                      aria-hidden="true"
                                    />
                                    <span>{label}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <span className="italic text-muted-foreground">
                                Skipped
                              </span>
                            )}
                          </ReviewAnswer>
                          {answers.blockers.includes('other') &&
                          answers.otherBlocker ? (
                            <ReviewAnswer label="Something else">
                              {answers.otherBlocker}
                            </ReviewAnswer>
                          ) : null}
                        </ReviewSection>

                        <ReviewSection
                          title="Practical improvement"
                          onEdit={() => goToStep(3)}
                        >
                          <ReviewAnswer label="Biggest positive difference">
                            {answers.improvement || (
                              <span className="italic text-muted-foreground">
                                Skipped
                              </span>
                            )}
                          </ReviewAnswer>
                        </ReviewSection>
                      </div>

                      <div className="mt-6 flex gap-4 rounded-2xl border border-[#b9dce4] bg-[#f3fbfc] p-5">
                        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-[#14796f]" />
                        <div>
                          <p className="font-semibold text-[#164763]">
                            Anonymous by field design
                          </p>
                          <p className="mt-1 text-sm leading-6 text-[#31596b]">
                            The form does not request your name, email, account
                            ID, or submission time. Free text can still reveal
                            identity, so review it carefully.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              <footer className="border-t border-border bg-white/95 px-5 py-5 sm:px-10 lg:px-14">
                <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4">
                  {step > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="lg"
                      onClick={() => goToStep(step - 1)}
                      disabled={submitting}
                      className="h-12 rounded-full px-4 text-base"
                    >
                      <ChevronLeft data-icon="inline-start" />
                      Back
                    </Button>
                  ) : (
                    <span />
                  )}

                  {step < 4 ? (
                    <Button
                      type="button"
                      size="lg"
                      onClick={handleNext}
                      className="h-12 rounded-full px-6 text-base shadow-[0_8px_24px_rgba(233,82,59,0.22)]"
                    >
                      Continue
                      <ArrowRight data-icon="inline-end" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      size="lg"
                      disabled={submitting}
                      className="h-12 rounded-full px-6 text-base shadow-[0_8px_24px_rgba(233,82,59,0.22)]"
                    >
                      {submitting ? (
                        <>
                          <Loader2
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                          Recording…
                        </>
                      ) : (
                        <>
                          <Send data-icon="inline-start" />
                          Send anonymous response
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </footer>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
