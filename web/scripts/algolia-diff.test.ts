/**
 * @jest-environment node
 */
import {
  attachSyncHash,
  computeRecordHash,
  diffRecords,
  diffSettingsKeys,
  isIndexNotFoundError,
  settingsDiffer,
  synonymsDiffer,
} from './algolia-diff';

interface SampleStock {
  objectID: string;
  stock_code: string;
  company_name: string;
  percentage_shorted: number;
  tags: string[];
  _sync_hash?: string;
  [key: string]: unknown;
}

const makeStock = (code: string, pct = 1.5, name = `${code} Ltd`): SampleStock => ({
  objectID: code,
  stock_code: code,
  company_name: name,
  percentage_shorted: pct,
  tags: ['mining'],
});

describe('computeRecordHash', () => {
  it('is deterministic across key insertion orders and ignores _sync_hash', () => {
    const a: SampleStock = {
      objectID: 'BHP',
      stock_code: 'BHP',
      company_name: 'BHP Group',
      percentage_shorted: 2.1,
      tags: ['mining', 'iron ore'],
    };
    const b: SampleStock = {
      tags: ['mining', 'iron ore'],
      percentage_shorted: 2.1,
      company_name: 'BHP Group',
      stock_code: 'BHP',
      objectID: 'BHP',
      _sync_hash: 'old-hash-ignored',
    };
    expect(computeRecordHash(a)).toBe(computeRecordHash(b));
    expect(computeRecordHash(a)).toMatch(/^[a-f0-9]{32}$/);
  });

  it('changes when any indexed field changes', () => {
    const base = makeStock('CBA', 0.42);
    expect(computeRecordHash(base)).not.toBe(computeRecordHash(makeStock('CBA', 0.43)));
    expect(computeRecordHash(base)).not.toBe(computeRecordHash(makeStock('CBA', 0.42, 'CommBank')));
  });
});

describe('diffRecords', () => {
  it('produces zero writes when all hashes match', () => {
    const bhp = attachSyncHash(makeStock('BHP', 1.2));
    const cba = attachSyncHash(makeStock('CBA', 0.5));
    const existing = new Map<string, string | undefined>([
      ['BHP', bhp._sync_hash],
      ['CBA', cba._sync_hash],
    ]);

    const diff = diffRecords([makeStock('BHP', 1.2), makeStock('CBA', 0.5)], existing);

    expect(diff.toAdd).toEqual([]);
    expect(diff.toUpdate).toEqual([]);
    expect(diff.toUpsert).toEqual([]);
    expect(diff.toDelete).toEqual([]);
    expect(diff.unchangedCount).toBe(2);
  });

  it('detects added, updated, unchanged, and deleted records accurately', () => {
    const bhp = attachSyncHash(makeStock('BHP', 1.2));
    const cba = attachSyncHash(makeStock('CBA', 0.5));
    const existing = new Map<string, string | undefined>([
      ['BHP', bhp._sync_hash],       // unchanged
      ['CBA', cba._sync_hash],       // percentage_shorted changed
      ['OLD', 'legacy-hash'],        // delisted -> delete
      ['NOHASH', undefined],         // pre-hash legacy record -> update once
    ]);

    const desired = [
      makeStock('BHP', 1.2),
      makeStock('CBA', 0.9),
      makeStock('NOHASH', 0.0),
      makeStock('PLS', 14.2),        // newly added
    ];

    const diff = diffRecords(desired, existing);

    expect(diff.unchangedCount).toBe(1);
    expect(diff.toAdd.map((r) => r.objectID)).toEqual(['PLS']);
    expect(diff.toUpdate.map((r) => r.objectID)).toEqual(['CBA', 'NOHASH']);
    expect(diff.toUpsert.map((r) => r.objectID)).toEqual(['PLS', 'CBA', 'NOHASH']);
    expect(diff.toDelete).toEqual(['OLD']);
  });

  it('forces all existing records into toUpdate when forceFull is true', () => {
    const bhp = attachSyncHash(makeStock('BHP', 1.2));
    const existing = new Map<string, string | undefined>([['BHP', bhp._sync_hash]]);

    const diff = diffRecords([makeStock('BHP', 1.2)], existing, { forceFull: true });

    expect(diff.unchangedCount).toBe(0);
    expect(diff.toUpdate.map((r) => r.objectID)).toEqual(['BHP']);
  });

  it('refuses accidental mass deletions above threshold unless explicitly allowed', () => {
    const existing = new Map<string, string | undefined>();
    const desired: SampleStock[] = [];
    for (let i = 0; i < 120; i++) {
      const code = `STK${i}`;
      const rec = attachSyncHash(makeStock(code, 0));
      existing.set(code, rec._sync_hash);
      if (i < 80) desired.push(makeStock(code, 0)); // 40 / 120 = 33.3% deleted
    }

    expect(() => diffRecords(desired, existing)).toThrow(/safety threshold/i);

    const allowed = diffRecords(desired, existing, { allowMassDelete: true });
    expect(allowed.toDelete).toHaveLength(40);
  });
});

describe('settingsDiffer', () => {
  it('returns false when all managed keys match even if Algolia returns extra defaults', () => {
    const desired = {
      searchableAttributes: ['stock_code', 'company_name'],
      typoTolerance: true,
    };
    const current = {
      ...desired,
      hitsPerPage: 20,
      version: 2,
    };
    expect(settingsDiffer(current, desired)).toBe(false);
  });

  it('returns true when a managed setting changed or index is new', () => {
    const desired = { searchableAttributes: ['stock_code', 'company_name'] };
    expect(settingsDiffer(null, desired)).toBe(true);
    expect(settingsDiffer({ searchableAttributes: ['stock_code'] }, desired)).toBe(true);
  });

  it('normalizes Algolia omitted defaults and unordered searchableAttributes syntax', () => {
    const desired = {
      searchableAttributes: ['stock_code', 'unordered(industry, tags)'],
      typoTolerance: true,
      enableRules: true,
      alternativesAsExact: ['ignorePlurals', 'singleWordSynonym'],
      ranking: ['typo', 'geo', 'words', 'filters', 'proximity', 'attribute', 'exact', 'custom'],
    };
    const currentFromAlgolia = {
      searchableAttributes: ['stock_code', 'unordered(industry,tags)'],
      typoTolerance: 'true',
      // Algolia omits keys equal to engine defaults
    };
    expect(diffSettingsKeys(currentFromAlgolia, desired)).toEqual([]);
    expect(settingsDiffer(currentFromAlgolia, desired)).toBe(false);
    expect(
      diffSettingsKeys(
        { searchableAttributes: ['stock_code', 'unordered(industry),unordered(tags)'] },
        desired,
      ),
    ).toEqual([]);
  });
});

describe('synonymsDiffer', () => {
  const desired = [
    { objectID: 'syn-mining', type: 'synonym', synonyms: ['mining', 'resources'] },
    { objectID: 'syn-cba', type: 'oneWaySynonym', input: 'commbank', synonyms: ['commonwealth bank'] },
  ];

  it('returns false when synonyms match regardless of order or extra Algolia metadata', () => {
    const current = [
      { ...desired[1]!, _highlightResult: {} } as (typeof desired)[number],
      desired[0]!,
    ];
    expect(synonymsDiffer(current, desired)).toBe(false);
  });

  it('returns true when a synonym is added, edited, or removed', () => {
    expect(synonymsDiffer(null, desired)).toBe(true);
    expect(synonymsDiffer([desired[0]!], desired)).toBe(true);
    expect(
      synonymsDiffer(
        [
          { objectID: 'syn-mining', type: 'synonym', synonyms: ['mining'] },
          desired[1]!,
        ],
        desired,
      ),
    ).toBe(true);
  });
});

describe('isIndexNotFoundError', () => {
  it('recognizes 404 status and missing-index error messages', () => {
    expect(isIndexNotFoundError({ status: 404 })).toBe(true);
    expect(isIndexNotFoundError(new Error('Index stocks does not exist'))).toBe(true);
    expect(isIndexNotFoundError({ status: 403, message: 'Invalid key' })).toBe(false);
    expect(isIndexNotFoundError(null)).toBe(false);
  });
});
