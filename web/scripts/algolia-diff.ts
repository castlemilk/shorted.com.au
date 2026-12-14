import { createHash } from 'crypto';

export interface HashableRecord {
  objectID: string;
  _sync_hash?: string;
}

export type HashedRecord<T extends HashableRecord> = Omit<T, '_sync_hash'> & {
  _sync_hash: string;
};

export interface DiffOptions {
  /** Force every desired record into `toUpdate`/`toAdd` regardless of matching hash. */
  forceFull?: boolean;
  /** Maximum fraction of existing records allowed to be deleted in one run (default 0.2). */
  maxDeleteRatio?: number;
  /** Minimum existing index size before `maxDeleteRatio` guard applies (default 100). */
  minIndexSizeForDeleteGuard?: number;
  /** Explicitly allow deleting more than `maxDeleteRatio` of existing records. */
  allowMassDelete?: boolean;
}

export interface RecordDiff<T extends HashableRecord> {
  toAdd: Array<HashedRecord<T>>;
  toUpdate: Array<HashedRecord<T>>;
  toUpsert: Array<HashedRecord<T>>;
  toDelete: string[];
  unchangedCount: number;
}

export interface ManagedSynonym {
  objectID: string;
  type: 'synonym' | 'oneWaySynonym' | string;
  synonyms?: string[];
  input?: string;
}

/** Deterministic canonical JSON stringification (sorted keys, -0 normalized to 0). */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/** Compute a deterministic 32-hex-char SHA-256 hash of a record (excluding `_sync_hash`). */
export function computeRecordHash(record: HashableRecord): string {
  const withoutHash: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === '_sync_hash') continue;
    withoutHash[key] = value;
  }
  return createHash('sha256')
    .update(canonicalJson(withoutHash))
    .digest('hex')
    .slice(0, 32);
}

export function attachSyncHash<T extends HashableRecord>(record: T): HashedRecord<T> {
  const hash = computeRecordHash(record);
  const copy = { ...record };
  delete copy._sync_hash;
  return {
    ...(copy as Omit<T, '_sync_hash'>),
    _sync_hash: hash,
  };
}

/**
 * Compute minimal add/update/delete operations between desired DB records and
 * existing Algolia index `{ objectID -> _sync_hash }`.
 */
export function diffRecords<T extends HashableRecord>(
  desiredRecords: readonly T[],
  existingHashes: ReadonlyMap<string, string | undefined>,
  options: DiffOptions = {},
): RecordDiff<T> {
  const {
    forceFull = false,
    maxDeleteRatio = 0.2,
    minIndexSizeForDeleteGuard = 100,
    allowMassDelete = false,
  } = options;

  const toAdd: Array<HashedRecord<T>> = [];
  const toUpdate: Array<HashedRecord<T>> = [];
  let unchangedCount = 0;

  const desiredIds = new Set<string>();

  for (const raw of desiredRecords) {
    const hashed = attachSyncHash(raw);
    desiredIds.add(hashed.objectID);

    if (!existingHashes.has(hashed.objectID)) {
      toAdd.push(hashed);
    } else if (forceFull || existingHashes.get(hashed.objectID) !== hashed._sync_hash) {
      toUpdate.push(hashed);
    } else {
      unchangedCount += 1;
    }
  }

  const toDelete: string[] = [];
  for (const existingId of existingHashes.keys()) {
    if (!desiredIds.has(existingId)) {
      toDelete.push(existingId);
    }
  }
  toDelete.sort();

  if (
    !allowMassDelete &&
    existingHashes.size >= minIndexSizeForDeleteGuard &&
    toDelete.length / existingHashes.size > maxDeleteRatio
  ) {
    const pct = ((toDelete.length / existingHashes.size) * 100).toFixed(1);
    const limitPct = (maxDeleteRatio * 100).toFixed(0);
    throw new Error(
      `Refusing to delete ${toDelete.length}/${existingHashes.size} Algolia records (${pct}% > ${limitPct}% safety threshold). ` +
        'Set ALGOLIA_ALLOW_MASS_DELETE=1 if this mass deletion is intentional.',
    );
  }

  return {
    toAdd,
    toUpdate,
    toUpsert: [...toAdd, ...toUpdate],
    toDelete,
    unchangedCount,
  };
}

/**
 * Algolia's `getSettings` omits keys whose values equal the engine defaults.
 * Comparing against these defaults prevents false-positive `setSettings` calls.
 */
const ALGOLIA_SETTING_DEFAULTS: Record<string, unknown> = {
  typoTolerance: true,
  minWordSizefor1Typo: 4,
  minWordSizefor2Typos: 8,
  removeStopWords: false,
  enableRules: true,
  advancedSyntax: false,
  exactOnSingleWordQuery: 'attribute',
  alternativesAsExact: ['ignorePlurals', 'singleWordSynonym'],
  ranking: [
    'typo',
    'geo',
    'words',
    'filters',
    'proximity',
    'attribute',
    'exact',
    'custom',
  ],
};

function normalizeSearchableEntry(entry: string): string {
  const compact = entry.trim().replace(/\s*,\s*/g, ',');
  // Normalize both `unordered(a,b)` and `unordered(a),unordered(b)` to the same form
  const parts = compact.split(',');
  if (parts.length > 1 && parts.every((p) => /^unordered\([^()]+\)$/.test(p))) {
    const inner = parts.map((p) => p.slice('unordered('.length, -1));
    return `unordered(${inner.join(',')})`;
  }
  return compact;
}

function normalizeSettingValue(key: string, value: unknown): unknown {
  if (value === undefined && key in ALGOLIA_SETTING_DEFAULTS) {
    return ALGOLIA_SETTING_DEFAULTS[key];
  }
  if (key === 'typoTolerance') {
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  if (key === 'searchableAttributes' && Array.isArray(value)) {
    return value.map((entry) =>
      typeof entry === 'string' ? normalizeSearchableEntry(entry) : entry,
    );
  }
  if (key === 'attributesForFaceting' && Array.isArray(value)) {
    return value.map((entry) =>
      typeof entry === 'string' ? entry.trim().replace(/\s+/g, '') : entry,
    );
  }
  return value;
}

/** Returns the list of managed setting keys that differ between `current` and `desired`. */
export function diffSettingsKeys(
  current: Record<string, unknown> | null | undefined,
  desired: Record<string, unknown>,
): string[] {
  if (!current) return Object.keys(desired);
  const changed: string[] = [];
  for (const key of Object.keys(desired)) {
    const curNorm = normalizeSettingValue(key, current[key]);
    const desNorm = normalizeSettingValue(key, desired[key]);
    if (canonicalJson(curNorm) !== canonicalJson(desNorm)) {
      changed.push(key);
    }
  }
  return changed;
}

/** True when any key defined in `desired` differs from `current` (or `current` is absent). */
export function settingsDiffer(
  current: Record<string, unknown> | null | undefined,
  desired: Record<string, unknown>,
): boolean {
  return diffSettingsKeys(current, desired).length > 0;
}

function normalizeSynonym(syn: ManagedSynonym): Record<string, unknown> {
  return {
    objectID: syn.objectID,
    type: syn.type,
    ...(syn.input !== undefined ? { input: syn.input } : {}),
    ...(syn.synonyms !== undefined ? { synonyms: syn.synonyms } : {}),
  };
}

/** True when the managed synonym set differs in count, IDs, or definition. */
export function synonymsDiffer(
  current: readonly ManagedSynonym[] | null | undefined,
  desired: readonly ManagedSynonym[],
): boolean {
  if (!current) return true;
  if (current.length !== desired.length) return true;

  const currentSorted = [...current]
    .map(normalizeSynonym)
    .sort((a, b) => String(a.objectID).localeCompare(String(b.objectID)));
  const desiredSorted = [...desired]
    .map(normalizeSynonym)
    .sort((a, b) => String(a.objectID).localeCompare(String(b.objectID)));

  return canonicalJson(currentSorted) !== canonicalJson(desiredSorted);
}

/** Recognizes Algolia 404 "Index does not exist" errors during initial bootstrap. */
export function isIndexNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { status?: unknown; message?: unknown };
  if (candidate.status === 404) return true;
  if (typeof candidate.message === 'string' && /does not exist/i.test(candidate.message)) {
    return true;
  }
  return false;
}
