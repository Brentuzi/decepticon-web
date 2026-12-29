import type { EngagementType, RoEDocument, ScopeEntry } from "./types.js";

const VALID_ENGAGEMENT_TYPES = new Set<EngagementType>([
  "external",
  "internal",
  "hybrid",
  "assumed-breach",
  "physical",
]);

const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export function normalizeSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

export function isValidSlug(slug: string): boolean {
  return SLUG_REGEX.test(slug);
}

/**
 * Extracts enforced machine targets from a plan/roe.json object,
 * matching @decepticon/streaming `machineScopeTargets`.
 */
export function machineScopeTargets(roe: unknown): string[] {
  if (typeof roe !== "object" || roe === null || !("machine_enforcement" in roe)) {
    return [];
  }
  const block = (roe as Record<string, unknown>).machine_enforcement;
  if (typeof block !== "object" || block === null || !("in_scope" in block)) {
    return [];
  }
  const list = (block as Record<string, unknown>).in_scope;
  if (!Array.isArray(list)) return [];

  return list.flatMap((entry: unknown) => {
    const target =
      typeof entry === "string"
        ? entry
        : typeof entry === "object" && entry !== null && "target" in entry
          ? (entry as Record<string, unknown>).target
          : undefined;
    return typeof target === "string" && target.trim() ? [target.trim()] : [];
  });
}

export interface RoeValidationResult {
  valid: boolean;
  errors: string[];
  targets: string[];
}

/**
 * Validates a Decepticon canonical RoE document according to docs/roe-provisioning.md.
 */
export function validateRoeDocument(doc: unknown): RoeValidationResult {
  const errors: string[] = [];
  if (typeof doc !== "object" || doc === null) {
    return { valid: false, errors: ["RoE document must be a JSON object."], targets: [] };
  }

  const r = doc as Record<string, unknown>;

  const requiredStrings = [
    "engagement_name",
    "client",
    "start_date",
    "end_date",
    "engagement_type",
    "testing_window",
    "authorization_reference",
  ] as const;

  for (const field of requiredStrings) {
    if (typeof r[field] !== "string" || !r[field].trim()) {
      errors.push(`Field "${field}" is required and must be a non-empty string.`);
    }
  }

  if (
    typeof r.engagement_name === "string" &&
    r.engagement_name.trim() &&
    !isValidSlug(r.engagement_name.trim())
  ) {
    errors.push(
      `Field "engagement_name" must be a lowercase slug (letters, digits, hyphens, underscores).`,
    );
  }

  if (
    typeof r.engagement_type === "string" &&
    !VALID_ENGAGEMENT_TYPES.has(r.engagement_type as EngagementType)
  ) {
    errors.push(
      `Field "engagement_type" must be one of: external, internal, hybrid, assumed-breach, physical.`,
    );
  }

  if (!Array.isArray(r.in_scope) || r.in_scope.length === 0) {
    errors.push(`Field "in_scope" must contain at least one target entry.`);
  } else {
    r.in_scope.forEach((item: unknown, idx: number) => {
      if (typeof item !== "object" || item === null) {
        errors.push(`in_scope[${idx}] must be an object with "target" and "type".`);
        return;
      }
      const entry = item as Record<string, unknown>;
      if (typeof entry.target !== "string" || !entry.target.trim()) {
        errors.push(`in_scope[${idx}].target must be a non-empty string.`);
      }
      if (typeof entry.type !== "string" || !entry.type.trim()) {
        errors.push(`in_scope[${idx}].type must be a non-empty string.`);
      }
    });
  }

  if (r.out_of_scope !== undefined && !Array.isArray(r.out_of_scope)) {
    errors.push(`Field "out_of_scope" must be an array.`);
  }

  const targets = machineScopeTargets(doc);
  if (targets.length === 0) {
    errors.push(
      `Field "machine_enforcement.in_scope" must contain at least one enforced target for Red execution.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    targets,
  };
}

export function buildCanonicalRoe(params: {
  engagementName: string;
  client: string;
  startDate: string;
  endDate: string;
  engagementType: EngagementType;
  testingWindow: string;
  authorizationReference: string;
  inScope: ScopeEntry[];
  outOfScope?: ScopeEntry[];
}): RoEDocument {
  const slug = normalizeSlug(params.engagementName);
  const cleanInScope = params.inScope
    .map((e) => ({
      target: e.target.trim(),
      type: (e.type || "host").trim(),
      ...(e.notes?.trim() ? { notes: e.notes.trim() } : {}),
    }))
    .filter((e) => e.target.length > 0);

  const cleanOutScope = (params.outOfScope ?? [])
    .map((e) => ({
      target: e.target.trim(),
      type: (e.type || "host").trim(),
      ...(e.notes?.trim() ? { notes: e.notes.trim() } : {}),
    }))
    .filter((e) => e.target.length > 0);

  const machineInScope = Array.from(new Set(cleanInScope.map((e) => e.target)));
  const machineOutScope = Array.from(new Set(cleanOutScope.map((e) => e.target)));

  return {
    engagement_name: slug,
    client: params.client.trim(),
    start_date: params.startDate.trim(),
    end_date: params.endDate.trim(),
    engagement_type: params.engagementType,
    testing_window: params.testingWindow.trim(),
    in_scope: cleanInScope,
    out_of_scope: cleanOutScope,
    authorization_reference: params.authorizationReference.trim(),
    machine_enforcement: {
      in_scope: machineInScope,
      ...(machineOutScope.length > 0 ? { out_of_scope: machineOutScope } : {}),
    },
  };
}
