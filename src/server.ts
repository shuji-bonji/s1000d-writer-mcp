/**
 * s1000d-writer-mcp の組み立て。index.ts は起動だけを担い、テストからはこの関数を直接叩く。
 */
import { McpServer, fromJsonSchema } from '@modelcontextprotocol/server';
import {
  CSDB_DIRS_ARGUMENT_REMOVED,
  LOCATIONS_INSTRUCTIONS,
  LocationError,
  locationsInstructionsPrefix,
  rejectRemovedArguments,
  CommentInputError,
  CsdbWriteConflictError,
  DraftInputError,
  SegmentsError,
  SkeletonMismatchError,
  brexIssueNotes,
  schemaIssueNotes,
  type VerificationStatus,
} from '@shuji-bonji/s1000d-core';
import { ENV, PACKAGE_INFO, SERVER_INFO, specDir } from './config.js';
import { tools } from './tools/definitions.js';
import { toolHandlers } from './tools/handlers.js';

/**
 * `initialize` の応答としてクライアントへ返す説明。README やツール説明より早く読まれる。
 *
 * 潰したい誤解:
 * 1. LLM が XML を書いて渡せると読まれること。入力は構造化された木で、XML はサーバーが組み立てる。
 * 2. 修正を自由な値で行えると読まれること。候補の外の値は適用されず rejected になる。
 * 3. 既定で CSDB に書き込むと読まれること。write: true のときだけ書く。
 * 4. 「verification が valid」を S1000D 準拠と読まれること。準拠は判定しない。
 * 5. 翻訳や訳の採点までするように読まれること。文を出し入れするだけ。
 */
const INSTRUCTIONS = `This server WRITES S1000D data modules without letting you write XML. You give a structured draft (titles, paragraphs, steps, tables, figures, references as a tree); the server numbers it (DMC, ICN, PMC, BREX reference), builds the XML, verifies it (XSD, BREX, references) and offers fixes. Every response carries "verification" (VerificationStatus) and "_notes", and ends with "_server".

It does NOT do the following:
- It does not accept XML that you wrote. build_data_module and convert_manual take a structured draft or a manual (JSON). apply_fixes, edit_data_module, start_revision, add_reason_for_update, extract_segments and apply_segments take an EXISTING document (path or xml), never one you composed. Do not make up DMCs, ICNs, the BREX reference or enumeration values: leave them to the allocation rules.
- It does not fix with values of your own. apply_fixes applies a selection only if it matches a candidate the server computes itself (the Fix.location and ONE of the candidates of s1000d-verify-mcp suggest_fixes or of this server's fixes[]). A value outside the candidates, or outside a range / pattern candidate, is not applied and comes back in rejected[]. "confidence: none" means: ask the user.
- It does not rebuild an existing data module to edit it. edit_data_module inserts, removes or moves nodes in the original text (places are location.path values; a node to insert is a draft node, not XML) and leaves every other character as it was. Without marking it changes neither the issue information nor change markup (changeType, changeMark, reasonForUpdate): a released issue (inWork "00") is refused unless the user asked for allowReleasedIssue. Do not read a data module and build it again from a draft to change it; what the reader does not return would be lost.
- It does not decide how a released data module is revised. To change a released issue by the S1000D rules: start_revision makes the in-work issue as a new file (issueType is the user's: changed / revised / status), then edit_data_module with marking adds change markup (marking.reason for the first edit of a reason, marking.reasonRefId for later edits of the same reason), and add_reason_for_update adds a reason that has no change markup (editorial change urt01, or an issue that is revised / status). The issueType, the text and type of a reason, and changeMark are never filled in: ask the user. Releasing the in-work issue (inWork "00", next issueNumber, issueDate, quality assurance) is not done here.
- It does not skip verification. XML is verified before it is returned, and the response says how far (schema-not-found and not-run are NOT "valid"). Only fixes with confidence "exact" (one candidate with a definite value) are applied automatically, up to maxFixRounds times, and they are listed in appliedFixes.
- It does not write to the CSDB unless write is true; then it writes into the FIRST CSDB folder (${ENV.csdbDirs} / "csdbDirs" in the config file), never over an existing file unless overwrite is true, and not when the XML is invalid against the XSD unless allowInvalid is true. It also does not write when the XML could not be validated because only the schemas of another S1000D issue are present (verification.schema is schema-not-found with missingIssue {needed, found}; writeSkipped.reason is "schema-issue-mismatch"); allowInvalid does not change this. In that case stop, tell the user which issue is missing, and follow the steps in _notes (download that distribution from S1000D Downloads, extract it under ${ENV.specDir}, confirm with list_schemas of s1000d-verify-mcp, run again). A missing XSD for any other reason (no distribution at all) does not stop writing. Without write the XML is only returned.
- It does not decide S1000D conformance and does not interpret severity or enumerations (commentPriorityCode, commentType, issueType, securityClassification are written as given). Explaining BREX rules is s1000d-brex-mcp, verifying and suggesting fixes in detail is s1000d-verify-mcp, reading is s1000d-reader-mcp.
- It does not translate and does not score translations. extract_segments hands out sentences with {n} placeholders and a skeletonHash; apply_segments puts the translated sentences back. Translating and scoring are yours (and other tools').
- It does not make figures and has no STE (ASD-STE100) dictionary. Figures are ICN references to original files you name; the terminology list is the user's.
- It does not ship any S1000D specification, XSD, default BREX or sample. XSD validation and the default BREX need ${ENV.specDir} (the extracted S1000D distribution) or {"specDir": "/absolute/path"} in ~/.config/s1000d-stack/config.json (for hosts that do not pass environment variables to plugins); the CSDB is found via ${ENV.csdbDirs} or "csdbDirs" in that config file (there is no argument for it); folders that do not exist are skipped and listed in _notes.
- It does not choose the S1000D issue for the project and does not convert an object to another issue. build_data_module, convert_manual and create_comment build for the "issue" argument; when it is omitted, for the default the user set (${ENV.defaultIssue}, or "defaultIssue" in the config file); with no setting, for Issue 7. _notes says which issue was used and where it came from. Existing objects are read, verified and edited in their own issue, whatever the setting is: a CSDB can hold objects of different issues.

The server keeps no state. The numbering ledger (sourceId → DMC, assetId → ICN) comes in with allocation.ledger and goes out in the response: pass it back so the same sourceId always gets the same DMC. The info codes (allocation.rules.infoCodeByKind) have no default; ask the user, because their meaning is the project's decision.

A draft the server cannot build comes back as {"error": {"code": "input-error", "path": "/body[2]/children[1]", "detail": "..."}} (not as a tool failure): fix that spot and call again. Other expected stops are "skeleton-mismatch" (the data module changed since extract_segments) and "write-conflict".

${LOCATIONS_INSTRUCTIONS} A "path" in an input folder is read but never written back: with write: true the result is returned with writeSkipped.reason "read-only-location" and the XML; only files in the CSDB are rewritten in place.

Costs: convert_manual builds and verifies every data module (about 0.1 s each with BREX); use topics to convert a part. Use includeXml: false to keep responses small.

Every response ends with "_server": {"name", "version", "core"}: the package name and version of the server that answered, and the version of @shuji-bonji/s1000d-core it has loaded. They describe the running process, not what is installed on disk. If they differ from the versions you expect (for example, a version published after the host was started), the host is still running an older process and must be restarted.`;

/** 呼び出し側が直せる、想定内の失敗。isError にせず、構造化して返す */
function expectedError(error: unknown): Record<string, unknown> | undefined {
  if (error instanceof DraftInputError || error instanceof CommentInputError) {
    return { code: 'input-error', path: error.path, detail: error.detail };
  }
  if (error instanceof SkeletonMismatchError) {
    return {
      code: error.code,
      expected: error.expected,
      actual: error.actual,
      detail: error.message,
    };
  }
  if (error instanceof SegmentsError) {
    return { code: error.code, detail: error.message };
  }
  // ツールの引数のパスが、設定した場所の外・未設定・廃止した引数。読み書きする前に断っている
  if (error instanceof LocationError) {
    return { code: error.code, path: `/${error.argument}`, detail: error.detail, ...error.extra };
  }
  if (error instanceof CsdbWriteConflictError) {
    return { code: error.code, path: error.path, detail: error.message };
  }
  return undefined;
}

/**
 * 応答の本文を JSON の文字列にする。最後の項目に、答えたサーバーの名前と版、読み込んだ core の版を足す（D-38）。
 * 成功・想定内の失敗・想定外の失敗のすべての応答がここを通る。
 */
function responseText(body: unknown): string {
  const obj =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : { result: body };
  return JSON.stringify({ ...withSchemaIssueNotes(obj), _server: SERVER_INFO }, null, 2);
}

/**
 * 応答に `verification` があり、文書の版と XSD の版に食い違いがある（または比べられなかった）とき、
 * `_notes` の先頭に注記を足す（shuji-bonji/s1000d-stack#33）。どのツールの応答も同じ文になるよう、ここで足す。
 * 行ごとに検証状態を返す convert_manual は、ハンドラーの中で足している
 */
function withSchemaIssueNotes(obj: Record<string, unknown>): Record<string, unknown> {
  const verification = obj.verification as VerificationStatus | undefined;
  const schema = verification?.schema;
  if (!schema || typeof schema !== 'object') return obj;
  // 既定 BREX にかかわる注記（版の違う既定 BREX に照合しなかった、連鎖が既定 BREX に届かなかった。#34）も、ここで足す
  const brex = verification?.brex;
  const notes = [
    ...schemaIssueNotes(schema, specDir()),
    ...(brex && typeof brex === 'object' && Array.isArray(brex.unresolved)
      ? brexIssueNotes(brex)
      : []),
  ];
  if (notes.length === 0) return obj;
  const existing = Array.isArray(obj._notes) ? (obj._notes as unknown[]) : [];
  return { ...obj, _notes: [...notes, ...existing] };
}

export function buildServer(): McpServer {
  const server = new McpServer(
    { name: PACKAGE_INFO.name, version: PACKAGE_INFO.version },
    // 場所が未設定なら、先頭に IMPORTANT — NOT CONFIGURED を置く（接続ごとに設定を読み直す）
    { instructions: locationsInstructionsPrefix() + INSTRUCTIONS },
  );
  for (const tool of tools) {
    const handler = toolHandlers[tool.name];
    if (!handler) throw new Error(`No handler registered for tool: ${tool.name}`);
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        annotations: tool.annotations,
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema),
      },
      async (args) => {
        try {
          // 廃止した引数は、黙って無視せずに断る（別の CSDB を読んだ・書いたと気づかれないため）
          rejectRemovedArguments(args as Record<string, unknown>, {
            csdbDirs: CSDB_DIRS_ARGUMENT_REMOVED,
          });
          const result = await handler(args as Record<string, unknown>);
          return { content: [{ type: 'text' as const, text: responseText(result) }] };
        } catch (error) {
          const expected = expectedError(error);
          if (expected) {
            return {
              content: [
                {
                  type: 'text' as const,
                  text: responseText({ error: expected, _notes: ['Nothing was written.'] }),
                },
              ],
            };
          }
          const message = error instanceof Error ? error.message : String(error);
          return {
            content: [{ type: 'text' as const, text: responseText({ error: message }) }],
            isError: true,
          };
        }
      },
    );
  }
  return server;
}
