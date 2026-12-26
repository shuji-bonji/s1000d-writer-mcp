# @shuji-bonji/s1000d-writer-mcp

**English** | [日本語](./README.ja.md)

An MCP server that lets an LLM create S1000D® data modules without writing XML. The LLM passes a structured draft and numbering rules; the server builds the XML, verifies it against the XSD, the BREX and the references, and applies automatically only the fixes that have exactly one candidate (`exact`). A fix with several candidates is applied only from a selection, and a value outside the candidates is never accepted. By default nothing is written.

> [!IMPORTANT]
> This is a personal project and is not affiliated with ASD (Aerospace, Security and Defence Industries Association of Europe). S1000D® is a registered trademark of ASD.
> The S1000D specification, XML schemas, default BREX and official samples are not included in any package or repository, because their terms of use do not grant redistribution. Obtain them from [s1000d.org](https://s1000d.org/) and point the `S1000D_SPEC_DIR` environment variable at the extracted folder.

## What it does

| Tool | Description |
|---|---|
| `build_data_module` | Builds a data module from one draft (descript, proced, process, fault or PM) and numbering rules. The DMC, ICN and issue come from the ledger (`ledger`) and the CSDB, and the same `sourceId` always gets the same DMC. After building, it verifies the XSD, BREX and references, and applies only `exact` fixes, up to `maxFixRounds` rounds. The remaining fixes are returned in `fixes[]` with their candidates |
| `convert_manual` | Converts an experiential manual ([`@shuji-bonji/experiential-manual-model`](https://www.npmjs.com/package/@shuji-bonji/experiential-manual-model)) into one data module per topic plus a publication module. Descriptions, procedures and fault isolation map directly; a screen flow becomes one process data module plus one procedure per screen. When the manual has table-of-contents groups (`topicGroups`), the PM nests the topics inside one `pmEntry` per group. References between DMs, the PM and ICNs are resolved on top of the CSDB overlaid with the DMs just built and the ICN originals found on disk. What the conversion cannot represent is returned in `notRepresented` as counts |
| `apply_fixes` | Applies the fixes you chose from the candidates in `fixes[]`. A selection must be a copy of a candidate; a value outside the candidates, or one that does not fit a range, goes to `rejected` with a reason. It re-verifies after applying |
| `edit_data_module` | Changes the structure of an existing procedural or descriptive data module: inserts, removes or moves a node. Places are `location.path` values, and a node to insert is a draft node (`step`, `para`, `admonition`, `listItem`). Only the edited ranges of the original text are rewritten; every other character stays as it was. Without `marking` it changes neither the issue information nor change markup (`changeType` and so on), so a released issue (`inWork` "00") is refused unless `allowReleasedIssue: true`. With `marking` it adds change markup on an in-work issue: an inserted node gets `changeType="add"`, a removed node is kept with `changeType="delete"`, a move within the same parent marks the parent `changeType="modify"`. `marking.reason` adds the reason for update the markup refers to; `marking.reasonRefId` refers to one that is already there. A result with XSD errors that the edits introduced is not written |
| `start_revision` | Starts an in-work issue of a released data module: `inWork` becomes "01", `issueNumber` stays, `issueType` is the value you give (`changed`, `revised`, `status`; it is never chosen for you). The change markup and the reasons for update of the previous issue are removed, and elements marked `changeType="delete"` are taken out. The released issue is not changed: the in-work issue is written as a new file. An optional `reason` adds one reason for update in the same call, and `qualityAssurance: "unverified"` sets the QA status back to unverified. Releasing the issue is done with `release_issue` |
| `release_issue` | Releases an in-work data module or publication module: `issueNumber` goes up by one, `inWork` becomes "00", and `issueDate` is the date you give. `issueDate` and `qualityAssurance` (`unverified`, a verification method, or `keep`) are required and never filled in for you. The in-work issue is not changed: the released issue is written as a new file. A result with any XSD error is not written. Refused before anything is changed: change markup with an `issueType` that may not carry it in the S1000D issue of the document, or an issue 002 or later that is not `changed` and has no reason for update. Data management lists and references from other objects are not updated |
| `add_reason_for_update` | Adds one reason for update (`reasonForUpdate`) to the status element of an in-work data module and nothing else: the content is not touched and no change markup is added. For changes that have no change markup: an editorial change (`urt01`), or an issue whose `issueType` is `revised` or `status` |
| `create_comment` | Builds a comment data module (`comment`) and verifies it. The sequence number is the next one in the CSDB |
| `extract_segments` | Takes the sentences a person reads out of a data module (titles, paragraphs, steps, warnings, table cells, figure captions) so they can be translated. Inline elements are replaced by `{1}`, `{2}` placeholders, and `skeletonHash` is returned |
| `apply_segments` | Puts translated sentences back into the data module they were taken from. The DMC stays the same and only the language changes. It stops with `skeleton-mismatch` when the data module changed after extraction |

### Write rules

- **Nothing is written by default.** Only with `write: true` does the server write `DMC-….XML` into the first CSDB folder (`S1000D_CSDB_DIR` or `csdbDirs` in the config file). With no destination it writes nothing and returns the reason (`no-csdb-dir`).
- A file with the same name is not overwritten (`write-conflict`) unless `overwrite: true` is passed.
- XML that violates the XSD is not written (`schema-invalid`) unless `allowInvalid: true` is passed. `schema-not-found` (no XSD available) is not a violation; the file is written as unverified.
- One exception: nothing is written when only the XSD of another issue is present (`schema-issue-mismatch`) — for example, when only the Issue 7 distribution is installed and a document for Issue 4.2 is built or edited. `verification.schema.missingIssue` (for example `{ "needed": "4.2", "found": ["7"] }`) names the missing issue, and `_notes` gives the steps to get that distribution and put it under `S1000D_SPEC_DIR`. `allowInvalid: true` does not change this. The XML is still returned in the response.
- With `write: true`, `convert_manual` also copies the original assets under their ICN file names.

### What is fixed automatically

Only a fix whose `confidence` is `exact` and which has exactly one candidate is applied (for example, replacing a value when the BREX allows a single responsible company, or removing an element the BREX forbids). `several` (more than one candidate, or a value given as a range) and `none` are not applied and are returned in `fixes[]`. The user chooses, and the server never fixes with a value outside the candidates. Each applied fix is returned in `appliedFixes[]` with the values before and after.

### Verification status (`verification`)

Every response carries the verification status of the XSD, the BREX and the references. A missing XSD is reported as `schema-not-found` and a skipped step as `not-run`; neither is `valid`. The server reports the result of verification only: it does not judge conformance to S1000D and does not interpret severity.

### Input errors

A mistake in the draft or the numbering rules is returned not as `isError` but as `error: { code: "input-error", path, detail }`. `path` is the location of the mistake (for example `/body[1]` or `/allocation/rules/infoCodeByKind/proced`). Fix it and call again.

## What it does not do

> [!WARNING]
> - **It does not accept XML written by an LLM.** It builds only from a draft. The tools that take existing XML are `apply_fixes`, `edit_data_module`, `extract_segments` and `apply_segments`. Only `edit_data_module` changes the structure of the document, and the content to add is given as draft nodes, not as XML.
> - **It does not fix with a value outside the candidates.** There is no entry point for writing a free value.
> - **It does not skip verification.** A built XML is always verified before it is returned.
> - **It does not judge conformance to S1000D or interpret severity.** Read the violations in `s1000d-verify-mcp` and the explanation of BREX rules in `s1000d-brex-mcp`.
> - **It does not translate.** It only takes sentences out and puts them back. The LLM or a person translates.
> - **It does not create illustrations or judge Simplified Technical English (STE).** For an illustration it only allocates an ICN and inserts the reference.
> - What a data module cannot represent, such as hotspot coordinates or part of `scopeRefs` in an experiential manual, is reported in `notRepresented` and never dropped silently.
> - `convert_manual` does not build the data module of a topic whose `prerequisites` list an item without an identifier (`natoStockNumber` or `manufacturerCode`) or without `quantity`. That row of `dataModules[]` carries `error` (`input-error`, with the path of the item); the other data modules are still built. S1000D requires an identifier and a quantity for each item, and leaving the item out would write `noSupplies`, which reads as "nothing is required".
> - It does not create an ACT, CCT or PCT. Applicability relies on the `applic` of the draft and an existing applicability repository. When a draft given to `build_data_module` has no `applic`, the server does not build it and returns `input-error` (`path` is `/applic`). The server does not decide applicability, so give at least `applic.displayText` (`convert_manual` uses `defaultApplic`, by default the display text "All", for topics without `scopeRefs`).

## Configuration

| Environment variable | Meaning |
|---|---|
| `S1000D_SPEC_DIR` | The folder where you extracted the S1000D distribution you obtained. The XSDs (`xml_schema_flat/`) and the default BREX are searched under it |
| `S1000D_CSDB_DIR` | The folder holding the project's data modules. Several can be given, separated by `:` (`;` on Windows). The BREX chain, reference targets and existing issues are searched here, and the first folder is the write destination |
| `S1000D_DEFAULT_ISSUE` | The default S1000D issue for new objects (`build_data_module`, `convert_manual`, `create_comment`), written like `"4.2"` or `"4.1.A"`. It is used when the argument `issue` is omitted. Without it, new objects are built for Issue 7 |
| `S1000D_INPUT_DIRS` | Input folders: folders outside the CSDB whose files tools may read (`path`, `manualPath`, `assetBaseDir` and the original files of assets). Read only; the server never writes back into them. Several folders can be given, separated by `:` (`;` on Windows). It can also be set with `inputDirs` in the config file |
| `S1000D_HTTP_TOKEN` | The token required when started with `--http` (at least 16 characters). When set, requests to the MCP endpoint must carry `Authorization: Bearer <token>`. It is required when `--host` is not a loopback address |

There is no tool argument for folders: the CSDB and the input folders are set only here (or in the config file). Since 0.21.0, passing `csdbDirs` returns `argument-removed`. Path arguments (`path`, `manualPath`, `assetBaseDir` and the original files of assets) take an absolute path or a path relative to an input folder or the CSDB (for example `dm/DMC-….XML`), and must be inside one of them. When neither is set, every call that takes a path is refused with `locations-not-set`, and the server says so at startup and at the top of its instructions; calls that pass the document as `xml` still work. CSDB folders that do not exist are skipped and listed in `_notes` of the response. There is no tool that lists or searches the input folders: the LLM uses paths the user gives, or that a manual names.

### Config file (when environment variables are not passed, such as a Claude Desktop plugin)

When `S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` are not set, the server reads the config file `~/.config/s1000d-stack/config.json` (under `XDG_CONFIG_HOME` if set; the location can be changed with `S1000D_CONFIG`). Claude Desktop does not pass environment variables to a server installed as a plugin, so write the settings here in that case.

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/your/csdb"],
  "defaultIssue": "4.2"
}
```

`defaultIssue` is the default S1000D issue for new objects (optional; the environment variable is `S1000D_DEFAULT_ISSUE`). Write it as a string.

- The issue is decided in this order: the tool argument `issue`, `S1000D_DEFAULT_ISSUE`, `defaultIssue` in the config file, the built-in default (Issue 7). `_notes` of the response says which issue was used and where it came from.
- A value that is not an issue (`"Issue 4.2"`, the number `4.2`) is not used: the object is built for Issue 7, and `_notes` reports the setting as wrong.
- When the distribution of the configured issue is not present, the XML is built but not validated and not written (`schema-issue-mismatch`).
- The setting is not used when an existing data module is verified, edited, revised or released. A CSDB can hold objects of different issues, and an existing object is handled in its own issue. Nothing is rewritten to another issue.

Environment variables take precedence when they are set. The config file is read again on every call.

#### Where the server reads and writes (`csdbDirs`, `inputDirs`)

Each location is set for one purpose, at startup or in the config file, never in a tool argument.

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/project/csdb"],
  "inputDirs": ["/path/to/project/input"]
}
```

| Location | Environment variable | Config file | Use |
|---|---|---|---|
| CSDB | `S1000D_CSDB_DIR` | `csdbDirs` | Read and write. The first folder is where writer writes |
| Input folders | `S1000D_INPUT_DIRS` | `inputDirs` | Read only. Drafts, manuals, assets and copies of data modules kept outside the CSDB |
| Report folder | `S1000D_REPORT_DIR` | `reportDir` | Reports of s1000d-verify-mcp `verify_csdb` (`reportFile` is a file name inside it; subfolders are created) |

- A path argument is compared by its real location (symbolic links resolved). A path outside the CSDB and the input folders is neither read nor written (`outside-locations`), and the server does not tell whether the file exists. A sibling folder that only shares the beginning of the name is outside.
- A relative path is resolved against the input folders, then the CSDB. When it is found in more than one, the call is refused with `ambiguous-path` and the `candidates`; pass an absolute path.
- When neither the CSDB nor an input folder is set, every call that takes a path is refused (`locations-not-set`). This replaces the old behaviour, where paths were not restricted unless `allowedDirs` was written.
- `S1000D_ALLOWED_DIRS` and `allowedDirs` are no longer read. When one is still set, the server says so at startup and in its instructions; remove it and set the locations above.
- Relative paths in the config file are resolved against the folder of the config file. The config file is read again on every call; restart the client to see the startup notice again.

### Example configuration for Claude Desktop / Claude Code

```json
{
  "mcpServers": {
    "s1000d-writer": {
      "command": "npx",
      "args": ["-y", "@shuji-bonji/s1000d-writer-mcp"],
      "env": {
        "S1000D_SPEC_DIR": "/path/to/s1000d/issue-7",
        "S1000D_CSDB_DIR": "/path/to/your/csdb"
      }
    }
  }
}
```

### Running over HTTP (embedding in a product)

The default is stdio. With `--http` the server starts over Streamable HTTP.

```sh
npx -y @shuji-bonji/s1000d-writer-mcp --http                      # http://127.0.0.1:3000/mcp
npx -y @shuji-bonji/s1000d-writer-mcp --http --port 3102 --path /writer
```

| Argument | Default | Meaning |
|---|---|---|
| `--host` | `127.0.0.1` | Address to bind to |
| `--port` | `3000` | Port; `0` picks a free port |
| `--path` | `/mcp` | Path of the MCP endpoint. `GET /healthz` returns the name and version |
| `--allowed-host` | (see below) | Host names allowed in the `Host` header; comma-separated or repeated |
| `--allowed-origin` | (see below) | Host names allowed in the `Origin` header |

When `--host` is a loopback address, `Host` and `Origin` are limited to localhost names (DNS rebinding protection). When bound to any other address they are not checked, so put the server behind the product's reverse proxy or authentication. Because this server can write files, do not expose it without authentication.

When `--host` is not a loopback address (for example `0.0.0.0`), the environment variable `S1000D_HTTP_TOKEN` is required; without it the server does not start. When the token is set, requests to `/mcp` must carry `Authorization: Bearer <token>` whatever the address, and get 401 otherwise (`/healthz` answers without authentication, with the name and version only).

## How it works

All building, verification, fixing, comment and segment code lives in the shared library [`@shuji-bonji/s1000d-core`](https://www.npmjs.com/package/@shuji-bonji/s1000d-core); this server holds only the interpretation of arguments, the shape of the responses and the conversion from a manual to drafts (`src/convert/`). The input schemas import the definitions of core's `draft.schema.json`. The conversion is also available as `@shuji-bonji/s1000d-writer-mcp/convert`.

## Development

```sh
npm install
npm test            # runs on self-made test data only (tests/fixtures/)
npm run test:spec   # uses the distribution you obtained (location given by S1000D_SPEC_DIR; default ../../specs/s1000d/issue-7)
npm run build && S1000D_SPEC_DIR=/path/to/issue-7 S1000D_CSDB_DIR=/path/to/csdb npm start   # start over stdio
```

## License

MIT. S1000D® is a registered trademark of ASD. This software is not affiliated with ASD and does not include the specification, schemas or official samples.
