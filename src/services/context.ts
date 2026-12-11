/**
 * 検証と書き込みに使うもの（CSDB の索引、XSD の検証器、BREX の解決器、書き込み先）をまとめて作る。
 * 探索・検証・組み立ての処理はすべて s1000d-core。ここは環境変数とツール引数の解釈だけ。
 * writer は自分が書いたファイルを次の呼び出しで読むので、CSDB の索引は呼び出しごとに作り直す（キャッシュしない）。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  resolveReadPath,
  CsdbIndex,
  DirectoryCsdbSource,
  createDirectoryBrexResolver,
  findSchemaDirs,
  type BrexResolver,
  type SchemaDir,
} from '@shuji-bonji/s1000d-core';
import { Libxml2SchemaValidator } from '@shuji-bonji/s1000d-core/xsd-libxml2';
import {
  ENV,
  csdbDirs,
  specDir,
  specDirHint,
  stackConfig,
  stackConfigWarnings,
} from '../config.js';

/**
 * 0.32.0 系の core に合わせ、ツール引数の `csdbDirs`（extraDirs）は廃止した。CSDB は起動時の設定
 * （S1000D_CSDB_DIR・設定ファイルの csdbDirs）だけで決める。関数の形は呼び出し側を変えないために残す
 */
export type ContextOptions = Record<string, never>;

function existingDirs(dirs: string[]): string[] {
  return [...new Set(dirs.filter((d) => existsSync(d) && statSync(d).isDirectory()))];
}

/** CSDB として指定されたフォルダーの並び（S1000D_CSDB_DIR・設定ファイルの csdbDirs） */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 呼び出し側の形を変えないため
function requestedCsdbDirs(_options: ContextOptions): string[] {
  return csdbDirs();
}

/** CSDB として探すフォルダー（S1000D_CSDB_DIR・設定ファイル）。存在するものだけ */
export function csdbSearchDirs(options: ContextOptions = {}): string[] {
  return existingDirs(requestedCsdbDirs(options));
}

/** 書き込み先のフォルダー（設定の CSDB の最初のフォルダー）。まだ存在しなくてもよい */
export function writeDir(options: ContextOptions = {}): string | undefined {
  return requestedCsdbDirs(options)[0];
}

/** 使わなかったフォルダーの注記（無ければ空）。書き込み先（1 件目）はまだ無くてよいので、そう書き分ける */
export function missingCsdbDirsNotes(options: ContextOptions = {}): string[] {
  const requested = [...new Set(requestedCsdbDirs(options))];
  const missing = requested.filter((d) => !(existsSync(d) && statSync(d).isDirectory()));
  if (missing.length === 0) return [];
  const from = `${ENV.csdbDirs} / the config file`;
  const notes: string[] = [];
  const [first, ...rest] = missing;
  if (first === requested[0]) {
    notes.push(
      `The write folder (the first CSDB folder from ${from}) does not exist yet: ${first}. It is not searched; it is created when write is true.`,
    );
  } else rest.unshift(first!);
  if (rest.length > 0)
    notes.push(
      `These CSDB folders from ${from} do not exist or are not folders, and were not searched: ${rest.join(', ')}`,
    );
  return notes;
}

/** 書き込み先 */
export function writableSource(options: ContextOptions = {}): DirectoryCsdbSource | undefined {
  const dir = writeDir(options);
  return dir ? new DirectoryCsdbSource([dir]) : undefined;
}

/** BREX を探すフォルダー（CSDB ＋ 配布物） */
export function brexSearchDirs(options: ContextOptions = {}): string[] {
  const spec = specDir();
  return existingDirs([...csdbSearchDirs(options), ...(spec ? [spec] : [])]);
}

let validator: Libxml2SchemaValidator | undefined;
export function schemaValidator(): Libxml2SchemaValidator {
  validator ??= new Libxml2SchemaValidator();
  return validator;
}
export function disposeValidator(): void {
  validator?.dispose();
  validator = undefined;
}

const schemaDirCache = new Map<string, SchemaDir[]>();
/** `S1000D_SPEC_DIR` の下の xml_schema_flat/（データ辞書の写しは除く）。未設定なら空 */
export function schemaDirs(): SchemaDir[] {
  const spec = specDir();
  if (!spec || !existsSync(spec)) return [];
  // 利用者が優先すると選んだ XSD のフォルダー（S1000D_SCHEMA_DIR か、設定ファイルの schemaDirs）
  const preferred = stackConfig().schemaDirs ?? [];
  const key = [spec, ...preferred].join('\0');
  let dirs = schemaDirCache.get(key);
  if (!dirs) {
    dirs = findSchemaDirs([spec], { preferred }).filter(
      (d) => !/(^|[\\/])data_dictionary[^\\/]*[\\/]/i.test(d.dir),
    );
    schemaDirCache.set(key, dirs);
  }
  return dirs;
}

/** CSDB の索引（呼び出しごとに作る）。フォルダーが無ければ undefined */
export function csdbIndex(options: ContextOptions = {}): CsdbIndex | undefined {
  const dirs = csdbSearchDirs(options);
  return dirs.length === 0 ? undefined : CsdbIndex.fromDirs(dirs);
}

export function clearCaches(): void {
  schemaDirCache.clear();
}

export function brexResolver(options: ContextOptions = {}): BrexResolver {
  return createDirectoryBrexResolver(brexSearchDirs(options));
}

/** 既定 BREX を探すフォルダー（組み立てのとき brexDmRef が決まらなければ使う） */
export function specDirs(): string[] {
  const spec = specDir();
  return spec && existsSync(spec) ? [spec] : [];
}

export function configNotes(options: ContextOptions = {}): string[] {
  const notes: string[] = [...stackConfigWarnings(), ...missingCsdbDirsNotes(options)];
  if (!specDir()) {
    notes.push(
      `${ENV.specDir} is not set: verification.schema is reported as schema-not-found and the default BREX cannot be located. ${specDirHint()}`,
    );
  } else if (schemaDirs().length === 0) {
    notes.push(
      `No xml_schema_flat/ folder (containing brex.xsd) was found under ${ENV.specDir}=${specDir()}.`,
    );
  }
  if (csdbSearchDirs(options).length === 0) {
    notes.push(
      `No CSDB folders: set ${ENV.csdbDirs}, or add "csdbDirs" to ${stackConfig().configPath} (tell the user; there is no argument for it). References cannot be resolved, BREX in the CSDB cannot be found, and nothing can be written.`,
    );
  }
  return notes;
}

/** 引数のパスを、入力の置き場所（S1000D_INPUT_DIRS）か CSDB の中の絶対パスに解く。外・未設定なら LocationError */
export function resolvePathArg(path: string, pathArg = 'path'): string {
  return resolveReadPath(path.trim(), pathArg);
}

/**
 * データモジュールの入力（パスか XML 文字列）を XML 文字列にする。`pathArg` は誤りのときに返す引数の名前。
 * `path` は解いた絶対パス（相対パスで渡されたときも）。書き戻す前に、CSDB の中か（isInCsdb）を確かめること
 */
export function loadXmlWithPath(
  input: { path?: string; xml?: string },
  maxBytes: number,
  pathArg = 'path',
): { xml: string; path?: string } {
  // path は、設定した場所の外なら、有無も確かめずに断る。xml と一緒に渡されたときも確かめる（path へ書き戻すため）
  const path =
    input.path !== undefined && input.path.trim() !== ''
      ? resolvePathArg(input.path, pathArg)
      : undefined;
  if (input.xml !== undefined && input.xml.trim() !== '') {
    if (Buffer.byteLength(input.xml, 'utf8') > maxBytes)
      throw new Error(`Inline XML exceeds ${maxBytes} bytes`);
    return { xml: input.xml, path };
  }
  if (path !== undefined) {
    if (!existsSync(path)) throw new Error(`File not found: ${input.path}`);
    return { xml: readFileSync(path, 'utf8'), path };
  }
  throw new Error(`Either "${pathArg}" or "xml" is required`);
}

/** `loadXmlWithPath` の XML だけ */
export function loadXml(
  input: { path?: string; xml?: string },
  maxBytes: number,
  pathArg = 'path',
): string {
  return loadXmlWithPath(input, maxBytes, pathArg).xml;
}
