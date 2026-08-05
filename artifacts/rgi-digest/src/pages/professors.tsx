import { useEffect, useMemo, useRef, useState } from "react";
import {
  type CreateProfessorProfileBody,
  type ProfessorLibraryConfigResponse,
  type ProfessorProfileView,
  type UpdateProfessorProfileBody,
  getGetProfessorProfileQueryKey,
  getListProfessorProfilesQueryKey,
  getProfessorProfile,
  useCreateProfessorProfile,
  useGetProfessorLibraryConfig,
  useGetProfessorProfile,
  useListProfessorProfiles,
  useUpdateProfessorProfile,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  Check,
  ChevronsUpDown,
  CircleAlert,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiErrorCode, userSafeErrorMessage } from "@/lib/api-error";
import { asArray } from "@/lib/arrays";

type ProfileStatus = "active" | "inactive";
type TaxonomyTerm = ProfessorLibraryConfigResponse["taxonomyTerms"][number];
type MatchDimension = ProfessorLibraryConfigResponse["matchDimensions"][number];

type TaxonomyFieldName =
  | "expertiseTags"
  | "researchInterests"
  | "professionalExperienceTags"
  | "academicExperienceTags"
  | "industries"
  | "topicInterests"
  | "regions"
  | "publicationTopicTags"
  | "recurringThemes"
  | "contactableTopics"
  | "restrictedTopics"
  | "doNotContactTopics";

type FreeListFieldName =
  | "coursesTaught"
  | "affiliations"
  | "publications"
  | "institutionalConflicts"
  | "affiliationConcerns";

type ProfessorFormState = {
  fullName: string;
  academicTitle: string;
  department: string;
  coursesTaught: string;
  expertiseTags: string[];
  researchInterests: string[];
  professionalExperienceTags: string[];
  academicExperienceTags: string[];
  industries: string[];
  topicInterests: string[];
  regions: string[];
  affiliations: string;
  professionalBackground: string;
  approvedBio: string;
  publications: string;
  publicationTopicTags: string[];
  recurringThemes: string[];
  contactableTopics: string[];
  restrictedTopics: string[];
  doNotContactTopics: string[];
  institutionalConflicts: string;
  affiliationConcerns: string;
  status: ProfileStatus;
};

type FormErrors = Partial<Record<keyof ProfessorFormState, string>>;

const EMPTY_FORM: ProfessorFormState = {
  fullName: "",
  academicTitle: "",
  department: "",
  coursesTaught: "",
  expertiseTags: [],
  researchInterests: [],
  professionalExperienceTags: [],
  academicExperienceTags: [],
  industries: [],
  topicInterests: [],
  regions: [],
  affiliations: "",
  professionalBackground: "",
  approvedBio: "",
  publications: "",
  publicationTopicTags: [],
  recurringThemes: [],
  contactableTopics: [],
  restrictedTopics: [],
  doNotContactTopics: [],
  institutionalConflicts: "",
  affiliationConcerns: "",
  status: "active",
};

const REGION_SLUGS = new Set([
  "north-america",
  "latin-america",
  "europe",
  "middle-east",
  "africa",
  "asia-pacific",
  "global",
]);

const TAXONOMY_FIELDS = new Set<TaxonomyFieldName>([
  "expertiseTags",
  "researchInterests",
  "professionalExperienceTags",
  "academicExperienceTags",
  "industries",
  "topicInterests",
  "regions",
  "publicationTopicTags",
  "recurringThemes",
  "contactableTopics",
  "restrictedTopics",
  "doNotContactTopics",
]);

const FIELD_LABELS: Record<keyof ProfessorFormState, string> = {
  fullName: "Full name",
  academicTitle: "Academic title",
  department: "Department",
  coursesTaught: "Courses taught",
  expertiseTags: "Core expertise",
  researchInterests: "Research interests",
  professionalExperienceTags: "Professional experience",
  academicExperienceTags: "Academic experience",
  industries: "Industries",
  topicInterests: "Topic interests",
  regions: "Regions",
  affiliations: "Affiliations",
  professionalBackground: "Professional background",
  approvedBio: "Approved bio",
  publications: "Publications",
  publicationTopicTags: "Past-publication topics",
  recurringThemes: "Recurring themes",
  contactableTopics: "Contactable topics",
  restrictedTopics: "Restricted topics",
  doNotContactTopics: "Do-not-contact topics",
  institutionalConflicts: "Hard institutional conflicts",
  affiliationConcerns: "Affiliation concerns",
  status: "Profile status",
};

const FIELD_IDS: Partial<Record<keyof ProfessorFormState, string>> = {
  fullName: "professor-full-name",
  academicTitle: "professor-title",
  department: "professor-department",
};

const LIST_LIMITS: Record<
  TaxonomyFieldName | FreeListFieldName,
  { count: number; length: number }
> = {
  coursesTaught: { count: 40, length: 120 },
  expertiseTags: { count: 40, length: 80 },
  researchInterests: { count: 40, length: 160 },
  professionalExperienceTags: { count: 40, length: 120 },
  academicExperienceTags: { count: 40, length: 120 },
  industries: { count: 30, length: 80 },
  topicInterests: { count: 40, length: 120 },
  regions: { count: 30, length: 80 },
  affiliations: { count: 40, length: 160 },
  publications: { count: 40, length: 240 },
  publicationTopicTags: { count: 40, length: 120 },
  recurringThemes: { count: 40, length: 120 },
  contactableTopics: { count: 40, length: 120 },
  restrictedTopics: { count: 40, length: 120 },
  doNotContactTopics: { count: 40, length: 120 },
  institutionalConflicts: { count: 40, length: 160 },
  affiliationConcerns: { count: 40, length: 160 },
};

function join(values: string[] | undefined): string {
  return asArray<string>(values).join("\n");
}

function split(value: string): string[] {
  const seen = new Set<string>();
  return value
    .split(/[,\n]/)
    .map((item) => item.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .filter((item) => {
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function normalizeTaxonomyKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function taxonomyTermForValue(
  value: string,
  terms: readonly TaxonomyTerm[],
): TaxonomyTerm | undefined {
  const key = normalizeTaxonomyKey(value);
  return terms.find(
    (term) =>
      normalizeTaxonomyKey(term.slug) === key ||
      normalizeTaxonomyKey(term.label) === key ||
      term.aliases.some((alias: string) => normalizeTaxonomyKey(alias) === key),
  );
}

function formFromProfile(profile?: ProfessorProfileView): ProfessorFormState {
  if (!profile) return { ...EMPTY_FORM };
  return {
    fullName: profile.fullName,
    academicTitle: profile.academicTitle,
    department: profile.department,
    coursesTaught: join(profile.coursesTaught),
    expertiseTags: [...profile.expertiseTags],
    researchInterests: [...profile.researchInterests],
    professionalExperienceTags: [...profile.professionalExperienceTags],
    academicExperienceTags: [...profile.academicExperienceTags],
    industries: [...profile.industries],
    topicInterests: [...profile.topicInterests],
    regions: [...profile.regions],
    affiliations: join(profile.affiliations),
    professionalBackground: profile.professionalBackground,
    approvedBio: profile.approvedBio,
    publications: join(profile.publications),
    publicationTopicTags: [...profile.publicationTopicTags],
    recurringThemes: [...profile.recurringThemes],
    contactableTopics: [...profile.contactableTopics],
    restrictedTopics: [...profile.restrictedTopics],
    doNotContactTopics: [...profile.doNotContactTopics],
    institutionalConflicts: join(profile.institutionalConflicts),
    affiliationConcerns: join(profile.affiliationConcerns),
    status: profile.status,
  };
}

function createPayload(form: ProfessorFormState): CreateProfessorProfileBody {
  return {
    fullName: form.fullName,
    academicTitle: form.academicTitle,
    department: form.department,
    coursesTaught: split(form.coursesTaught),
    expertiseTags: form.expertiseTags,
    researchInterests: form.researchInterests,
    professionalExperienceTags: form.professionalExperienceTags,
    academicExperienceTags: form.academicExperienceTags,
    industries: form.industries,
    topicInterests: form.topicInterests,
    regions: form.regions,
    affiliations: split(form.affiliations),
    professionalBackground: form.professionalBackground,
    approvedBio: form.approvedBio,
    publications: split(form.publications),
    publicationTopicTags: form.publicationTopicTags,
    recurringThemes: form.recurringThemes,
    contactableTopics: form.contactableTopics,
    restrictedTopics: form.restrictedTopics,
    doNotContactTopics: form.doNotContactTopics,
    institutionalConflicts: split(form.institutionalConflicts),
    affiliationConcerns: split(form.affiliationConcerns),
    status: form.status,
  };
}

function serialized(form: ProfessorFormState): string {
  return JSON.stringify(createPayload(form));
}

function listValues(
  form: ProfessorFormState,
  field: TaxonomyFieldName | FreeListFieldName,
): string[] {
  return TAXONOMY_FIELDS.has(field as TaxonomyFieldName)
    ? (form[field] as string[])
    : split(form[field] as string);
}

function validateForm(form: ProfessorFormState): FormErrors {
  const errors: FormErrors = {};
  for (const field of ["fullName", "academicTitle", "department"] as const) {
    const value = form[field].trim();
    if (!value) errors[field] = `${FIELD_LABELS[field]} is required.`;
    else if (value.length > 160)
      errors[field] = `${FIELD_LABELS[field]} must be 160 characters or fewer.`;
  }

  for (const field of Object.keys(LIST_LIMITS) as Array<
    TaxonomyFieldName | FreeListFieldName
  >) {
    const values = listValues(form, field);
    const limit = LIST_LIMITS[field];
    if (values.length > limit.count) {
      errors[field] =
        `${FIELD_LABELS[field]} allows at most ${limit.count} entries.`;
      continue;
    }
    if (values.some((value) => value.length > limit.length)) {
      errors[field] =
        `Each ${FIELD_LABELS[field].toLowerCase()} entry must be ${limit.length} characters or fewer.`;
    }
  }

  for (const field of ["professionalBackground", "approvedBio"] as const) {
    if (form[field].length > 2000)
      errors[field] =
        `${FIELD_LABELS[field]} must be 2,000 characters or fewer.`;
  }
  return errors;
}

function draftCoverage(
  form: ProfessorFormState,
  terms: readonly TaxonomyTerm[],
  dimensions: readonly MatchDimension[],
) {
  const coveredDimensions = dimensions
    .filter((dimension) =>
      dimension.fields.some((field: string) => {
        if (!(field in form)) return false;
        const value = form[field as keyof ProfessorFormState];
        const values = Array.isArray(value) ? value : split(String(value));
        return values.some((item) => taxonomyTermForValue(item, terms));
      }),
    )
    .map((dimension) => dimension.key);
  const covered = new Set(coveredDimensions);
  return {
    coverage: dimensions
      .filter((dimension) => covered.has(dimension.key))
      .reduce((sum, dimension) => sum + dimension.weight, 0),
    coveredDimensions,
    missingDimensions: dimensions
      .filter((dimension) => !covered.has(dimension.key))
      .map((dimension) => dimension.key),
  };
}

function statusBadgeClass(status: ProfileStatus): string {
  return status === "active"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : "border-slate-200 bg-slate-50 text-slate-600";
}

function statusLabel(status: ProfileStatus): string {
  return status === "active"
    ? "Active · included in matching"
    : "Inactive · excluded from matching";
}

function tagPreview(values: string[]): string {
  if (values.length === 0) return "Not provided";
  return (
    values.slice(0, 3).join(", ") +
    (values.length > 3 ? ` +${values.length - 3}` : "")
  );
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function RequiredMarker({ required = false }: { required?: boolean }) {
  return (
    <span
      className={
        required ? "text-destructive" : "font-normal text-muted-foreground"
      }
    >
      {required ? "Required" : "Optional"}
    </span>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} role="alert" className="mt-1 text-xs text-destructive">
      {message}
    </p>
  ) : null;
}

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled: boolean;
  required?: boolean;
}) {
  const errorId = `${id}-error`;
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <RequiredMarker required={required} />
      </Label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        required={required}
        maxLength={160}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}

function TextListField({
  field,
  label,
  description,
  value,
  onChange,
  error,
  disabled,
}: {
  field: FreeListFieldName;
  label: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled: boolean;
}) {
  const id = `professor-${field}`;
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <RequiredMarker />
      </Label>
      <p id={descriptionId} className="mb-1.5 text-xs text-muted-foreground">
        {description}
      </p>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-h-20 resize-y"
        placeholder="One entry per line, or separate entries with commas"
        aria-invalid={Boolean(error)}
        aria-describedby={`${descriptionId}${error ? ` ${errorId}` : ""}`}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}

function LongTextField({
  field,
  label,
  description,
  value,
  onChange,
  error,
  disabled,
}: {
  field: "professionalBackground" | "approvedBio";
  label: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled: boolean;
}) {
  const id = `professor-${field}`;
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <RequiredMarker />
      </Label>
      <p id={descriptionId} className="mb-1.5 text-xs text-muted-foreground">
        {description}
      </p>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        maxLength={2000}
        className="min-h-32 resize-y"
        aria-invalid={Boolean(error)}
        aria-describedby={`${descriptionId}${error ? ` ${errorId}` : ""}`}
      />
      <div className="mt-1 flex items-start justify-between gap-3">
        <FieldError id={errorId} message={error} />
        <span className="ml-auto text-[11px] text-muted-foreground">
          {value.length}/2,000
        </span>
      </div>
    </div>
  );
}

function TaxonomyPicker({
  field,
  label,
  description,
  values,
  terms,
  onChange,
  error,
  disabled,
  hardExclusion = false,
}: {
  field: TaxonomyFieldName;
  label: string;
  description: string;
  values: string[];
  terms: readonly TaxonomyTerm[];
  onChange: (values: string[]) => void;
  error?: string;
  disabled: boolean;
  hardExclusion?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = `professor-${field}`;
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  const availableTerms = useMemo(
    () =>
      terms.filter((term) =>
        field === "regions"
          ? REGION_SLUGS.has(term.slug)
          : !REGION_SLUGS.has(term.slug),
      ),
    [field, terms],
  );
  const unknownValues = values.filter(
    (value) => !taxonomyTermForValue(value, terms),
  );

  const selected = (term: TaxonomyTerm) =>
    values.some(
      (value) => taxonomyTermForValue(value, terms)?.slug === term.slug,
    );

  const toggle = (term: TaxonomyTerm) => {
    if (selected(term)) {
      onChange(
        values.filter(
          (value) => taxonomyTermForValue(value, terms)?.slug !== term.slug,
        ),
      );
    } else {
      onChange([...values, term.label]);
    }
  };

  const remove = (index: number) =>
    onChange(values.filter((_, itemIndex) => itemIndex !== index));

  return (
    <div className="min-w-0" data-testid={`taxonomy-field-${field}`}>
      <Label htmlFor={id} className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <RequiredMarker />
      </Label>
      <p id={descriptionId} className="mb-1.5 text-xs text-muted-foreground">
        {description}
      </p>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-describedby={`${descriptionId}${error ? ` ${errorId}` : ""}`}
            aria-invalid={Boolean(error)}
            disabled={disabled}
            className="w-full min-w-0 justify-between font-normal"
            data-testid={`taxonomy-${field}`}
          >
            <span className="truncate text-left">
              {values.length
                ? `${values.length} selected`
                : "Choose from the controlled taxonomy"}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="max-w-[calc(100vw-2rem)] p-0"
          style={{ width: "var(--radix-popover-trigger-width)" }}
        >
          <Command>
            <CommandInput
              placeholder={`Search ${field === "regions" ? "regions" : "topics"}`}
            />
            <CommandList>
              <CommandEmpty>No controlled term found.</CommandEmpty>
              <CommandGroup>
                {availableTerms.map((term) => (
                  <CommandItem
                    key={term.slug}
                    value={`${term.label} ${term.aliases.join(" ")}`}
                    onSelect={() => toggle(term)}
                  >
                    <Check
                      className={selected(term) ? "opacity-100" : "opacity-0"}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {term.label}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {values.length ? (
        <div
          className="mt-2 flex min-w-0 flex-wrap gap-1.5"
          data-testid={`taxonomy-values-${field}`}
        >
          {values.map((value, index) => {
            const term = taxonomyTermForValue(value, terms);
            return (
              <span
                key={`${value}-${index}`}
                className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-1 text-xs ${
                  term
                    ? hardExclusion
                      ? "border-red-200 bg-red-50 text-red-800"
                      : "border-slate-200 bg-slate-50 text-slate-700"
                    : "border-amber-300 bg-amber-50 text-amber-900"
                }`}
              >
                <span className="truncate">{term?.label ?? value}</span>
                {!term ? (
                  <span className="shrink-0 font-semibold">Needs review</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => remove(index)}
                  disabled={disabled}
                  aria-label={`Remove ${term?.label ?? value} from ${label}`}
                  className="shrink-0 rounded-sm p-0.5 hover:bg-black/5 focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}

      {unknownValues.length ? (
        <p
          className="mt-2 flex gap-1.5 text-xs text-amber-800"
          data-testid={`taxonomy-warning-${field}`}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Legacy values marked “Needs review” are preserved until an editor
          removes or replaces them.
        </p>
      ) : null}
      <FieldError id={errorId} message={error} />
    </div>
  );
}

function EditorSection({
  title,
  description,
  testId,
  tone = "default",
  children,
}: {
  title: string;
  description: string;
  testId: string;
  tone?: "default" | "danger";
  children: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-lg border p-4 sm:p-5 ${
        tone === "danger"
          ? "border-red-200 bg-red-50/30"
          : "border-border bg-white"
      }`}
      data-testid={testId}
    >
      <div className="mb-4">
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function CoverageSummary({
  coverage,
  missingDimensions,
  dimensions,
  threshold,
  testId,
}: {
  coverage: number;
  missingDimensions: readonly string[];
  dimensions: readonly MatchDimension[];
  threshold: number;
  testId: string;
}) {
  const labels = new Map<string, string>(
    dimensions.map((dimension) => [dimension.key, dimension.label]),
  );
  const low = coverage < threshold;
  return (
    <div
      className="rounded-lg border border-border bg-muted/20 p-3"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Deterministic match coverage</p>
        <span
          className={`text-sm font-bold ${low ? "text-amber-700" : "text-emerald-700"}`}
        >
          {coverage}%
        </span>
      </div>
      <Progress
        value={coverage}
        className="mt-2"
        aria-label={`Profile coverage ${coverage}%`}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        Coverage shows which matching dimensions contain a recognized taxonomy
        term. It is not Professor Fit or approval.
      </p>
      {missingDimensions.length ? (
        <p
          className={`mt-2 text-xs ${low ? "text-amber-800" : "text-muted-foreground"}`}
        >
          Missing:{" "}
          {missingDimensions.map((key) => labels.get(key) ?? key).join(", ")}
        </p>
      ) : (
        <p className="mt-2 text-xs text-emerald-700">
          All matching dimensions have recognized coverage.
        </p>
      )}
    </div>
  );
}

function changedFieldLabels(
  previous: ProfessorFormState,
  latest: ProfessorFormState,
): string[] {
  return (Object.keys(FIELD_LABELS) as Array<keyof ProfessorFormState>)
    .filter(
      (field) =>
        JSON.stringify(previous[field]) !== JSON.stringify(latest[field]),
    )
    .map((field) => FIELD_LABELS[field]);
}

function ProfessorForm({
  profile,
  config,
  onCancel,
  onSaved,
}: {
  profile?: ProfessorProfileView;
  config: ProfessorLibraryConfigResponse;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const initialForm = useMemo(() => formFromProfile(profile), [profile]);
  const [form, setForm] = useState<ProfessorFormState>(initialForm);
  const [baseline, setBaseline] = useState<ProfessorFormState>(initialForm);
  const [currentRevision, setCurrentRevision] = useState(
    profile?.profileRevision ?? null,
  );
  const [attempted, setAttempted] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(
    null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{
    latest: ProfessorProfileView | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const allowNavigation = useRef(false);
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const createProfile = useCreateProfessorProfile({
    mutation: { retry: false },
  });
  const updateProfile = useUpdateProfessorProfile({
    mutation: { retry: false },
  });
  const { toast } = useToast();
  const dirty = serialized(form) !== serialized(baseline);
  const saving = createProfile.isPending || updateProfile.isPending;
  const errors = validateForm(form);
  const visibleErrors = attempted ? errors : {};
  const hasErrors = Object.keys(errors).length > 0;
  const draft = useMemo(
    () => draftCoverage(form, config.taxonomyTerms, config.matchDimensions),
    [config.matchDimensions, config.taxonomyTerms, form],
  );

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      if (allowNavigation.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: MouseEvent) => {
      if (
        allowNavigation.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target = event.target;
      const anchor =
        target instanceof Element ? target.closest("a[href]") : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.target ||
        anchor.download
      )
        return;
      const next = new URL(anchor.href, window.location.href);
      if (next.origin !== window.location.origin) return;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const destination = `${next.pathname}${next.search}${next.hash}`;
      if (destination === current) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingNavigation(destination);
      setDiscardOpen(true);
    };
    document.addEventListener("click", handler, true);
    return () => document.removeEventListener("click", handler, true);
  }, [dirty]);

  const updateField = <K extends keyof ProfessorFormState>(
    key: K,
    value: ProfessorFormState[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
    setSaveError(null);
  };

  const requestCancel = () => {
    setPendingNavigation(null);
    if (dirty) setDiscardOpen(true);
    else onCancel();
  };

  const confirmDiscard = () => {
    allowNavigation.current = true;
    const destination = pendingNavigation;
    setDiscardOpen(false);
    if (destination) navigate(destination);
    else onCancel();
  };

  const refreshAfterConflict = async () => {
    if (!profile) return;
    setConflict({ latest: null, loading: true, error: null });
    try {
      const response = await getProfessorProfile(profile.id);
      setConflict({ latest: response.profile, loading: false, error: null });
    } catch (error) {
      setConflict({
        latest: null,
        loading: false,
        error: userSafeErrorMessage(
          error,
          "The latest profile could not be loaded.",
        ),
      });
    }
  };

  const loadLatest = () => {
    const latest = conflict?.latest;
    if (!latest || !profile) return;
    const latestForm = formFromProfile(latest);
    setForm(latestForm);
    setBaseline(latestForm);
    setCurrentRevision(latest.profileRevision);
    setAttempted(false);
    setSaveError(null);
    setConflict(null);
    queryClient.setQueryData(getGetProfessorProfileQueryKey(profile.id), {
      profile: latest,
      writesEnabled: config.writesEnabled,
    });
    void queryClient.invalidateQueries({
      queryKey: getListProfessorProfilesQueryKey(),
    });
  };

  const handleSaveError = (error: unknown) => {
    if (apiErrorCode(error) === "PROFESSOR_PROFILE_REVISION_CONFLICT") {
      setSaveError(null);
      setConflict({ latest: null, loading: false, error: null });
      void refreshAfterConflict();
      return;
    }
    const message = userSafeErrorMessage(
      error,
      "Professor profile could not be saved.",
    );
    setSaveError(message);
    toast({
      title: "Save failed",
      description: message,
      variant: "destructive",
    });
  };

  const handleSubmit = () => {
    setAttempted(true);
    setSaveError(null);
    if (!config.writesEnabled || hasErrors || conflict) {
      const firstError = Object.keys(errors)[0] as
        | keyof ProfessorFormState
        | undefined;
      if (firstError) {
        requestAnimationFrame(() =>
          document
            .getElementById(FIELD_IDS[firstError] ?? `professor-${firstError}`)
            ?.focus(),
        );
      }
      return;
    }

    const onSuccess = async (response: { profile: ProfessorProfileView }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: getListProfessorProfilesQueryKey(),
        }),
        queryClient.invalidateQueries({
          queryKey: getGetProfessorProfileQueryKey(response.profile.id),
        }),
      ]);
      const message = profile
        ? `${response.profile.fullName} was updated.`
        : `${response.profile.fullName} was added to the Professor Library.`;
      toast({
        title: profile
          ? "Professor profile updated"
          : "Professor profile created",
      });
      onSaved(message);
    };

    const data = createPayload(form);
    if (profile && currentRevision !== null) {
      const update: UpdateProfessorProfileBody = {
        ...data,
        expectedRevision: currentRevision,
      };
      updateProfile.mutate(
        { id: profile.id, data: update },
        { onSuccess, onError: handleSaveError },
      );
    } else {
      createProfile.mutate({ data }, { onSuccess, onError: handleSaveError });
    }
  };

  const latestChanges = conflict?.latest
    ? changedFieldLabels(baseline, formFromProfile(conflict.latest))
    : [];
  const disabled = !config.writesEnabled || saving || Boolean(conflict);

  return (
    <div className="space-y-4" data-testid="professor-form">
      <Card className="border-border overflow-hidden">
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b bg-white p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
            <div className="min-w-0">
              <p className="label-section">Professor Library</p>
              <h2 className="mt-1 text-xl font-semibold">
                {profile ? `Edit ${profile.fullName}` : "Add professor profile"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Matching information supports deterministic suggestions. Saving
                never selects, approves, assigns, or contacts a professor.
              </p>
              {profile ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Revision {currentRevision} · last updated{" "}
                  {formatUpdatedAt(profile.updatedAt)}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={requestCancel}
              aria-label="Close professor editor"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <div className="space-y-4 bg-gray-50/60 p-3 sm:p-5">
            {!config.writesEnabled ? (
              <Alert className="border-amber-200 bg-amber-50 text-amber-900">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Editing disabled</AlertTitle>
                <AlertDescription>
                  The server has Professor Library writes disabled in this
                  environment.
                </AlertDescription>
              </Alert>
            ) : null}

            {conflict ? (
              <Alert variant="destructive" data-testid="professor-conflict">
                <CircleAlert className="h-4 w-4" />
                <AlertTitle>Profile changed elsewhere</AlertTitle>
                <AlertDescription>
                  <p>
                    Your edits were not saved or overwritten. Review the newest
                    revision before editing again.
                  </p>
                  {conflict.loading ? (
                    <p className="mt-2 flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading the latest revision…
                    </p>
                  ) : conflict.error ? (
                    <div className="mt-3">
                      <p>{conflict.error}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => void refreshAfterConflict()}
                        data-testid="review-latest-professor"
                      >
                        <RefreshCw className="mr-2 h-3.5 w-3.5" />
                        Try again
                      </Button>
                    </div>
                  ) : conflict.latest ? (
                    <div className="mt-3 space-y-2">
                      <p>
                        Latest revision {conflict.latest.profileRevision}{" "}
                        changed:{" "}
                        {latestChanges.length
                          ? latestChanges.join(", ")
                          : "profile metadata"}
                        .
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={loadLatest}
                        data-testid="professor-review-latest"
                      >
                        Load latest and discard my draft
                      </Button>
                    </div>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            {saveError ? (
              <Alert variant="destructive" data-testid="professor-editor-error">
                <CircleAlert className="h-4 w-4" />
                <AlertTitle>Profile was not saved</AlertTitle>
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            ) : null}

            <CoverageSummary
              coverage={draft.coverage}
              missingDimensions={draft.missingDimensions}
              dimensions={config.matchDimensions}
              threshold={config.lowCoverageWarningThreshold}
              testId="professor-coverage"
            />

            <EditorSection
              title="Identity and lifecycle"
              description="Required identity fields and the existing reversible matching status. Inactive profiles remain in the library."
              testId="professor-section-identity"
            >
              <div className="grid gap-4 md:grid-cols-3">
                <TextField
                  id="professor-full-name"
                  label="Full name"
                  value={form.fullName}
                  onChange={(value) => updateField("fullName", value)}
                  error={visibleErrors.fullName}
                  disabled={disabled}
                  required
                />
                <TextField
                  id="professor-title"
                  label="Academic title"
                  value={form.academicTitle}
                  onChange={(value) => updateField("academicTitle", value)}
                  error={visibleErrors.academicTitle}
                  disabled={disabled}
                  required
                />
                <TextField
                  id="professor-department"
                  label="Department"
                  value={form.department}
                  onChange={(value) => updateField("department", value)}
                  error={visibleErrors.department}
                  disabled={disabled}
                  required
                />
              </div>
              <div className="mt-4 max-w-md">
                <Label
                  htmlFor="professor-status"
                  className="flex items-center justify-between gap-3"
                >
                  <span>Profile status</span>
                  <RequiredMarker required />
                </Label>
                <Select
                  value={form.status}
                  onValueChange={(value) =>
                    updateField("status", value as ProfileStatus)
                  }
                  disabled={disabled}
                >
                  <SelectTrigger
                    id="professor-status"
                    data-testid="professor-editor-status"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">
                      Active · included in future matching
                    </SelectItem>
                    <SelectItem value="inactive">
                      Inactive · retained, excluded from matching
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </EditorSection>

            <EditorSection
              title="Matching information"
              description="Choose recognized topics and regions from the controlled taxonomy. Each group maps directly to deterministic Professor Fit coverage."
              testId="professor-section-matching"
            >
              <div className="space-y-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <TaxonomyPicker
                    field="expertiseTags"
                    label="Core expertise"
                    description="Primary subjects on which this professor has recognized expertise."
                    values={form.expertiseTags}
                    terms={config.taxonomyTerms}
                    onChange={(value) => updateField("expertiseTags", value)}
                    error={visibleErrors.expertiseTags}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="researchInterests"
                    label="Research interests"
                    description="Recognized topics supported by current research."
                    values={form.researchInterests}
                    terms={config.taxonomyTerms}
                    onChange={(value) =>
                      updateField("researchInterests", value)
                    }
                    error={visibleErrors.researchInterests}
                    disabled={disabled}
                  />
                  <TextListField
                    field="coursesTaught"
                    label="Courses taught"
                    description="Course names provide teaching context; they are not constrained to taxonomy labels."
                    value={form.coursesTaught}
                    onChange={(value) => updateField("coursesTaught", value)}
                    error={visibleErrors.coursesTaught}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="professionalExperienceTags"
                    label="Professional experience"
                    description="Recognized subjects supported by professional practice."
                    values={form.professionalExperienceTags}
                    terms={config.taxonomyTerms}
                    onChange={(value) =>
                      updateField("professionalExperienceTags", value)
                    }
                    error={visibleErrors.professionalExperienceTags}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="academicExperienceTags"
                    label="Academic experience"
                    description="Recognized subjects supported by academic work."
                    values={form.academicExperienceTags}
                    terms={config.taxonomyTerms}
                    onChange={(value) =>
                      updateField("academicExperienceTags", value)
                    }
                    error={visibleErrors.academicExperienceTags}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="industries"
                    label="Industries"
                    description="Industry and sector concepts represented in the controlled taxonomy."
                    values={form.industries}
                    terms={config.taxonomyTerms}
                    onChange={(value) => updateField("industries", value)}
                    error={visibleErrors.industries}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="topicInterests"
                    label="Topic interests"
                    description="Recognized subjects the professor is interested in addressing."
                    values={form.topicInterests}
                    terms={config.taxonomyTerms}
                    onChange={(value) => updateField("topicInterests", value)}
                    error={visibleErrors.topicInterests}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="contactableTopics"
                    label="Contactable topics"
                    description="Recognized subjects for which an editor may consider this professor. This does not grant approval or send outreach."
                    values={form.contactableTopics}
                    terms={config.taxonomyTerms}
                    onChange={(value) =>
                      updateField("contactableTopics", value)
                    }
                    error={visibleErrors.contactableTopics}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="publicationTopicTags"
                    label="Past-publication topics"
                    description="Recognized topics evidenced by past publications."
                    values={form.publicationTopicTags}
                    terms={config.taxonomyTerms}
                    onChange={(value) =>
                      updateField("publicationTopicTags", value)
                    }
                    error={visibleErrors.publicationTopicTags}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="recurringThemes"
                    label="Recurring themes"
                    description="Recognized themes that recur in the professor’s work."
                    values={form.recurringThemes}
                    terms={config.taxonomyTerms}
                    onChange={(value) => updateField("recurringThemes", value)}
                    error={visibleErrors.recurringThemes}
                    disabled={disabled}
                  />
                  <TaxonomyPicker
                    field="regions"
                    label="Regions"
                    description="Geographies covered by the controlled taxonomy."
                    values={form.regions}
                    terms={config.taxonomyTerms}
                    onChange={(value) => updateField("regions", value)}
                    error={visibleErrors.regions}
                    disabled={disabled}
                  />
                  <TextListField
                    field="affiliations"
                    label="Affiliations"
                    description="Approved institutions and organizations, one per line."
                    value={form.affiliations}
                    onChange={(value) => updateField("affiliations", value)}
                    error={visibleErrors.affiliations}
                    disabled={disabled}
                  />
                  <TextListField
                    field="publications"
                    label="Publications"
                    description="Publication titles or citations; use the topic field above for matching."
                    value={form.publications}
                    onChange={(value) => updateField("publications", value)}
                    error={visibleErrors.publications}
                    disabled={disabled}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Controlled taxonomy {config.taxonomyVersion} · coverage
                  calculation {config.coverageCalculationVersion}
                </p>
              </div>
            </EditorSection>

            <EditorSection
              title="Hard exclusions and cautions"
              description="Hard exclusions prevent deterministic matching. Affiliation concerns remain visible warnings for editors."
              testId="professor-section-exclusions"
              tone="danger"
            >
              <div className="mb-4 flex gap-2 rounded-md border border-red-200 bg-white p-3 text-sm text-red-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Restricted topics, do-not-contact topics, and exact
                  institutional conflicts are hard exclusions. No outreach is
                  triggered here.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <TaxonomyPicker
                  field="restrictedTopics"
                  label="Restricted topics"
                  description="Recognized topics that must prevent a match."
                  values={form.restrictedTopics}
                  terms={config.taxonomyTerms}
                  onChange={(value) => updateField("restrictedTopics", value)}
                  error={visibleErrors.restrictedTopics}
                  disabled={disabled}
                  hardExclusion
                />
                <TaxonomyPicker
                  field="doNotContactTopics"
                  label="Do-not-contact topics"
                  description="Recognized topics for which this professor must not be suggested."
                  values={form.doNotContactTopics}
                  terms={config.taxonomyTerms}
                  onChange={(value) => updateField("doNotContactTopics", value)}
                  error={visibleErrors.doNotContactTopics}
                  disabled={disabled}
                  hardExclusion
                />
                <TextListField
                  field="institutionalConflicts"
                  label="Hard institutional conflicts"
                  description="Exact institution, publisher, domain, or entity names that must prevent a match."
                  value={form.institutionalConflicts}
                  onChange={(value) =>
                    updateField("institutionalConflicts", value)
                  }
                  error={visibleErrors.institutionalConflicts}
                  disabled={disabled}
                />
                <TextListField
                  field="affiliationConcerns"
                  label="Affiliation concerns"
                  description="Soft concerns shown to editors as warnings; these do not automatically exclude a match."
                  value={form.affiliationConcerns}
                  onChange={(value) =>
                    updateField("affiliationConcerns", value)
                  }
                  error={visibleErrors.affiliationConcerns}
                  disabled={disabled}
                />
              </div>
            </EditorSection>

            <EditorSection
              title="Approved editorial context"
              description="Optional internal context for editors. These narrative fields do not alter frozen Story Opportunities or RGI relevance."
              testId="professor-section-context"
            >
              <div className="grid gap-4 md:grid-cols-2">
                <LongTextField
                  field="professionalBackground"
                  label="Professional background"
                  description="Concise internal summary of relevant professional experience."
                  value={form.professionalBackground}
                  onChange={(value) =>
                    updateField("professionalBackground", value)
                  }
                  error={visibleErrors.professionalBackground}
                  disabled={disabled}
                />
                <LongTextField
                  field="approvedBio"
                  label="Approved bio"
                  description="Approved editorial biography; this interface does not publish or send it."
                  value={form.approvedBio}
                  onChange={(value) => updateField("approvedBio", value)}
                  error={visibleErrors.approvedBio}
                  disabled={disabled}
                />
              </div>
            </EditorSection>
          </div>

          <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 border-t bg-white p-4 sm:flex-row sm:items-center sm:justify-end">
            {dirty ? (
              <span className="mr-auto text-xs font-medium text-amber-700">
                Unsaved changes
              </span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={requestCancel}
              disabled={saving}
              data-testid="btn-cancel-professor"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={!config.writesEnabled || saving || Boolean(conflict)}
              data-testid="btn-save-professor"
            >
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-2 h-4 w-4" />
              )}
              {saving ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <AlertDialog
        open={discardOpen}
        onOpenChange={(open) => {
          setDiscardOpen(open);
          if (!open) setPendingNavigation(null);
        }}
      >
        <AlertDialogContent data-testid="professor-unsaved-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Your edits have not been saved. Continue only if you want to
              discard them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDiscard}>
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function profileSearchText(profile: ProfessorProfileView): string {
  return [
    profile.fullName,
    profile.academicTitle,
    profile.department,
    ...profile.coursesTaught,
    ...profile.expertiseTags,
    ...profile.researchInterests,
    ...profile.professionalExperienceTags,
    ...profile.academicExperienceTags,
    ...profile.industries,
    ...profile.topicInterests,
    ...profile.regions,
    ...profile.affiliations,
    ...profile.publications,
    ...profile.publicationTopicTags,
    ...profile.recurringThemes,
    ...profile.contactableTopics,
    profile.professionalBackground,
    profile.approvedBio,
  ]
    .join(" ")
    .toLowerCase();
}

export default function Professors() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | ProfileStatus>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const list = useListProfessorProfiles(
    status === "all" ? undefined : { status },
  );
  const config = useGetProfessorLibraryConfig();
  const detail = useGetProfessorProfile(editingId ?? "", {
    query: {
      enabled: Boolean(editingId),
      queryKey: getGetProfessorProfileQueryKey(editingId ?? ""),
    },
  });
  const profiles = asArray<ProfessorProfileView>(list.data?.items);
  const writesEnabled = config.data?.writesEnabled === true;
  const query = search.trim().toLowerCase();
  const filtered = query
    ? profiles.filter((profile) => profileSearchText(profile).includes(query))
    : profiles;
  const editorOpen = adding || Boolean(editingId);

  const closeEditor = () => {
    setAdding(false);
    setEditingId(null);
  };

  const startAdd = () => {
    setSuccessMessage(null);
    setEditingId(null);
    setAdding(true);
  };

  const startEdit = (id: string) => {
    setSuccessMessage(null);
    setAdding(false);
    setEditingId(id);
  };

  const onSaved = (message: string) => {
    setSuccessMessage(message);
    closeEditor();
  };

  if (editorOpen) {
    return (
      <div className="space-y-4" data-testid="professor-library-page">
        {config.isLoading || (editingId && detail.isLoading) ? (
          <div className="space-y-3" data-testid="professor-detail-loading">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : config.isError || (editingId && detail.isError) || !config.data ? (
          <div
            className="rounded-lg border border-destructive/20 bg-destructive/5 py-12 text-center"
            data-testid="professor-detail-error"
          >
            <p className="font-medium text-destructive">
              Professor profile failed to load
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your library was not changed.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <Button type="button" variant="outline" onClick={closeEditor}>
                Back to library
              </Button>
              <Button
                type="button"
                onClick={() => {
                  void config.refetch();
                  if (editingId) void detail.refetch();
                }}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : editingId && !detail.data?.profile ? (
          <div
            className="rounded-lg border border-border bg-white py-12 text-center"
            data-testid="professor-detail-missing"
          >
            <p className="font-medium">Professor profile not found</p>
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={closeEditor}
            >
              Back to library
            </Button>
          </div>
        ) : (
          <ProfessorForm
            key={
              editingId && detail.data?.profile
                ? `${detail.data.profile.id}:${detail.data.profile.profileRevision}`
                : "new"
            }
            profile={editingId ? detail.data?.profile : undefined}
            config={config.data}
            onCancel={closeEditor}
            onSaved={onSaved}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="professor-library-page">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl tracking-tight text-foreground">
            Professor Library
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Maintain the faculty expertise profiles used by deterministic
            Professor Fit. Suggestions remain separate from editorial selection
            and approval.
          </p>
        </div>
        <Button
          type="button"
          onClick={startAdd}
          disabled={!writesEnabled}
          className="w-full sm:w-auto"
          data-testid="btn-add-professor"
        >
          <Plus className="mr-2 h-4 w-4" />
          Add professor
        </Button>
      </div>

      {!writesEnabled && !config.isLoading && !config.isError ? (
        <Alert
          className="border-amber-200 bg-amber-50 text-amber-900"
          data-testid="professor-writes-disabled"
        >
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Professor Library is read-only</AlertTitle>
          <AlertDescription>
            The server has editing disabled in this environment.
          </AlertDescription>
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert
          className="border-emerald-200 bg-emerald-50 text-emerald-900"
          data-testid="professor-save-success"
        >
          <Check className="h-4 w-4" />
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, expertise, teaching, industries, topics, or regions"
                aria-label="Search professor profiles"
                className="pl-9"
                data-testid="professor-search"
              />
            </div>
            <Select
              value={status}
              onValueChange={(value) =>
                setStatus(value as "all" | ProfileStatus)
              }
            >
              <SelectTrigger
                className="w-full md:w-60"
                aria-label="Filter professor profiles by status"
                data-testid="professor-status-filter"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">
                  Active · included in matching
                </SelectItem>
                <SelectItem value="inactive">
                  Inactive · excluded from matching
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!list.isLoading && !list.isError ? (
            <p
              className="mt-3 text-xs text-muted-foreground"
              data-testid="professor-result-count"
            >
              Showing {filtered.length} of {profiles.length}{" "}
              {profiles.length === 1 ? "profile" : "profiles"}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {list.isLoading || config.isLoading ? (
        <div className="space-y-3" data-testid="professor-list-loading">
          {[...Array(4)].map((_, index) => (
            <Skeleton key={index} className="h-36 w-full" />
          ))}
        </div>
      ) : list.isError || config.isError || !config.data ? (
        <div
          className="rounded-lg border border-destructive/20 bg-destructive/5 py-12 text-center"
          data-testid="professor-list-error"
        >
          <p className="font-medium text-destructive">
            Professor profiles failed to load
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Retry after the database is available.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-4"
            onClick={() => {
              void list.refetch();
              void config.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : profiles.length === 0 && status === "all" ? (
        <div
          className="rounded-lg border border-dashed border-border bg-white px-4 py-16 text-center"
          data-testid="professor-library-empty"
        >
          <GraduationCap className="mx-auto h-10 w-10 text-muted-foreground/60" />
          <p className="mt-3 font-medium">No professor profiles yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Add the first profile to make faculty expertise available to
            deterministic Professor Fit.
          </p>
          {writesEnabled ? (
            <Button type="button" className="mt-4" onClick={startAdd}>
              <Plus className="mr-2 h-4 w-4" />
              Add professor
            </Button>
          ) : null}
        </div>
      ) : filtered.length === 0 ? (
        <div
          className="rounded-lg border border-border bg-white px-4 py-12 text-center"
          data-testid="professor-filter-empty"
        >
          <p className="font-medium">No profiles match these filters</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Try a different name, expertise term, or status.
          </p>
          <Button
            type="button"
            variant="ghost"
            className="mt-3"
            onClick={() => {
              setSearch("");
              setStatus("all");
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : (
        <div
          className="grid min-w-0 gap-3 xl:grid-cols-2"
          data-testid="professor-profile-list"
        >
          {filtered.map((profile) => (
            <Card
              key={profile.id}
              className="min-w-0 overflow-hidden"
              data-testid={`professor-card-${profile.id}`}
            >
              <CardContent className="flex h-full min-w-0 flex-col gap-4 p-4 sm:p-5">
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h2 className="min-w-0 break-words font-semibold text-foreground">
                        {profile.fullName}
                      </h2>
                      <Badge
                        variant="outline"
                        className={statusBadgeClass(profile.status)}
                      >
                        {statusLabel(profile.status)}
                      </Badge>
                    </div>
                    <p className="mt-1 break-words text-sm text-muted-foreground">
                      {profile.academicTitle} · {profile.department}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => startEdit(profile.id)}
                    disabled={!writesEnabled}
                    className="shrink-0"
                    data-testid={`edit-professor-${profile.id}`}
                  >
                    <Pencil className="mr-2 h-3.5 w-3.5" />
                    Edit
                  </Button>
                </div>

                <div className="grid min-w-0 gap-2 text-xs sm:grid-cols-2">
                  <p className="min-w-0 text-muted-foreground">
                    Expertise:{" "}
                    <span className="break-words text-foreground">
                      {tagPreview(profile.expertiseTags)}
                    </span>
                  </p>
                  <p className="min-w-0 text-muted-foreground">
                    Contactable:{" "}
                    <span className="break-words text-foreground">
                      {tagPreview(profile.contactableTopics)}
                    </span>
                  </p>
                </div>

                <div className="mt-auto">
                  <CoverageSummary
                    coverage={profile.profileCoverage}
                    missingDimensions={profile.missingDimensions}
                    dimensions={config.data.matchDimensions}
                    threshold={config.data.lowCoverageWarningThreshold}
                    testId={`professor-coverage-${profile.id}`}
                  />
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Profile revision {profile.profileRevision} · updated{" "}
                    {formatUpdatedAt(profile.updatedAt)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
