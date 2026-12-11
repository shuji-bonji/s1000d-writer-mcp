/**
 * ツールの実装。definitions.ts の name と 1 対 1 で対応する。
 * 組み立て・検証・修正・文の出し入れの中身はすべて s1000d-core。ここは引数の解釈と応答の形だけ。
 * 変換関数（manual-model → draft）だけは writer-mcp に置く（src/convert/）。
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  isInCsdb,
  resolveReadPath,
  CommentInputError,
  CsdbIndex,
  DraftInputError,
  DirectoryCsdbSource,
  addReasonForUpdate,
  applyFixes,
  applySegments,
  buildComment,
  buildDataModule,
  defaultXmlEngine,
  editContent,
  extractSegments,
  formatCommentCode,
  isIssueString,
  schemaIssueNotes,
  formatDmc,
  formatDmcFileName,
  formatPmc,
  readDataModuleInfo,
  readDmRef,
  releaseIssue,
  resolveBuildIssue,
  sameDmc,
  startRevision,
  type Allocation,
  type BuildOptions,
  type BuildResult,
  type CommentInput,
  type ContentEdit,
  type DmCode,
  type DraftDataModule,
  type EditMarking,
  type Fix,
  type FixCandidate,
  type GraphicFormat,
  type IssuePolicy,
  type Language,
  type NodeLocation,
  type SchemaValidationError,
  type Product,
  type QualityAssuranceInput,
  type ReasonForUpdateInput,
  type ReleaseIssueType,
  type ResolvedBuildIssue,
  type RevisionIssueType,
  type SegmentCategory,
  type VerificationStatus,
} from '@shuji-bonji/s1000d-core';
import { validateManual, type Manual } from '@shuji-bonji/experiential-manual-model';
import { LIMITS, specDir, stackConfig } from '../config.js';
import { manualToDrafts, type ConvertedDraft } from '../convert/index.js';
import {
  configNotes,
  csdbIndex,
  csdbSearchDirs,
  loadXml,
  loadXmlWithPath,
  specDirs,
  writableSource,
  type ContextOptions,
} from '../services/context.js';
import {
  OverlayCsdbSource,
  makePipelineContext,
  summarizeFixes,
  issueMismatchSkip,
  tryWriteText,
  verifyAndAutoFix,
  verifyWithFixes,
  xsdFor,
  type AppliedFix,
  type FixSummary,
  type PipelineContext,
  type WriteOutcome,
} from '../services/pipeline.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;
export type ToolHandler = (args: Args) => Promise<unknown>;

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}
function strArray(v: unknown): string[] | undefined {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;
}
function int(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : def;
  return Math.min(max, Math.max(min, n));
}
function productArg(v: unknown): Product | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as { attributes?: Record<string, string>; conditions?: Record<string, string> };
  if (!o.attributes && !o.conditions) return undefined;
  return { attributes: o.attributes ?? {}, conditions: o.conditions ?? {} };
}
function issuePolicyArg(v: unknown): IssuePolicy | undefined {
  return v === 'increment-issue' || v === 'increment-inwork' || v === 'keep' ? v : undefined;
}
/** 対象とする S1000D の版（ツール引数 `issue`）。省いたときは undefined */
function issueArg(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isIssueString(v))
    throw new DraftInputError(
      '/issue',
      `issue must look like "7", "4.2" or "4.1.A" (digits separated by ".", optionally followed by one upper-case patch letter), got ${JSON.stringify(v)}`,
    );
  return v;
}
/**
 * 新しく作るときの S1000D の版。ツール引数 `issue`、設定（S1000D_DEFAULT_ISSUE・設定ファイルの defaultIssue）、
 * 組み込みの既定（Issue 7）の順で決める（core の resolveBuildIssue。shuji-bonji/s1000d-stack#35）
 */
function buildIssue(args: Args): ResolvedBuildIssue {
  return resolveBuildIssue(issueArg(args.issue), stackConfig());
}
/** 入力の誤りの説明に添える文。版を設定から決めたときだけ（引数で渡した版は、呼んだ側が知っている） */
function issueContext(resolved: ResolvedBuildIssue): string {
  return resolved.source === 'env' || resolved.source === 'config'
    ? ` (${resolved.note.replace(/^issue: built/, 'This was to be built')})`
    : '';
}
/**
 * 組み立てを行い、入力の誤り（DraftInputError・CommentInputError）には、版がどこから決まったかを添えて投げ直す。
 * 設定した版に置けないものを下書きが含むとき、呼んだ側は版を渡していないので、どの版の決まりで断られたかが分からないため
 */
function withIssueContext<T>(resolved: ResolvedBuildIssue, build: () => T): T {
  try {
    return build();
  } catch (e) {
    const suffix = issueContext(resolved);
    if (suffix && e instanceof DraftInputError)
      throw new DraftInputError(e.path, e.detail + suffix);
    if (suffix && e instanceof CommentInputError)
      throw new CommentInputError(e.path, e.detail + suffix);
    throw e;
  }
}
function assetFormatsArg(v: unknown): Record<string, GraphicFormat> | undefined {
  return v && typeof v === 'object' ? (v as Record<string, GraphicFormat>) : undefined;
}

const STANDARD_NOTES = [
  'verification tells how far this XML has been checked. schema-not-found and not-run are NOT "valid"; see the reason. S1000D conformance is never decided here.',
  'Severity codes (brslNN) and other enumerations are passed through, not interpreted.',
];

/** 組み立てた XML をそのまま応答に載せ、写しを書くかどうかは write で決める（既定は書かない） */
const NOT_WRITTEN_NOTE = 'Nothing was written (write is false). The XML is only returned.';
/** convert_manual で includeXml: false のとき（応答に XML が無い） */
const NOT_WRITTEN_NO_XML_NOTE =
  'Nothing was written (write is false). The XML is not returned either (includeXml is false); call again with includeXml: true to get it, or with write: true to write it.';

/**
 * path へ書き戻してよいか。書けるのは CSDB の中だけで、入力の置き場所（S1000D_INPUT_DIRS）は読むだけ。
 * 書き戻せないときは書かない理由を返し、応答には XML を入れる（includeXml によらない）
 */
function readOnlySkip(path: string): WriteOutcome['skipped'] | undefined {
  if (isInCsdb(path)) return undefined;
  return {
    reason: 'read-only-location',
    detail:
      '"path" is in an input folder (S1000D_INPUT_DIRS), which is read-only: the file was not changed and the XML is returned instead. To put the result in the CSDB, call again with this "xml" and no "path"; it is written to the first CSDB folder under its DMC file name.',
  };
}

/** 書き戻せなかったので XML を返すとき true */
const returnXml = (includeXml: boolean, outcome: WriteOutcome | undefined) =>
  includeXml || outcome?.skipped?.reason === 'read-only-location';

function writeNotes(write: boolean, outcome: WriteOutcome | undefined): string[] {
  if (!write) return [NOT_WRITTEN_NOTE];
  if (outcome?.written) return [`Written: ${outcome.written}`];
  return outcome?.skipped
    ? [`Not written (${outcome.skipped.reason}): ${outcome.skipped.detail}`]
    : [];
}

/** BREX を 1 層も照合していないときの注記（brex.state が passed でないことを、理由付きで伝える） */
function brexNotes(verification: VerificationStatus): string[] {
  const b = verification.brex;
  if (b.layers > 0 || b.unresolved.length > 0) return [];
  return [
    'BREX was not checked: the data module has no brexDmRef (the default BREX was not found or none was given) and no BREX layer was evaluated, so verification.brex.state is "not-run", not "passed". Give allocation.brexDmRef, or have the user point S1000D_SPEC_DIR / S1000D_CSDB_DIR at the BREX, and build again.',
  ];
}

function fixNotes(applied: AppliedFix[], summary: FixSummary): string[] {
  const notes: string[] = [];
  if (applied.length > 0) {
    notes.push(
      `${applied.length} fix(es) with a single certain candidate (confidence "exact") were applied automatically; see appliedFixes and check them.`,
    );
  }
  if (summary.fixCount > 0) {
    notes.push(
      'Choose only among the candidates in fixes[]. When confidence is "none", ask the user. Candidates with valueForm "range" or "pattern" are constraints, not values: ask the user for a value that satisfies them, then call apply_fixes.',
    );
  }
  if (summary.omitted.fixes > 0) {
    notes.push(
      `Only ${summary.fixes.length} of ${summary.fixCount} fixes are listed. Raise maxFixes to see more.`,
    );
  }
  if (summary.omitted.specificationReferences > 0) {
    notes.push(
      `${summary.omitted.specificationReferences} dmRef(s) to the S1000D specification itself are not listed; they are not errors.`,
    );
  }
  return notes;
}

/** DMC / PMC / ファイル名を、最終の XML から読み直す（自動修正で識別が変わりうる） */
function identityOf(
  xml: string,
  built: BuildResult,
): { dmCode?: string; pmCode?: string; fileName: string } {
  if (built.kind === 'pm') {
    return { pmCode: built.pmCode ? formatPmc(built.pmCode) : undefined, fileName: built.fileName };
  }
  try {
    const id = readDataModuleInfo(xml).identAndStatus;
    if (id) {
      return {
        dmCode: formatDmc(id.dmCode),
        fileName: formatDmcFileName({
          dmCode: id.dmCode,
          issueInfo: id.issueInfo,
          language: id.language,
          extension: 'XML',
        }),
      };
    }
  } catch {
    // 読めないときは組み立てたときの値
  }
  return { dmCode: built.dmCode ? formatDmc(built.dmCode) : undefined, fileName: built.fileName };
}

// ---------------------------------------------------------------------------
// build_data_module

async function buildDataModuleTool(args: Args) {
  if (!args.draft || typeof args.draft !== 'object') throw new Error('"draft" is required');
  if (!args.allocation || typeof args.allocation !== 'object')
    throw new Error('"allocation" is required');
  const draft = args.draft as DraftDataModule;
  const allocation = args.allocation as Allocation;
  // applic が無いと XSD に通らない DM になる（dmStatus・pmStatus は applic か applicRef が必須）。
  // 適用範囲はサーバーが決めない（D-18 の境界）ので、組み立てる前に入力の誤りとして返す
  if (!draft.applic || typeof draft.applic !== 'object')
    throw new DraftInputError(
      '/applic',
      'applic is required (the XSD requires applic in dmStatus / pmStatus). Give at least {"displayText": "..."} stating which products this applies to; the server does not decide applicability.',
    );
  const ctx: ContextOptions = {};
  const index = csdbIndex(ctx);

  const resolvedIssue = buildIssue(args);
  const options: BuildOptions = {
    index,
    specDirs: specDirs(),
    issuePolicy: issuePolicyArg(args.issuePolicy),
    assetFormats: assetFormatsArg(args.assetFormats),
    issue: resolvedIssue.issue,
  };
  const built = withIssueContext(resolvedIssue, () => buildDataModule(draft, allocation, options));

  const pc = makePipelineContext(ctx, { csdb: index, product: productArg(args.product) });
  const loop = await verifyAndAutoFix(built.xml, pc, {
    path: built.fileName,
    maxRounds: int(args.maxFixRounds, LIMITS.defaultFixRounds, 0, LIMITS.maxFixRounds),
  });
  const id = identityOf(loop.xml, built);
  const ledger = { ...built.ledger };
  const notes = [resolvedIssue.note, ...built.notes];
  if (
    draft.sourceId &&
    id.dmCode &&
    ledger[draft.sourceId] !== undefined &&
    ledger[draft.sourceId] !== id.dmCode
  ) {
    ledger[draft.sourceId] = id.dmCode;
    notes.push(
      `ledger: an automatic fix changed the DMC; the ledger now holds ${id.dmCode} for "${draft.sourceId}".`,
    );
  }

  const write = args.write === true;
  const outcome = write
    ? tryWriteText(writableSource(ctx), id.fileName, loop.xml, {
        overwrite: args.overwrite === true,
        allowInvalid: args.allowInvalid === true,
        verification: loop.verification,
      })
    : undefined;

  const summary = summarizeFixes(
    loop.verified,
    int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes),
  );
  return {
    xml: loop.xml,
    fileName: id.fileName,
    kind: built.kind,
    ...(id.dmCode ? { dmCode: id.dmCode } : {}),
    ...(id.pmCode ? { pmCode: id.pmCode } : {}),
    issueInfo: built.issueInfo,
    verification: loop.verification,
    appliedFixes: loop.appliedFixes,
    fixRounds: loop.rounds,
    ...summary,
    ...(loop.verified.applicability.checked ? { applicability: loop.verified.applicability } : {}),
    ledger,
    icnNext: built.icnNext,
    icns: built.icns,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      ...notes,
      ...brexNotes(loop.verification),
      ...fixNotes(loop.appliedFixes, summary),
      ...writeNotes(write, outcome),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

// ---------------------------------------------------------------------------
// convert_manual

interface ConvertedEntry {
  item: ConvertedDraft;
  built?: BuildResult;
  error?: { code: 'input-error'; path: string; detail: string };
}

/** JSON.parse の誤りの文から、引用された入力（`"…"...`・`"…"`）を取り除く */
export function redactJsonParseMessage(message: string): string {
  return message.replace(/,?\s*"(?:[^"\\]|\\.)*"(?:\.\.\.)?(?= is not valid JSON)/, '');
}

function loadManual(args: Args): { manual: unknown; baseDir?: string } {
  if (args.manual && typeof args.manual === 'object') return { manual: args.manual };
  const p = str(args.manualPath);
  if (!p) throw new Error('Either "manual" or "manualPath" is required');
  // 入力の置き場所（S1000D_INPUT_DIRS）か CSDB の中に限る。相対パスはその中で解く
  const path = resolveReadPath(p, 'manualPath');
  if (!existsSync(path)) throw new Error(`File not found: ${p}`);
  try {
    return { manual: JSON.parse(readFileSync(path, 'utf8')), baseDir: dirname(path) };
  } catch (e) {
    // JSON.parse の誤りの文は入力の先頭を引用する（`"…"... is not valid JSON`）。JSON でないファイルを渡されたときに
    // 中身が応答に出ないよう、引用を取り除く
    throw new Error(
      `${p} is not valid JSON: ${e instanceof Error ? redactJsonParseMessage(e.message) : String(e)}`,
    );
  }
}

async function convertManualTool(args: Args) {
  const resolvedIssue = buildIssue(args);
  const issue = resolvedIssue.issue;
  const { manual: rawManual, baseDir } = loadManual(args);
  const validation = validateManual(rawManual);
  if (!validation.ok) {
    return {
      error: {
        code: 'input-error',
        path: '/manual',
        detail: `The manual is not valid (${validation.errors.length} error(s)); fix it with the manual's own tooling and try again.`,
        issues: validation.errors.slice(0, 50),
      },
      _notes: ['Nothing was built or written.'],
    };
  }
  const manual = rawManual as Manual;
  const ctx: ContextOptions = {};
  const index = csdbIndex(ctx);
  const allocation = args.allocation as Allocation;

  const conv = manualToDrafts(manual, {
    allocation,
    securityClassification: String(args.securityClassification),
    language: args.language,
    topics: strArray(args.topics),
    defaultApplic: args.defaultApplic,
    responsiblePartnerCompany: str(args.responsiblePartnerCompany),
    originator: str(args.originator),
    assetFormats: assetFormatsArg(args.assetFormats),
    index,
    publicationModule: args.publicationModule !== false,
  });
  if (conv.drafts.length > LIMITS.maxConvertedModules) {
    return {
      error: {
        code: 'input-error',
        path: '/topics',
        detail: `${conv.drafts.length} data modules would be built; the limit is ${LIMITS.maxConvertedModules} per call. Convert fewer topics (topics).`,
      },
      _notes: ['Nothing was built or written.'],
    };
  }

  // 1. 組み立て（DMC は変換のときに決めてあるので、台帳を引き継ぐだけ。順番に ICN が採番される）
  let alloc: Allocation = conv.allocation;
  const buildOptions: BuildOptions = {
    index,
    specDirs: specDirs(),
    issuePolicy: issuePolicyArg(args.issuePolicy),
    assetFormats: conv.assetFormats,
    issue,
  };
  const entries: ConvertedEntry[] = [];
  for (const item of conv.drafts) {
    if (item.inputError) {
      // 書くと誤って読める DM になる（変換のときに分かっている）。組み立てない
      entries.push({
        item,
        error: {
          code: 'input-error',
          path: item.inputError.path,
          detail: `${item.sourceId}: ${item.inputError.detail}`,
        },
      });
      continue;
    }
    try {
      const built = buildDataModule(item.draft, alloc, buildOptions);
      alloc = { ...alloc, ledger: built.ledger, icn: { ...alloc.icn, next: built.icnNext } };
      entries.push({ item, built });
    } catch (e) {
      if (e instanceof Error && e.name === 'DraftInputError') {
        const err = e as Error & { path: string; detail: string };
        entries.push({
          item,
          error: {
            code: 'input-error',
            path: err.path,
            detail: `${item.sourceId}: ${err.detail}${issueContext(resolvedIssue)}`,
          },
        });
      } else throw e;
    }
  }

  // 2. 素材（原本の場所と ICN）
  const ledger = alloc.ledger ?? {};
  // 素材の原本は CSDB へ複写される。assetBaseDir と各原本のパスは、入力の置き場所（S1000D_INPUT_DIRS）か
  // CSDB の中に限る（外の原本は、有無を確かめずに断る）。assetBaseDir の相対パスは、その中で解く
  const assetBaseDir = str(args.assetBaseDir);
  const base = assetBaseDir ? resolveReadPath(assetBaseDir, 'assetBaseDir') : baseDir;
  const assetRows = conv.assets.map((a) => {
    const icn = ledger[a.assetId];
    const p = a.sourcePath;
    const resolved =
      p === undefined ? undefined : isAbsolute(p) ? p : base ? resolve(base, p) : undefined;
    if (resolved !== undefined) resolveReadPath(resolved, `manual/assets/${a.assetId}/source/path`);
    const exists = resolved !== undefined && existsSync(resolved) && statSync(resolved).isFile();
    return {
      assetId: a.assetId,
      kind: a.kind,
      icn,
      fileName: icn ? `${icn}.${a.format.extension}` : undefined,
      sourcePath: p,
      resolvedSourcePath: resolved,
      sourceExists: exists,
    };
  });

  // 3. 検証と自動修正。参照は、CSDB に今回作った DM と原本のある ICN を重ねて解決する
  const dirs = csdbSearchDirs(ctx);
  const overlay = new OverlayCsdbSource(
    dirs.length > 0 ? new DirectoryCsdbSource(dirs) : undefined,
    [
      ...entries
        .filter((e) => e.built)
        .map((e) => ({ fileName: e.built!.fileName, xml: e.built!.xml })),
      ...assetRows
        .filter((a) => a.sourceExists && a.fileName)
        .map((a) => ({ fileName: a.fileName! })),
    ],
  );
  const pc = makePipelineContext(ctx, {
    csdb: CsdbIndex.fromSource(overlay),
    product: productArg(args.product),
  });
  const maxRounds = int(args.maxFixRounds, LIMITS.defaultFixRounds, 0, LIMITS.maxFixRounds);
  const maxFixes = int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes);
  const write = args.write === true;
  const includeXml = typeof args.includeXml === 'boolean' ? args.includeXml : !write;
  const source = write ? writableSource(ctx) : undefined;

  const totals = {
    schema: { valid: 0, invalid: 0, 'schema-not-found': 0, 'not-run': 0 } as Record<string, number>,
    brex: { passed: 0, violations: 0, incomplete: 0, 'not-run': 0 } as Record<string, number>,
    references: { resolved: 0, unresolved: 0, 'not-run': 0 } as Record<string, number>,
    brexViolationCount: 0,
    unresolvedReferenceCount: 0,
    appliedFixes: 0,
    remainingFixes: 0,
    written: 0,
    notWritten: 0,
  };
  const rows = [];
  let issueMismatch: string[] = [];
  for (const e of entries) {
    const base = {
      role: e.item.role,
      sourceId: e.item.sourceId,
      ...(e.item.topicId ? { topicId: e.item.topicId } : {}),
      ...(e.item.screenId ? { screenId: e.item.screenId } : {}),
    };
    if (!e.built) {
      rows.push({ ...base, error: e.error });
      continue;
    }
    const loop = await verifyAndAutoFix(e.built.xml, pc, { path: e.built.fileName, maxRounds });
    const id = identityOf(loop.xml, e.built);
    const v: VerificationStatus = loop.verification;
    // 文書の版の XSD が無いときの注記（足りない版と、配布物を置くまでの操作）。同じ文を 1 回だけ入れる
    if (issueMismatch.length === 0) issueMismatch = schemaIssueNotes(v.schema, specDir());
    totals.schema[v.schema.state] = (totals.schema[v.schema.state] ?? 0) + 1;
    totals.brex[v.brex.state] = (totals.brex[v.brex.state] ?? 0) + 1;
    totals.references[v.references.state] = (totals.references[v.references.state] ?? 0) + 1;
    totals.brexViolationCount += v.brex.violationCount;
    totals.unresolvedReferenceCount += v.references.unresolvedCount;
    totals.appliedFixes += loop.appliedFixes.length;
    const summary = summarizeFixes(loop.verified, maxFixes);
    totals.remainingFixes += summary.fixCount;
    const outcome = write
      ? tryWriteText(source, id.fileName, loop.xml, {
          overwrite: args.overwrite === true,
          allowInvalid: args.allowInvalid === true,
          verification: v,
        })
      : undefined;
    if (outcome?.written) totals.written++;
    else if (write) totals.notWritten++;
    rows.push({
      ...base,
      ...(id.dmCode ? { dmCode: id.dmCode } : {}),
      ...(id.pmCode ? { pmCode: id.pmCode } : {}),
      fileName: id.fileName,
      ...(includeXml ? { xml: loop.xml } : {}),
      verification: v,
      appliedFixes: loop.appliedFixes,
      ...summary,
      ...(outcome?.written ? { written: outcome.written } : {}),
      ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    });
  }

  // 4. 原本のコピー（write: true のときだけ。ICN のファイル名で）
  const assets = assetRows.map((a) => {
    if (!write || !a.fileName || !a.sourceExists || !source) return a;
    // DM・PM を版の食い違いで書かなかったときは、原本もコピーしない（CSDB に ICN だけが残らないように）
    if (issueMismatch.length > 0)
      return {
        ...a,
        copySkipped: {
          reason: 'schema-issue-mismatch',
          detail:
            'The data modules were not written because the schemas of their S1000D issue are missing; the original was not copied either.',
        },
      };
    const out = (() => {
      try {
        return {
          copied: source.writeBytes(a.fileName, readFileSync(a.resolvedSourcePath!), {
            overwrite: args.overwrite === true,
          }),
        };
      } catch (e) {
        if (e instanceof Error && e.name === 'CsdbWriteConflictError')
          return {
            copySkipped: {
              reason: 'write-conflict',
              detail: `${a.fileName} already exists; pass overwrite: true to replace it.`,
            },
          };
        throw e;
      }
    })();
    return { ...a, ...out };
  });

  const dm = rows.filter((r) => 'role' in r && r.role !== 'publication-module');
  const pm = rows.find((r) => 'role' in r && r.role === 'publication-module');
  const failed = rows.filter((r) => 'error' in r && r.error).length;
  const notes = [
    ...conv.notes,
    resolvedIssue.note,
    ...(issue !== '7'
      ? [
          `issue: every data module was built for S1000D Issue ${issue} (only xsi:noNamespaceSchemaLocation differs from an Issue 7 build).`,
        ]
      : []),
    ...issueMismatch,
    `References are resolved against the CSDB folders plus the ${entries.filter((e) => e.built).length} data module(s) built in this call and the originals that were found on disk${base ? '' : ' (no assetBaseDir / manualPath: relative original paths could not be checked)'}.`,
    ...(assets.filter((a) => !a.sourceExists).length > 0
      ? [
          `${assets.filter((a) => !a.sourceExists).length} original file(s) were not found on disk: their ICN references are reported as unresolved and nothing is copied for them.`,
        ]
      : []),
    ...(write
      ? [
          `Written ${totals.written} file(s)${totals.notWritten ? `; ${totals.notWritten} not written (see writeSkipped)` : ''}.`,
        ]
      : [includeXml ? NOT_WRITTEN_NOTE : NOT_WRITTEN_NO_XML_NOTE]),
    ...(totals.appliedFixes > 0
      ? [
          `${totals.appliedFixes} fix(es) with a single certain candidate were applied automatically (appliedFixes of each data module).`,
        ]
      : []),
    ...(conv.notRepresented.length > 0
      ? [
          'notRepresented lists what the draft format cannot express; those parts of the manual are not in the data modules. "where" holds the first 5 places only; "whereOmitted" is the number of places left out (count = where.length + whereOmitted).',
        ]
      : []),
    ...STANDARD_NOTES,
    ...configNotes(ctx),
  ];
  return {
    dataModules: dm,
    ...(pm ? { publicationModule: pm } : {}),
    assets,
    ledger: alloc.ledger,
    icnNext: alloc.icn.next,
    summary: {
      dataModules: dm.length,
      publicationModules: pm ? 1 : 0,
      failedToBuild: failed,
      schema: totals.schema,
      brex: totals.brex,
      brexViolationCount: totals.brexViolationCount,
      references: totals.references,
      unresolvedReferenceCount: totals.unresolvedReferenceCount,
      appliedFixes: totals.appliedFixes,
      remainingFixes: totals.remainingFixes,
      written: totals.written,
    },
    notRepresented: conv.notRepresented,
    _notes: notes,
  };
}

// ---------------------------------------------------------------------------
// apply_fixes

interface Selection {
  location?: NodeLocation;
  action: FixCandidate['action'];
  target?: string;
  value?: string;
  /** 候補の position（兄弟を前に足す候補は 'before'）。core は position も照合する */
  position?: FixCandidate['position'];
}

async function applyFixesTool(args: Args) {
  const { xml, path } = loadXmlWithPath(
    { path: str(args.path), xml: str(args.xml) },
    LIMITS.maxInlineXmlBytes,
  );
  const ctx: ContextOptions = {};
  const pc = makePipelineContext(ctx, { product: productArg(args.product) });
  const selections = (args.selections as Selection[]) ?? [];
  if (selections.length === 0) throw new Error('"selections" must have at least one item');

  const before = await verifyWithFixes(xml, pc, path);
  const asFix = (s: Selection): { fix: Fix; candidate: FixCandidate } => ({
    // 照合は offered（サーバーが計算し直した候補）と行う。ここで作る Fix は場所を渡すための入れ物
    fix: {
      kind: 'schema',
      location: s.location,
      problem: '(selection)',
      candidates: [],
      confidence: 'none',
      source: 'selection',
    },
    candidate: {
      action: s.action,
      target: s.target,
      value: s.value,
      ...(s.position ? { position: s.position } : {}),
      description: '(selection)',
    },
  });
  const out = applyFixes(xml, selections.map(asFix), {
    offered: before.fixes,
    xsd: xsdFor(before.result),
  });
  const applied = out.results
    .filter((r) => r.applied)
    .map((r) => ({
      index: r.index,
      selection: selections[r.index],
      changed: r.changed,
      notes: r.notes,
    }));
  const rejected = out.results
    .filter((r) => !r.applied)
    .map((r) => ({
      index: r.index,
      selection: selections[r.index],
      reason: r.reason,
      notes: r.notes,
    }));

  const after = out.appliedCount > 0 ? await verifyWithFixes(out.xml, pc, path) : before;
  const summary = summarizeFixes(
    after,
    int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes),
  );

  const write = args.write === true;
  let outcome: WriteOutcome | undefined;
  if (write) {
    if (out.appliedCount === 0) {
      outcome = {
        skipped: {
          reason: 'write-conflict',
          detail: 'No selection was applied; nothing to write.',
        },
      };
    } else if (issueMismatchSkip(after.result.status)) {
      outcome = { skipped: issueMismatchSkip(after.result.status) };
    } else if (path && readOnlySkip(path)) {
      outcome = { skipped: readOnlySkip(path) };
    } else if (path) {
      if (after.result.status.schema.state === 'invalid' && args.allowInvalid !== true) {
        outcome = {
          skipped: {
            reason: 'schema-invalid',
            detail:
              'The result is not valid against the XSD; the file was not changed. Pass allowInvalid: true to write it anyway.',
          },
        };
      } else {
        writeFileSync(path, out.xml);
        outcome = { written: path };
      }
    } else {
      const info = (() => {
        try {
          return readDataModuleInfo(out.xml).identAndStatus;
        } catch {
          return undefined;
        }
      })();
      const name = info
        ? formatDmcFileName({
            dmCode: info.dmCode,
            issueInfo: info.issueInfo,
            language: info.language,
            extension: 'XML',
          })
        : undefined;
      outcome = name
        ? tryWriteText(writableSource(ctx), name, out.xml, {
            overwrite: args.overwrite === true,
            allowInvalid: args.allowInvalid === true,
            verification: after.result.status,
          })
        : {
            skipped: {
              reason: 'no-csdb-dir',
              detail: 'The file name could not be derived from the XML; pass path instead.',
            },
          };
    }
  }
  const notes = [
    ...(rejected.length > 0
      ? [
          'rejected[] lists selections that were not applied (reason: candidate-not-offered = no suggested fix has this location and candidate; value-not-allowed = the value is outside the range / pattern; provide-is-not-a-document-change = pass it as "product").',
        ]
      : []),
    ...fixNotes([], summary),
    ...writeNotes(write, outcome),
    ...(write && path && outcome?.written ? ['The file at "path" was overwritten in place.'] : []),
    ...STANDARD_NOTES,
    ...configNotes(ctx),
  ];
  return {
    xml: out.xml,
    appliedCount: out.appliedCount,
    applied,
    rejected,
    verification: after.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: notes,
  };
}

// ---------------------------------------------------------------------------
// edit_data_module

/** 編集の前には無かった XSD のエラー（文章ごとに数え、増えた分だけ返す。行番号は編集でずれるので比べない） */
function newSchemaErrors(
  before: SchemaValidationError[],
  after: SchemaValidationError[],
): SchemaValidationError[] {
  const seen = new Map<string, number>();
  for (const e of before) seen.set(e.message, (seen.get(e.message) ?? 0) + 1);
  const out: SchemaValidationError[] = [];
  for (const e of after) {
    const left = seen.get(e.message) ?? 0;
    if (left > 0) seen.set(e.message, left - 1);
    else out.push(e);
  }
  return out;
}

const idsIn = (xml: string): Set<string> =>
  new Set([...xml.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]!));

/** 編集で無くなった id を、CSDB のほかの DM が `dmRef/@referredFragment` で指していないか */
function referencesFromOtherObjects(
  pc: PipelineContext,
  dmCode: DmCode | undefined,
  removedIds: string[],
  selfPath: string | undefined,
): Array<{ path: string; fragment: string; location: NodeLocation }> {
  const out: Array<{ path: string; fragment: string; location: NodeLocation }> = [];
  if (!pc.csdb || !dmCode || removedIds.length === 0) return out;
  const self = selfPath ? resolve(selfPath) : undefined;
  for (const object of pc.csdb.objects) {
    if (object.kind !== 'dm' && object.kind !== 'pm') continue;
    if (self && resolve(object.path) === self) continue;
    let text: string;
    try {
      text = pc.csdb.read(object);
    } catch {
      continue;
    }
    if (!removedIds.some((id) => text.includes(id))) continue;
    let doc;
    try {
      doc = defaultXmlEngine.parse(text).document;
    } catch {
      continue;
    }
    for (const node of defaultXmlEngine.selectNodes('//dmRef[@referredFragment]', doc)) {
      const el = node as unknown as Parameters<typeof readDmRef>[0];
      const fragment = el.getAttribute('referredFragment') ?? '';
      if (!removedIds.includes(fragment)) continue;
      const ref = readDmRef(el);
      if (!ref.ok || !sameDmc(ref.value.dmCode, dmCode)) continue;
      const line = (node as unknown as { lineNumber?: number }).lineNumber;
      out.push({
        path: object.path,
        fragment,
        location: {
          path: '//dmRef[@referredFragment="' + fragment + '"]',
          ...(line ? { line } : {}),
        },
      });
    }
  }
  return out;
}

async function editDataModuleTool(args: Args) {
  const { xml, path } = loadXmlWithPath(
    { path: str(args.path), xml: str(args.xml) },
    LIMITS.maxInlineXmlBytes,
  );
  const ctx: ContextOptions = {};
  const pc = makePipelineContext(ctx, { product: productArg(args.product) });
  const edits = (args.edits as ContentEdit[]) ?? [];
  if (edits.length === 0) throw new Error('"edits" must have at least one item');
  const write = args.write === true;
  const includeXml = typeof args.includeXml === 'boolean' ? args.includeXml : !write;
  const maxFixes = int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes);

  const marking = args.marking as EditMarking | undefined;

  const before = await verifyWithFixes(xml, pc, path);
  const edited = editContent(xml, edits, {
    allowReleasedIssue: args.allowReleasedIssue === true,
    xsd: xsdFor(before.result),
    ...(marking ? { marking } : {}),
  });

  if (!edited.applied) {
    return {
      applied: false,
      ...(includeXml ? { xml } : {}),
      changes: [],
      refusals: withToolNames(edited.refusals),
      newSchemaErrors: [],
      referencedFromOtherObjects: [],
      verification: before.result.status,
      ...summarizeFixes(before, maxFixes),
      written: [],
      _notes: [
        'No edit was applied (all or nothing). refusals[] gives the reason and the place of each edit that was refused; "verification" and fixes[] describe the document as it was given.',
        ...(edited.refusals.some((r) => r.reason === 'released-issue')
          ? [
              marking
                ? 'The document is a released issue (inWork "00"). Change markup is added only to an in-work issue: call start_revision first (ask the user for the issueType), then edit the file it wrote. allowReleasedIssue does not apply with marking.'
                : 'The document is a released issue (inWork "00"). Without marking, this tool changes neither the issue information nor change markup. Ask the user which they want: start an in-work issue with start_revision and edit with marking, or edit this issue in place with allowReleasedIssue: true.',
            ]
          : []),
        ...edited.notes.map(toolNames),
        ...STANDARD_NOTES,
        ...configNotes(ctx),
      ],
    };
  }

  const after = await verifyWithFixes(edited.xml, pc, path);
  const added = newSchemaErrors(before.result.schema.errors, after.result.schema.errors);
  const removedIds = [...idsIn(xml)].filter((id) => !idsIn(edited.xml).has(id));
  const info = (() => {
    try {
      return readDataModuleInfo(edited.xml).identAndStatus;
    } catch {
      return undefined;
    }
  })();
  const referrers = referencesFromOtherObjects(pc, info?.dmCode, removedIds, path);

  let outcome: WriteOutcome | undefined;
  if (write) {
    if (added.length > 0) {
      outcome = {
        skipped: {
          reason: 'new-schema-errors',
          detail: `The edits add ${added.length} XSD error(s) that the document did not have (newSchemaErrors[]); nothing was written. Change the position or the edits and call again.`,
        },
      };
    } else if (referrers.length > 0) {
      outcome = {
        skipped: {
          reason: 'referenced-from-other-objects',
          detail: `${referrers.length} dmRef(s) in other CSDB objects point at an id that the edits remove (referencedFromOtherObjects[]); nothing was written. Change those references first.`,
        },
      };
    } else if (issueMismatchSkip(after.result.status)) {
      outcome = { skipped: issueMismatchSkip(after.result.status) };
    } else if (path && readOnlySkip(path)) {
      outcome = { skipped: readOnlySkip(path) };
    } else if (path) {
      if (after.result.status.schema.state === 'invalid' && args.allowInvalid !== true) {
        outcome = {
          skipped: {
            reason: 'schema-invalid',
            detail:
              'The document was already invalid against the XSD and still is; the file was not changed. Pass allowInvalid: true to write it anyway.',
          },
        };
      } else {
        writeFileSync(path, edited.xml);
        outcome = { written: path };
      }
    } else {
      const name = info
        ? formatDmcFileName({
            dmCode: info.dmCode,
            issueInfo: info.issueInfo,
            language: info.language,
            extension: 'XML',
          })
        : undefined;
      outcome = name
        ? tryWriteText(writableSource(ctx), name, edited.xml, {
            overwrite: args.overwrite === true,
            allowInvalid: args.allowInvalid === true,
            verification: after.result.status,
          })
        : {
            skipped: {
              reason: 'no-csdb-dir',
              detail: 'The file name could not be derived from the XML; pass path instead.',
            },
          };
    }
  }

  // 編集で増えた XSD のエラーへの候補は載せない。この結果は書き込まれず、apply_fixes に渡せないので、
  // 候補を選ぶのではなく、位置か編集を変えて呼び直すのが正しい
  const addedMessages = new Set(added.map((e) => e.message.trim()));
  const listable = {
    ...after,
    fixes: after.fixes.filter((f) => !(f.kind === 'schema' && addedMessages.has(f.problem.trim()))),
  };
  const hiddenFixes = after.fixes.length - listable.fixes.length;
  const summary = summarizeFixes(listable, maxFixes);
  return {
    applied: true,
    ...(returnXml(includeXml, outcome) ? { xml: edited.xml } : {}),
    changes: edited.changes,
    ...(edited.reasonForUpdate ? { reasonForUpdate: edited.reasonForUpdate } : {}),
    ...(edited.knownViolations ? { knownViolations: edited.knownViolations } : {}),
    refusals: [],
    newSchemaErrors: added,
    referencedFromOtherObjects: referrers,
    verification: after.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      'Only the edited ranges of the original text were rewritten; every other character is as it was.',
      ...(added.length > 0
        ? [
            'newSchemaErrors[] lists XSD errors that the edits introduced (usually the order of children, or a parent left without a required child). A result with new XSD errors is never written, and it cannot be passed to apply_fixes: change the position or the edits and call edit_data_module again on the original document.',
            ...(hiddenFixes > 0
              ? [
                  `fixes[] does not list candidates for the ${hiddenFixes} new XSD error(s); it lists only what the document had before the edits.`,
                ]
              : []),
          ]
        : []),
      ...(referrers.length > 0
        ? [
            'referencedFromOtherObjects[] lists dmRef elements in other CSDB objects whose referredFragment is an id that the edits remove.',
          ]
        : []),
      ...(edited.reasonForUpdate
        ? [
            edited.reasonForUpdate.added
              ? `reasonForUpdate "${edited.reasonForUpdate.id}" was added to the status element and the change markup refers to it. For further edits with the SAME reason, pass marking.reasonRefId "${edited.reasonForUpdate.id}" instead of marking.reason, so that one reason is written once.`
              : `The change markup refers to the existing reasonForUpdate "${edited.reasonForUpdate.id}"; the status element was not changed.`,
            'changes[].mark tells which element got which changeType. A removed node with kept: true is still in the document, marked changeType="delete".',
          ]
        : []),
      ...edited.notes.map(toolNames),
      ...fixNotes([], summary),
      ...(write
        ? writeNotes(write, outcome)
        : [includeXml ? NOT_WRITTEN_NOTE : NOT_WRITTEN_NO_XML_NOTE]),
      ...(write && path && outcome?.written
        ? ['The file at "path" was overwritten in place.']
        : []),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

// ---------------------------------------------------------------------------
// start_revision / add_reason_for_update

/** core の関数名で書かれた文を、このサーバーのツール名に読み替える（core の notes と refusals の message） */
const toolNames = (text: string): string =>
  text
    .replace(/\bstartRevision\b/g, 'start_revision')
    .replace(/\breleaseIssue\b/g, 'release_issue')
    .replace(/\baddReasonForUpdate\b/g, 'add_reason_for_update')
    .replace(/\beditContent\b/g, 'edit_data_module');
const withToolNames = <T extends { message: string }>(refusals: T[]): T[] =>
  refusals.map((r) => ({ ...r, message: toolNames(r.message) }));

function reasonArg(v: unknown): ReasonForUpdateInput | undefined {
  return v && typeof v === 'object' ? (v as ReasonForUpdateInput) : undefined;
}

async function startRevisionTool(args: Args) {
  const { xml, path } = loadXmlWithPath(
    { path: str(args.path), xml: str(args.xml) },
    LIMITS.maxInlineXmlBytes,
  );
  const ctx: ContextOptions = {};
  const pc = makePipelineContext(ctx, { product: productArg(args.product) });
  const write = args.write === true;
  const includeXml = typeof args.includeXml === 'boolean' ? args.includeXml : !write;
  const maxFixes = int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes);
  const reason = reasonArg(args.reason);

  const before = await verifyWithFixes(xml, pc, path);
  const started = startRevision(xml, {
    issueType: str(args.issueType) as RevisionIssueType,
    ...(args.qualityAssurance !== undefined
      ? { qualityAssurance: args.qualityAssurance as 'unverified' }
      : {}),
  });
  // 理由を受け取ったら、作業中の版にした文書に続けて足す。足せなければ、版も始めない（1 つも適用しない）
  const withReason =
    started.started && reason ? addReasonForUpdate(started.xml, reason) : undefined;
  const refusals = withToolNames([...started.refusals, ...(withReason?.refusals ?? [])]);

  if (!started.started || (withReason && !withReason.added)) {
    return {
      started: false,
      ...(includeXml ? { xml } : {}),
      ...(started.previous ? { previous: started.previous } : {}),
      refusals,
      newSchemaErrors: [],
      referencedFromOtherObjects: [],
      verification: before.result.status,
      ...summarizeFixes(before, maxFixes),
      written: [],
      _notes: [
        'No in-work issue was started (all or nothing). refusals[] gives the reason; "verification" and fixes[] describe the document as it was given.',
        ...(refusals.some((r) => r.reason === 'issue-type-input-error')
          ? [
              "issueType is the user's decision (changed: changes shown with change markup; revised: reworked, no change markup; status: only the identification and status section). Ask the user; do not choose it.",
            ]
          : []),
        ...(refusals.some((r) => r.reason === 'already-in-work')
          ? [
              'The document is already an in-work issue: edit it with edit_data_module (marking) or add a reason with add_reason_for_update, and release it with release_issue.',
            ]
          : []),
        ...(refusals.some((r) =>
          [
            'quality-assurance-input-error',
            'no-quality-assurance',
            'multiple-quality-assurance',
          ].includes(r.reason),
        )
          ? [
              'qualityAssurance takes only "unverified" here, and only for a document with exactly one qualityAssurance element. Omit it to leave the QA status as written; the QA status of the released issue is stated with release_issue.',
            ]
          : []),
        ...STANDARD_NOTES,
        ...configNotes(ctx),
      ],
    };
  }

  const out = withReason?.xml ?? started.xml;
  // DM は core が返す名前。そのほか（PM など）は、path の名前の版の部分だけを書き換える
  const derived =
    started.fileName ??
    (path
      ? (() => {
          const base = path.replace(/^.*[\\/]/, '');
          const next = base.replace(/_(\d{3,4})-00(?=[_.])/, '_$1-01');
          return next !== base ? next : undefined;
        })()
      : undefined);
  const after = await verifyWithFixes(out, pc, derived ?? path);
  const added = newSchemaErrors(before.result.schema.errors, after.result.schema.errors);
  const removedIds = [...idsIn(xml)].filter((id) => !idsIn(out).has(id));
  const info = (() => {
    try {
      return readDataModuleInfo(out).identAndStatus;
    } catch {
      return undefined;
    }
  })();
  const referrers = referencesFromOtherObjects(pc, info?.dmCode, removedIds, path);

  let outcome: WriteOutcome | undefined;
  if (write) {
    if (added.length > 0) {
      outcome = {
        skipped: {
          reason: 'new-schema-errors',
          detail: `Starting the in-work issue adds ${added.length} XSD error(s) that the document did not have (newSchemaErrors[]); nothing was written.`,
        },
      };
    } else if (referrers.length > 0) {
      outcome = {
        skipped: {
          reason: 'referenced-from-other-objects',
          detail: `${referrers.length} dmRef(s) in other CSDB objects point at an id of an element that was marked changeType="delete" and is removed (referencedFromOtherObjects[]); nothing was written. Change those references first.`,
        },
      };
    } else if (!derived) {
      outcome = {
        skipped: {
          reason: 'no-csdb-dir',
          detail: 'The file name of the in-work issue could not be derived; pass path.',
        },
      };
    } else {
      // 元のファイルは変えない。path があれば同じフォルダーに、無ければ CSDB の書き込み先に、新しい名前で書く
      const source = path ? new DirectoryCsdbSource([dirname(resolve(path))]) : writableSource(ctx);
      outcome = tryWriteText(source, derived, out, {
        overwrite: args.overwrite === true,
        allowInvalid: args.allowInvalid === true,
        verification: after.result.status,
      });
    }
  }

  const summary = summarizeFixes(after, maxFixes);
  return {
    started: true,
    ...(includeXml ? { xml: out } : {}),
    previous: started.previous,
    issueInfo: started.issueInfo,
    issueType: started.issueType,
    ...(derived ? { fileName: derived } : {}),
    ...(started.qualityAssurance ? { qualityAssurance: started.qualityAssurance } : {}),
    removed: started.removed,
    ...(withReason?.reasonForUpdate ? { reasonForUpdate: withReason.reasonForUpdate } : {}),
    ...(withReason?.knownViolations ? { knownViolations: withReason.knownViolations } : {}),
    refusals: [],
    newSchemaErrors: added,
    referencedFromOtherObjects: referrers,
    verification: after.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      'An in-work issue was made from the released issue: inWork is "01", issueNumber is unchanged, issueType is the value given. The change markup and the reasons for update of the previous issue were removed (removed{}); elements marked changeType="delete" in the previous issue are gone. Only those ranges of the original text were rewritten.',
      // 元の版を変えないことは、core の notes（下の started.notes）が書く。ここでは重ねて書かない
      'Edit the in-work issue (fileName) from now on (edit_data_module with marking, add_reason_for_update). When it is ready, release it with release_issue (inWork back to "00", issueNumber + 1, issueDate, quality assurance).',
      ...(added.length > 0
        ? [
            'newSchemaErrors[] lists XSD errors that the document did not have before (usually a parent left without a required child after an element marked changeType="delete" was removed). Such a result is never written.',
          ]
        : []),
      ...(referrers.length > 0
        ? [
            'referencedFromOtherObjects[] lists dmRef elements in other CSDB objects whose referredFragment is an id that no longer exists in the in-work issue.',
          ]
        : []),
      ...started.notes.map(toolNames),
      ...(withReason?.notes ?? []).map(toolNames),
      ...fixNotes([], summary),
      ...(write
        ? writeNotes(write, outcome)
        : [includeXml ? NOT_WRITTEN_NOTE : NOT_WRITTEN_NO_XML_NOTE]),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

async function addReasonForUpdateTool(args: Args) {
  const { xml, path } = loadXmlWithPath(
    { path: str(args.path), xml: str(args.xml) },
    LIMITS.maxInlineXmlBytes,
  );
  const ctx: ContextOptions = {};
  const pc = makePipelineContext(ctx, { product: productArg(args.product) });
  const write = args.write === true;
  const includeXml = typeof args.includeXml === 'boolean' ? args.includeXml : !write;
  const maxFixes = int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes);

  const before = await verifyWithFixes(xml, pc, path);
  const result = addReasonForUpdate(xml, reasonArg(args.reason) as ReasonForUpdateInput);
  if (!result.added) {
    return {
      added: false,
      ...(includeXml ? { xml } : {}),
      refusals: withToolNames(result.refusals),
      newSchemaErrors: [],
      verification: before.result.status,
      ...summarizeFixes(before, maxFixes),
      written: [],
      _notes: [
        'Nothing was added. refusals[] gives the reason; "verification" and fixes[] describe the document as it was given.',
        ...(result.refusals.some((r) => r.reason === 'released-issue')
          ? [
              'The document is a released issue (inWork "00"): call start_revision first (it also takes "reason"), then work on the file it wrote.',
            ]
          : []),
        ...(result.refusals.some((r) => r.reason === 'reason-input-error')
          ? [
              "The text and updateReasonType of a reason are the user's decision; ask the user, do not fill them in.",
            ]
          : []),
        ...STANDARD_NOTES,
        ...configNotes(ctx),
      ],
    };
  }

  const after = await verifyWithFixes(result.xml, pc, path);
  const added = newSchemaErrors(before.result.schema.errors, after.result.schema.errors);
  let outcome: WriteOutcome | undefined;
  if (write) {
    if (added.length > 0) {
      outcome = {
        skipped: {
          reason: 'new-schema-errors',
          detail: `Adding the reason adds ${added.length} XSD error(s) that the document did not have (newSchemaErrors[]); nothing was written.`,
        },
      };
    } else if (issueMismatchSkip(after.result.status)) {
      outcome = { skipped: issueMismatchSkip(after.result.status) };
    } else if (path && readOnlySkip(path)) {
      outcome = { skipped: readOnlySkip(path) };
    } else if (path) {
      if (after.result.status.schema.state === 'invalid' && args.allowInvalid !== true) {
        outcome = {
          skipped: {
            reason: 'schema-invalid',
            detail:
              'The document was already invalid against the XSD and still is; the file was not changed. Pass allowInvalid: true to write it anyway.',
          },
        };
      } else {
        writeFileSync(path, result.xml);
        outcome = { written: path };
      }
    } else {
      const info = (() => {
        try {
          return readDataModuleInfo(result.xml).identAndStatus;
        } catch {
          return undefined;
        }
      })();
      const name = info
        ? formatDmcFileName({
            dmCode: info.dmCode,
            issueInfo: info.issueInfo,
            language: info.language,
            extension: 'XML',
          })
        : undefined;
      outcome = name
        ? tryWriteText(writableSource(ctx), name, result.xml, {
            overwrite: args.overwrite === true,
            allowInvalid: args.allowInvalid === true,
            verification: after.result.status,
          })
        : {
            skipped: {
              reason: 'no-csdb-dir',
              detail: 'The file name could not be derived from the XML; pass path instead.',
            },
          };
    }
  }

  const summary = summarizeFixes(after, maxFixes);
  return {
    added: true,
    ...(returnXml(includeXml, outcome) ? { xml: result.xml } : {}),
    reasonForUpdate: result.reasonForUpdate,
    ...(result.knownViolations ? { knownViolations: result.knownViolations } : {}),
    refusals: [],
    newSchemaErrors: added,
    verification: after.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      // 本文・版の情報・変更の印を変えていないことは、core の notes（下の result.notes）が書く。ここでは重ねて書かない
      'One reasonForUpdate was added to the status element; every other character is as it was.',
      ...result.notes.map(toolNames),
      ...fixNotes([], summary),
      ...(write
        ? writeNotes(write, outcome)
        : [includeXml ? NOT_WRITTEN_NOTE : NOT_WRITTEN_NO_XML_NOTE]),
      ...(write && path && outcome?.written
        ? ['The file at "path" was overwritten in place.']
        : []),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

// ---------------------------------------------------------------------------
// create_comment

async function createCommentTool(args: Args) {
  const ctx: ContextOptions = {};
  const index = csdbIndex(ctx);
  const input: CommentInput = {
    refs: args.refs ?? [],
    commentType: args.commentType,
    commentPriorityCode: args.commentPriorityCode,
    title: args.title,
    paragraphs: args.paragraphs,
    originator: args.originator,
    senderIdent: args.senderIdent,
    modelIdentCode: args.modelIdentCode,
    yearOfDataIssue: args.yearOfDataIssue,
    seqNumber: args.seqNumber,
    securityClassification: args.securityClassification,
    responseType: args.responseType,
    issueDate: args.issueDate,
    language: args.language as Language,
    brexDmRef: args.brexDmRef,
    issueType: args.issueType,
    remarks: args.remarks,
  };
  const resolvedIssue = buildIssue(args);
  const built = withIssueContext(resolvedIssue, () =>
    buildComment(input, { index, specDirs: specDirs(), issue: resolvedIssue.issue }),
  );
  const pc = makePipelineContext(ctx, { csdb: index });
  const v = await verifyWithFixes(built.xml, pc, built.fileName);
  const summary = summarizeFixes(
    v,
    int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes),
  );
  const write = args.write === true;
  const outcome = write
    ? tryWriteText(writableSource(ctx), built.fileName, built.xml, {
        overwrite: args.overwrite === true,
        allowInvalid: args.allowInvalid === true,
        verification: v.result.status,
      })
    : undefined;
  return {
    xml: built.xml,
    fileName: built.fileName,
    commentCode: formatCommentCode(built.commentCode),
    verification: v.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      resolvedIssue.note,
      ...built.notes,
      'commentType, commentPriorityCode, responseType and issueType are written as given; their meaning is decided by the project and its BREX, not here.',
      ...fixNotes([], summary),
      ...writeNotes(write, outcome),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

// ---------------------------------------------------------------------------
// extract_segments / apply_segments

async function extractSegmentsTool(args: Args) {
  const xml = loadXml({ path: str(args.path), xml: str(args.xml) }, LIMITS.maxInlineXmlBytes);
  const r = extractSegments(xml, {
    include: strArray(args.include) as SegmentCategory[] | undefined,
    maxSegments: typeof args.maxSegments === 'number' ? args.maxSegments : undefined,
  });
  return {
    dmCode: formatDmc(r.dmCode),
    language: r.language,
    skeletonHash: r.skeletonHash,
    counts: r.counts,
    segments: r.segments.map((s) => ({
      id: s.id,
      xpath: s.xpath,
      element: s.element,
      category: s.category,
      context: s.context,
      text: s.text,
      placeholders: s.placeholders,
    })),
    _notes: [
      ...r.notes,
      'Translate only "text". Keep every {n} placeholder exactly once (they stand for inline elements); write a literal brace as {{ or }}. This server does not translate and does not score translations.',
      'Pass skeletonHash and the translated segments (id, text) to apply_segments.',
    ],
  };
}

async function applySegmentsTool(args: Args) {
  const xml = loadXml({ path: str(args.path), xml: str(args.xml) }, LIMITS.maxInlineXmlBytes);
  const ctx: ContextOptions = {};
  const r = applySegments(xml, args.segments, {
    language: args.language as Language,
    issueInfo: args.issueInfo,
    skeletonHash: String(args.skeletonHash),
  });
  const pc = makePipelineContext(ctx);
  const v = await verifyWithFixes(r.xml, pc, r.fileName);
  const summary = summarizeFixes(
    v,
    int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes),
  );
  const write = args.write === true;
  const outcome = write
    ? tryWriteText(writableSource(ctx), r.fileName, r.xml, {
        overwrite: args.overwrite === true,
        allowInvalid: args.allowInvalid === true,
        verification: v.result.status,
      })
    : undefined;
  return {
    xml: r.xml,
    fileName: r.fileName,
    applied: r.applied,
    unapplied: r.unapplied,
    verification: v.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      ...r.notes,
      ...(r.unapplied.length > 0
        ? [
            'unapplied[] lists sentences that were not put back (the original sentence stays): unknown-id, duplicate-id, or placeholder-mismatch ({n} missing, repeated or invented).',
          ]
        : []),
      ...fixNotes([], summary),
      ...writeNotes(write, outcome),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

// ---------------------------------------------------------------------------
// release_issue

async function releaseIssueTool(args: Args) {
  const { xml, path } = loadXmlWithPath(
    { path: str(args.path), xml: str(args.xml) },
    LIMITS.maxInlineXmlBytes,
  );
  const ctx: ContextOptions = {};
  const pc = makePipelineContext(ctx, { product: productArg(args.product) });
  const write = args.write === true;
  const includeXml = typeof args.includeXml === 'boolean' ? args.includeXml : !write;
  const maxFixes = int(args.maxFixes, LIMITS.defaultMaxFixes, 1, LIMITS.maxMaxFixes);

  const before = await verifyWithFixes(xml, pc, path);
  const released = releaseIssue(xml, {
    issueDate: args.issueDate as string,
    qualityAssurance: args.qualityAssurance as QualityAssuranceInput,
    ...(args.issueType !== undefined ? { issueType: args.issueType as ReleaseIssueType } : {}),
  });

  if (!released.released) {
    const refusals = withToolNames(released.refusals);
    const has = (...reasons: string[]) => refusals.some((r) => reasons.includes(r.reason));
    return {
      released: false,
      ...(includeXml ? { xml } : {}),
      ...(released.previous ? { previous: released.previous } : {}),
      ...(released.specIssue ? { specIssue: released.specIssue } : {}),
      refusals,
      newSchemaErrors: [],
      verification: before.result.status,
      ...summarizeFixes(before, maxFixes),
      written: [],
      _notes: [
        'The issue was not released (all or nothing). refusals[] gives the reason; "verification" and fixes[] describe the document as it was given.',
        ...(has('issue-date-input-error')
          ? [
              "issueDate is the user's: ask which date the project uses as the issue date and pass it as YYYY-MM-DD. Do not fill in today's date on your own.",
            ]
          : []),
        ...(has(
          'quality-assurance-input-error',
          'no-quality-assurance',
          'multiple-quality-assurance',
        )
          ? [
              'qualityAssurance is the user\'s: ask whether the issue is unverified, verified (and how: tabtop, onobject, ttandoo), or to be left as written ("keep"). Do not choose it.',
            ]
          : []),
        ...(has('issue-type-input-error')
          ? [
              'issueType is not changed on release. It is asked for only when an in-work issue that is still "new" is released as 002 or later; then it is the user\'s decision (changed / revised / status).',
            ]
          : []),
        ...(has('not-in-work')
          ? [
              'The document is a released issue (inWork "00"). To change it, call start_revision first, edit the in-work issue, then release that.',
            ]
          : []),
        ...(has('reason-for-update-missing')
          ? [
              'Add a reason for update to the in-work issue with add_reason_for_update (ask the user for the text and the updateReasonType), then call release_issue again.',
            ]
          : []),
        ...(has('change-marks-need-issue-type')
          ? [
              'The change markup and issueType of the in-work issue do not go together for a released issue. Nothing here fixes that for you: tell the user which issueType the document has and that it carries change markup.',
            ]
          : []),
        ...released.notes.map(toolNames),
        ...STANDARD_NOTES,
        ...configNotes(ctx),
      ],
    };
  }

  const out = released.xml;
  const issueInfo = released.issueInfo!;
  // DM は core が返す名前。そのほか（PM など）は、path の名前の版の部分だけを書き換える
  const derived =
    released.fileName ??
    (path
      ? (() => {
          const base = path.replace(/^.*[\\/]/, '');
          const next = base.replace(
            /_\d{3,5}-\d{2}(?=[_.])/,
            `_${issueInfo.issueNumber}-${issueInfo.inWork}`,
          );
          return next !== base ? next : undefined;
        })()
      : undefined);
  const after = await verifyWithFixes(out, pc, derived ?? path);
  const added = newSchemaErrors(before.result.schema.errors, after.result.schema.errors);

  let outcome: WriteOutcome | undefined;
  if (write) {
    if (issueMismatchSkip(after.result.status)) {
      // 文書の版の XSD が無く、検証できていない結果は発行しない（D-45）
      outcome = { skipped: issueMismatchSkip(after.result.status) };
    } else if (after.result.status.schema.state === 'invalid') {
      // 発行では、XSD のエラーが 1 つでもある結果は書かない（allowInvalid は受け取らない。D-44 の RL-7）
      outcome = {
        skipped: {
          reason: 'schema-invalid',
          detail: `The released issue is not valid against the XSD (${after.result.status.schema.errorCount ?? '?'} error(s)); nothing was written. A released issue is never written with XSD errors: correct the in-work issue first.`,
        },
      };
    } else if (!derived) {
      outcome = {
        skipped: {
          reason: 'no-csdb-dir',
          detail: 'The file name of the released issue could not be derived; pass path.',
        },
      };
    } else {
      // 作業中の版のファイルは変えない。path があれば同じフォルダーに、無ければ CSDB の書き込み先に、新しい名前で書く
      const source = path ? new DirectoryCsdbSource([dirname(resolve(path))]) : writableSource(ctx);
      outcome = tryWriteText(source, derived, out, {
        overwrite: args.overwrite === true,
        verification: after.result.status,
      });
    }
  }

  const summary = summarizeFixes(after, maxFixes);
  return {
    released: true,
    ...(includeXml ? { xml: out } : {}),
    previous: released.previous,
    issueInfo,
    ...(released.issueType ? { issueType: released.issueType } : {}),
    issueDate: released.issueDate,
    ...(released.qualityAssurance ? { qualityAssurance: released.qualityAssurance } : {}),
    ...(released.specIssue ? { specIssue: released.specIssue } : {}),
    ...(released.knownViolations ? { knownViolations: released.knownViolations } : {}),
    ...(derived ? { fileName: derived } : {}),
    refusals: [],
    newSchemaErrors: added,
    verification: after.result.status,
    ...summary,
    written: outcome?.written ? [outcome.written] : [],
    ...(outcome?.skipped ? { writeSkipped: outcome.skipped } : {}),
    _notes: [
      // 何を発行したか、作業中の版と DML・参照を変えないことは、core の notes（下の released.notes）が書く。ここでは重ねて書かない
      'Only issueNumber, inWork and issueDate (and qualityAssurance, when asked) were rewritten; the rest of the text is the same as in the in-work issue, whose file stays in the CSDB (this server does not remove it).',
      'The checks named below are s1000d-verify check_references (dmRef / pmRef that carry issueInfo) and reconcile_dml.',
      ...(added.length > 0
        ? ['newSchemaErrors[] lists XSD errors that the in-work issue did not have.']
        : []),
      ...released.notes.map(toolNames),
      ...fixNotes([], summary),
      ...(write
        ? writeNotes(write, outcome)
        : [includeXml ? NOT_WRITTEN_NOTE : NOT_WRITTEN_NO_XML_NOTE]),
      ...STANDARD_NOTES,
      ...configNotes(ctx),
    ],
  };
}

export const toolHandlers: Record<string, ToolHandler> = {
  build_data_module: buildDataModuleTool,
  convert_manual: convertManualTool,
  apply_fixes: applyFixesTool,
  edit_data_module: editDataModuleTool,
  start_revision: startRevisionTool,
  add_reason_for_update: addReasonForUpdateTool,
  release_issue: releaseIssueTool,
  create_comment: createCommentTool,
  extract_segments: extractSegmentsTool,
  apply_segments: applySegmentsTool,
};
