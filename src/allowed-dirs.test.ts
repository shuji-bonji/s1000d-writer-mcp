/**
 * 許可したフォルダー（S1000D_ALLOWED_DIRS）と、誤りの文にファイルの中身を入れないことを確かめる。
 * 一時フォルダーに「許可した場所」（A）と「外」（OUT）を作り、環境変数を切り替えてツールを呼ぶ。
 */
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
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
  delete process.env.S1000D_ALLOWED_DIRS;
  process.env.S1000D_CONFIG = join(tmpdir(), 's1000d-no-config.json');
  root = mkdtempSync(join(tmpdir(), 's1000d-allowed-'));
  A = mkdtempSync(join(root, 'a-'));
  OUT = mkdtempSync(join(root, 'out-'));
  writeFileSync(join(OUT, 'secret.txt'), `${SECRET}=value <x attr\n& ${SECRET}_TAIL\n`);
  const server = buildServer();
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  client = new Client({ name: 'allowed-dirs-test', version: '0.0.0' });
  await client.connect(ct);
});
afterEach(() => {
  delete process.env.S1000D_ALLOWED_DIRS;
});
afterAll(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

/** 許可した場所を A にする */
const restrict = () => {
  process.env.S1000D_ALLOWED_DIRS = A;
};

/** 外のパスを断った応答の形 */
function expectRefused(r: Awaited<ReturnType<typeof call>>, argument: string, given: string) {
  expect(r.isError).toBe(false);
  expect(r.data.error.code).toBe('outside-allowed-dirs');
  expect(r.data.error.reason).toBe('OUTSIDE_ALLOWED_DIRS');
  expect(r.data.error.path).toBe(`/${argument}`);
  expect(r.data.error.detail).toContain(given);
  expect(r.data.error.allowedDirs).toHaveLength(1);
  expect(r.text).not.toContain(SECRET);
}

/** fixtures の DM を、指定したフォルダーに写す */
const copyDm = (name: string, dir: string, from = join(fixtures, name)) => {
  const p = join(dir, name);
  copyFileSync(from, p);
  return p;
};
void existsSync;
void readFileSync;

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

/** 素材の 1 つ目の原本を、外の secret.txt の絶対パスにしたマニュアル（他の素材は A に置く） */
function manualWithOutsideAsset(): string {
  const m = JSON.parse(readFileSync(MANUAL, 'utf8')) as {
    assets: { source: { path: string } }[];
  };
  m.assets[0]!.source.path = join(OUT, 'secret.txt');
  const p = join(A, 'manual.json');
  writeFileSync(p, JSON.stringify(m));
  return p;
}

describe('S1000D_ALLOWED_DIRS（writer）', () => {
  it('外の path を断る（xml と一緒に渡して書き戻させる場合も）', async () => {
    restrict();
    const p = copyDm(DM, OUT, DM_FROM);
    expectRefused(await call('extract_segments', { path: p }), 'path', p);
    const before = readFileSync(p, 'utf8');
    expectRefused(
      await call('add_reason_for_update', {
        path: p,
        xml: before,
        reason: { text: 'test', updateReasonType: 'urt01' },
        write: true,
      }),
      'path',
      p,
    );
    expect(readFileSync(p, 'utf8')).toBe(before);
  });

  it('外の csdbDirs（書き先）を断り、フォルダーを作らない', async () => {
    restrict();
    const dest = join(OUT, 'new', 'csdb');
    const manual = join(A, 'm-csdb.json');
    copyFileSync(MANUAL, manual);
    const r = await call('convert_manual', {
      manualPath: manual,
      allocation: allocation(),
      securityClassification: '01',
      responsiblePartnerCompany: 'K0001',
      assetBaseDir: A,
      csdbDirs: [dest],
      write: true,
    });
    expectRefused(r, 'csdbDirs/0', dest);
    expect(existsSync(join(OUT, 'new'))).toBe(false);
  });

  it('素材の原本が外なら、何も複写しない', async () => {
    restrict();
    const dest = join(A, 'csdb');
    const r = await call('convert_manual', {
      manualPath: manualWithOutsideAsset(),
      allocation: allocation(),
      securityClassification: '01',
      responsiblePartnerCompany: 'K0001',
      csdbDirs: [dest],
      write: true,
      allowInvalid: true,
    });
    expect(r.data.error.code).toBe('outside-allowed-dirs');
    expect(r.data.error.path).toMatch(/^\/manual\/assets\/.+\/source\/path$/);
    expect(r.text).not.toContain(SECRET);
    expect(existsSync(dest)).toBe(false);
  });

  it('外の manualPath・assetBaseDir を断る', async () => {
    restrict();
    const base = {
      allocation: allocation(),
      securityClassification: '01',
      responsiblePartnerCompany: 'K0001',
    };
    expectRefused(
      await call('convert_manual', { ...base, manualPath: MANUAL }),
      'manualPath',
      MANUAL,
    );
    const manual = join(A, 'm.json');
    copyFileSync(MANUAL, manual);
    expectRefused(
      await call('convert_manual', { ...base, manualPath: manual, assetBaseDir: OUT }),
      'assetBaseDir',
      OUT,
    );
  });
});

describe('ファイルの中身を誤りの文に入れない（設定によらない）', () => {
  it('JSON でない manualPath の誤りの文に、ファイルの先頭が入らない', async () => {
    const r = await call('convert_manual', {
      manualPath: join(OUT, 'secret.txt'),
      allocation: allocation(),
      securityClassification: '01',
      responsiblePartnerCompany: 'K0001',
    });
    expect(r.text).toMatch(/is not valid JSON/);
    expect(r.text).not.toContain('PROBE');
  });

  it('XML でない path の誤りの文に、中身が入らない', async () => {
    const r = await call('extract_segments', { path: join(OUT, 'secret.txt') });
    expect(r.text).not.toContain(SECRET);
  });
});
