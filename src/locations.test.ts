/**
 * 起動時に設定した場所（S1000D_CSDB_DIR・S1000D_INPUT_DIRS）と、誤りの文にファイルの中身を入れないことを確かめる。
 * 一時フォルダーに CSDB（C）・入力の置き場所（A）・外（OUT）を作り、環境変数を切り替えてツールを呼ぶ。
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { buildServer } from './server.js';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');

let client: Client;
let root: string;
let A: string;
let C: string;
let OUT: string;

async function call(name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: args });
  const text =
    (res.content as { type: string; text: string }[]).find((c) => c.type === 'text')?.text ?? '{}';
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text };
  }
  return { isError: res.isError === true, text, data: data as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const SECRET = 'PROBE_SECRET_7f3a';

beforeAll(async () => {
  delete process.env.S1000D_SPEC_DIR;
  delete process.env.S1000D_CSDB_DIR;
  delete process.env.S1000D_INPUT_DIRS;
  delete process.env.S1000D_ALLOWED_DIRS;
  process.env.S1000D_CONFIG = join(tmpdir(), 's1000d-no-config.json');
  root = realpathSync(mkdtempSync(join(tmpdir(), 's1000d-locations-')));
  A = mkdtempSync(join(root, 'a-'));
  C = mkdtempSync(join(root, 'csdb-'));
  OUT = mkdtempSync(join(root, 'out-'));
  writeFileSync(join(OUT, 'secret.txt'), `${SECRET}=value <x attr\n& ${SECRET}_TAIL\n`);
  const server = buildServer();
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  client = new Client({ name: 'locations-test', version: '0.0.0' });
  await client.connect(ct);
});
afterEach(() => {
  delete process.env.S1000D_CSDB_DIR;
  delete process.env.S1000D_INPUT_DIRS;
  delete process.env.S1000D_ALLOWED_DIRS;
});
afterAll(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

/** CSDB を C、入力の置き場所を A にする */
const configure = () => {
  process.env.S1000D_CSDB_DIR = C;
  process.env.S1000D_INPUT_DIRS = A;
};

/** 場所の検査で断った応答の形 */
function expectRefused(
  r: Awaited<ReturnType<typeof call>>,
  code: string,
  argument: string,
  given?: string,
) {
  expect(r.isError).toBe(false);
  expect(r.data.error.code).toBe(code);
  expect(r.data.error.path).toBe(`/${argument}`);
  if (given !== undefined) expect(r.data.error.detail).toContain(given);
  expect(r.text).not.toContain(SECRET);
}

/** fixtures の DM を、指定したフォルダーに写す */
const copyDm = (name: string, dir: string, from = join(fixtures, name)) => {
  const p = join(dir, name);
  copyFileSync(from, p);
  return p;
};

const DM = 'DMC-KENBAIKI-A-10-20-00-00A-040A-D_002-01_JA-JP.XML';
const DM_FROM = join(fixtures, 'csdb', DM);
const MANUAL = join(fixtures, 'kenbaiki.manual.json');

const allocation = () => ({
  modelIdentCode: 'KENBAIKI',
  systemDiffCode: 'A',
  rules: {
    sns: { systemCode: '10', subSystemCode: '2', subSubSystemCode: '0', assyCode: '00' },
    infoCodeByKind: {
      descript: { infoCode: '040', infoCodeVariant: 'A' },
      proced: { infoCode: '520', infoCodeVariant: 'A' },
      process: { infoCode: '130', infoCodeVariant: 'A' },
      fault: { infoCode: '411', infoCodeVariant: 'A' },
    },
    itemLocationCode: 'D',
  },
  icn: { cageCode: 'K0001', next: 1 },
});

/** 素材の 1 つ目の原本を、外の secret.txt の絶対パスにしたマニュアル（A に置く） */
function manualWithOutsideAsset(): string {
  const m = JSON.parse(readFileSync(MANUAL, 'utf8')) as {
    assets: { source: { path: string } }[];
  };
  m.assets[0]!.source.path = join(OUT, 'secret.txt');
  const p = join(A, 'manual.json');
  writeFileSync(p, JSON.stringify(m));
  return p;
}

const base = () => ({
  allocation: allocation(),
  securityClassification: '01',
  responsiblePartnerCompany: 'K0001',
});
const reason = { text: 'test', updateReasonType: 'urt01' };

describe('起動時に設定した場所（writer）', () => {
  it('何も設定しないときは、path・manualPath を locations-not-set で断る', async () => {
    const p = copyDm(DM, OUT, DM_FROM);
    expectRefused(await call('extract_segments', { path: p }), 'locations-not-set', 'path');
    expectRefused(
      await call('convert_manual', { ...base(), manualPath: MANUAL }),
      'locations-not-set',
      'manualPath',
    );
  });

  it('外の path を断る（xml と一緒に渡して書き戻させる場合も）', async () => {
    configure();
    const p = copyDm(DM, OUT, DM_FROM);
    expectRefused(await call('extract_segments', { path: p }), 'outside-locations', 'path', p);
    const before = readFileSync(p, 'utf8');
    expectRefused(
      await call('add_reason_for_update', { path: p, xml: before, reason, write: true }),
      'outside-locations',
      'path',
      p,
    );
    expect(readFileSync(p, 'utf8')).toBe(before);
  });

  it('入力の置き場所の path は読むが書き戻さない（read-only-location、XML を返す）', async () => {
    configure();
    mkdirSync(join(A, 'dm'), { recursive: true });
    const p = copyDm(DM, join(A, 'dm'), DM_FROM);
    const before = readFileSync(p, 'utf8');
    const r = await call('add_reason_for_update', {
      path: `dm/${DM}`,
      reason,
      write: true,
      allowInvalid: true,
    });
    expect(r.data.error).toBeUndefined();
    expect(r.data.writeSkipped.reason).toBe('read-only-location');
    expect(typeof r.data.xml).toBe('string');
    expect(r.data.written).toEqual([]);
    expect(readFileSync(p, 'utf8')).toBe(before);
  });

  it('CSDB の中の path は、その場で書き戻す', async () => {
    configure();
    const p = copyDm(DM, C, DM_FROM);
    const before = readFileSync(p, 'utf8');
    const r = await call('add_reason_for_update', {
      path: p,
      reason,
      write: true,
      allowInvalid: true,
    });
    expect(r.data.error).toBeUndefined();
    expect(r.data.written).toEqual([p]);
    expect(readFileSync(p, 'utf8')).not.toBe(before);
  });

  it('廃止した csdbDirs は argument-removed で断り、フォルダーを作らない', async () => {
    configure();
    const dest = join(OUT, 'new', 'csdb');
    const manual = join(A, 'm-csdb.json');
    copyFileSync(MANUAL, manual);
    const r = await call('convert_manual', {
      ...base(),
      manualPath: manual,
      assetBaseDir: A,
      csdbDirs: [dest],
      write: true,
    });
    expectRefused(r, 'argument-removed', 'csdbDirs');
    expect(existsSync(join(OUT, 'new'))).toBe(false);
  });

  it('素材の原本が外なら、何も複写しない', async () => {
    configure();
    const before = readdirSync(C);
    const r = await call('convert_manual', {
      ...base(),
      manualPath: manualWithOutsideAsset(),
      write: true,
      allowInvalid: true,
    });
    expect(r.data.error.code).toBe('outside-locations');
    expect(r.data.error.path).toMatch(/^\/manual\/assets\/.+\/source\/path$/);
    expect(r.text).not.toContain(SECRET);
    expect(readdirSync(C)).toEqual(before);
  });

  it('外の manualPath・assetBaseDir を断る。manualPath の相対パスは置き場所を基準に解く', async () => {
    configure();
    expectRefused(
      await call('convert_manual', { ...base(), manualPath: MANUAL }),
      'outside-locations',
      'manualPath',
      MANUAL,
    );
    copyFileSync(MANUAL, join(A, 'm.json'));
    expectRefused(
      await call('convert_manual', { ...base(), manualPath: 'm.json', assetBaseDir: OUT }),
      'outside-locations',
      'assetBaseDir',
      OUT,
    );
  });

  it('instructions は、未設定なら IMPORTANT — NOT CONFIGURED で始まる', async () => {
    expect(client.getInstructions()).toMatch(/^IMPORTANT — NOT CONFIGURED/);
  });
});

describe('ファイルの中身を誤りの文に入れない', () => {
  it('JSON でない manualPath の誤りの文に、ファイルの先頭が入らない', async () => {
    process.env.S1000D_INPUT_DIRS = OUT;
    const r = await call('convert_manual', { ...base(), manualPath: join(OUT, 'secret.txt') });
    expect(r.text).toMatch(/is not valid JSON/);
    expect(r.text).not.toContain('PROBE');
  });

  it('XML でない path の誤りの文に、中身が入らない', async () => {
    process.env.S1000D_INPUT_DIRS = OUT;
    const r = await call('extract_segments', { path: join(OUT, 'secret.txt') });
    expect(r.text).not.toContain(SECRET);
  });
});
