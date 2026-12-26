# Changelog

## 0.22.0 (2026-12-27)

`convert_manual` が、体験型マニュアルの目次のまとまり（`Manual.topicGroups`。`@shuji-bonji/experiential-manual-model` 0.5.0 で増えた任意の項目）を読むようにしました。依存を `^0.5.0` に上げました。

- `topicGroups` があるとき、パブリケーションモジュールは、まとまりごとの `pmEntry`（`pmEntryTitle` はまとまりの題名）の中に、Topic ごとの `pmEntry` を入れます。並びは model の `tableOfContents()` と同じで、どのまとまりにも入っていない Topic は、これまでと同じ階層で先頭に置きます。用語集の `pmEntry` は最後のままです。
- `topicGroups` が無いマニュアルの出力は、これまでと変わりません。
- 変換する Topic が 1 つも無いまとまり（空のまとまり、または `topics` で絞った結果）は `pmEntry` にせず、`notRepresented` に `Manual.topicGroups entry with no converted topic …` として件数と場所（`/topicGroups/<id>`）を返します。`pmEntry` には子が 1 つ以上要るためです。
- 入れ子の `pmEntry` は、Issue 7 の `pm.xsd` と既定の BREX（`S1000D-J-04-10-0301-00A-022A-D`）で確かめました。Issue 7 以外の版では確かめていません。

## 0.21.0 (2026-12-12)

場所の設定を目的ごとに分けた `@shuji-bonji/s1000d-core` 0.32.0 に合わせました。依存を `^0.32.0` に上げました。**破壊的な変更です。**

- ツールの引数 `csdbDirs` を廃止しました。渡すと `argument-removed` を返し、何も書きません。書き込み先は、設定の CSDB（`S1000D_CSDB_DIR`・`csdbDirs`）の 1 件目です。
- `path`・`manualPath`・`assetBaseDir`・素材の原本のパス（`manual.assets[].source.path`）は、入力の置き場所（`S1000D_INPUT_DIRS`・`inputDirs`）か CSDB の中に限ります。相対パスはその中を基準に解きます（素材の相対パスは、これまでどおり `assetBaseDir`、無ければ `manualPath` のフォルダーを基準にし、解いた結果を確かめます）。外は `outside-locations`、未設定は `locations-not-set` です。
- `apply_fixes`・`edit_data_module`・`add_reason_for_update` が `path` のファイルをその場で書き換えるのは、そのファイルが CSDB の中にあるときだけです。入力の置き場所の中なら書き戻さず、`writeSkipped.reason` を `read-only-location` にして、`includeXml` によらず `xml` を返します。
- 場所を設定していないときは、起動時の標準エラーと instructions の先頭で知らせます。
- `annotations` を付けました。書き込みのあるツールは `readOnlyHint: false`・`destructiveHint: true`、`extract_segments` は `readOnlyHint: true` です。
- `src/allowed-dirs.test.ts` を `src/locations.test.ts` に置き換えました。

### 移行の手順

1. CSDB を設定します。環境変数 `S1000D_CSDB_DIR`、または設定ファイル `~/.config/s1000d-stack/config.json` の `"csdbDirs": ["/absolute/csdb"]`。ツールの引数 `csdbDirs` に渡していたフォルダーを、ここに書きます。
2. CSDB の外のファイル（下書きの JSON・マニュアル・素材・レビューを頼まれた DM の写しなど）をツールに読ませるなら、入力の置き場所を設定します。`S1000D_INPUT_DIRS`（OS のパスの区切り文字で区切る）、または `"inputDirs": [...]`。読むだけの場所で、writer はここへ書き戻しません。
3. verify の `verify_csdb` でレポートをファイルに書き出すなら、レポートの出力先を設定します。`S1000D_REPORT_DIR`、または `"reportDir": "/absolute/reports"`。引数は `reportPath`（パス）から `reportFile`（出力先の中のファイル名。例 `2026-12-12/csdb.json`）に変わります。
4. `S1000D_ALLOWED_DIRS` と設定ファイルの `allowedDirs` を消します。もう読みません（残っていると、起動時と instructions の先頭で知らせます）。
5. MCP クライアントを起動し直します。

設定ファイルの相対パスは、設定ファイルのあるフォルダーを基準に解きます。環境変数と設定ファイルの両方にあれば、環境変数が勝ちます。

## 0.20.0 (2026-12-11)

依存の `@shuji-bonji/s1000d-core` を `^0.31.0` に上げました。

- `--http` で起動したとき、環境変数 `S1000D_HTTP_TOKEN`（16 文字以上）があれば、`/mcp` への要求に `Authorization: Bearer <トークン>` を求めます。`--host` をループバック以外にするときはトークンが必須で、無ければ起動しません。これまでは、ループバック以外に束縛すると `Host`・`Origin` の検査も外れ、認証なしで全ツールを呼べました。
- 環境変数 `S1000D_ALLOWED_DIRS`（または設定ファイルの `allowedDirs`）を設定したとき、ツールの引数のパス（`path`・`csdbDirs`・`manualPath`・`assetBaseDir`、`convert_manual` の素材の原本のパス）は、実際のパスがそのフォルダーの中に無ければ、読み書きせずに `{"error": {"code": "outside-allowed-dirs", "path": "/<引数>", "reason": "OUTSIDE_ALLOWED_DIRS", "allowedDirs": [...]}}` を返します。設定しないときは今までどおりで、起動時の標準エラーに 1 行で知らせます。
- `path` は、`xml` と一緒に渡したときも確かめます（`write: true` で `path` に書き戻すため）。
- `convert_manual` の素材の原本が外にあるときは、何も複写せずに断ります。
- JSON でない `manualPath` を渡したとき、誤りの文にファイルの先頭が入らないようにしました。
- `src/allowed-dirs.test.ts` と、`src/http.test.ts` の認証の 3 件を足しました。

## 0.19.0 (2026-12-04)

依存の `@shuji-bonji/s1000d-core` を `^0.30.0` に上げました（[shuji-bonji/s1000d-stack#41](https://github.com/shuji-bonji/s1000d-stack/issues/41)、D-51）。コードの変更は、依存の更新だけです。

core 0.30.0 は、照合と検証の結果の `target` に、DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージの識別を入れます。s1000d-writer-mcp が書き出すのはデータモジュール・パブリケーションモジュール・コメントで、これらの `verification.target` は変わりません。

## 0.18.0 (2026-12-03)

依存の `@shuji-bonji/s1000d-core` を `^0.29.0` に上げました（[shuji-bonji/s1000d-stack#39](https://github.com/shuji-bonji/s1000d-stack/issues/39)、D-50）。コードの変更は、依存の更新だけです。

core 0.29.0 は、DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージの状態部の `brexDmRef` も読んで、BREX に照合します。s1000d-writer-mcp が書き出すのはデータモジュール・パブリケーションモジュール・コメントで、これらの `verification.brex` の結果は変わりません。

- `verification.brex` に `noBrexDmRef` が増えます。`brex.state` が `not-run` で、文書に `brexDmRef` が無かったときだけ付きます（`optional`・`not-in-schema`・`missing`）。

## 0.17.0 (2026-12-02)

`brexDmRef` に発行番号（`issueInfo`）が書かれているとき、その発行番号の BREX で照合します（[shuji-bonji/s1000d-stack#37](https://github.com/shuji-bonji/s1000d-stack/issues/37)、D-48）。発行番号は、S1000D の版（Issue）ではなく、BREX のデータモジュール自身の版です。依存の `@shuji-bonji/s1000d-core` を `^0.28.0` に上げました。

書き込みの後の検証（`verification.brex`）の結果が変わります。書き込みの条件は変わりません（XSD の結果で決まります）。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - **`brexDmRef` が、いちばん新しい版でない BREX を指している文書。** これまでは、`brexDmRef` の発行番号を見ずに、同じ DMC の BREX のうち発行番号のいちばん大きいものに照合していました。これからは、書かれた発行番号の BREX に照合します。Issue 4.0 の配布物では、`brexDmRef` を持つ 194 件のうち 72 件で、違反の数が変わりました。
> - `brexDmRef` に発行番号が無い文書と、書かれた発行番号の BREX が無い文書は、これまでどおり発行番号のいちばん大きいものに照合します。

- `verification.brex` に `layerIssues[]` が増えます。照合した層ごとに、`brexDmRef` が指した発行番号（`requested`）と、照合に使った発行番号（`used`）を、`004-00` の形で返します。
- 次の 3 つの場合は、`layerIssues[]` の項目と `_notes` で知らせます。`brex.state` は変えません（`passed` のままです）。
  - 指した発行番号の BREX が無く、別の版で照合した（`requestedNotFound`）。
  - 照合に使った版より新しい版が CSDB にある（`newerIssue`）。古い版に通っても、新しい版の決まりに沿っていることは分かりません。
  - 作業中の版（`inWork` が `00` でない）の BREX で照合した（`inWork`）。
- 連鎖の 2 層目以降（BREX が持つ `brexDmRef`）にも、同じ決まりを当てます。
- 修正: 1 回の呼び出しの中で BREX を覚える処理が、DMC だけを鍵にしていました。発行番号も鍵に入れました。

## 0.16.0 (2026-12-01)

既定 BREX を、文書の S1000D の版に合わせて扱います（[shuji-bonji/s1000d-stack#34](https://github.com/shuji-bonji/s1000d-stack/issues/34)）。依存の `@shuji-bonji/s1000d-core` を `^0.27.0` に上げました。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - 文書か、連鎖の中の BREX が、文書と違う S1000D の版の既定 BREX を `brexDmRef` で指しているとき、その既定 BREX には照合しません。`verification.brex.state` は、これまでの `passed`（または `violations`）ではなく `incomplete` になり、`verification.brex.missingIssue`（例: `{ "needed": "4.2", "found": ["7"] }`）が付きます。
> - `verification.brex` に `defaultBrexReached` が増えます。連鎖が、自分自身を参照する自作の BREX で終わるときは `false` で、`state` は `passed` のままです。`_notes` に、既定 BREX の決まりには照合していないことを書きます。
>
> - **新しく作る文書の `brexDmRef` が変わることがあります。** S1000D の版の違う配布物を、`S1000D_SPEC_DIR` の下に並べて置いているときです。これまでは、作る版にかかわらず、先に見つかった既定 BREX を書いていました（Issue 4.0・4.1・4.2・7 を並べたフォルダーでは、Issue 7 の文書に Issue 4.0 の既定 BREX `S1000D-A-…`）。これからは、作る版の既定 BREX を書きます（Issue 7 の文書には `S1000D-J-…`）。配布物を 1 つの版だけ置いている環境では、変わりません。

### 修正

- **`build_data_module`・`convert_manual`・`create_comment` は、作る版の既定 BREX を `brexDmRef` に書きます**（s1000d-core 0.27.0）。`draft.brexDmRef`・`allocation.brexDmRef`（`create_comment` は `brexDmRef`）を渡したときは、これまでどおり、渡された BREX を書きます。
- 作る版の既定 BREX が配布物に無いときは、別の版のものを代わりにしません。`build_data_module`・`convert_manual` は `brexDmRef` を省き（XSD の検証で落ちるので、書き込みません）、`_notes` に、見つかった別の版と、それを使わない理由を書きます。`create_comment` は `input-error` を返します。

### 変更

- 検証の結果の `_notes` に、違う版の既定 BREX に照合しなかったとき、連鎖が既定 BREX に届かなかったときの文を足します。
- BREX の `incomplete` は、書き込みを止めません。書き込みの条件は、これまでどおり XSD の結果です。

### テスト

- `src/server.test.ts` の 1 件に、`defaultBrexReached` と注記の確認を足しました。

## 0.15.0 (2026-12-01)

新しく作るときの既定の S1000D の Issue を、設定で決められるようにしました（[shuji-bonji/s1000d-stack#35](https://github.com/shuji-bonji/s1000d-stack/issues/35)、D-46）。英字の付いたパッチの版（`4.1.A`）を、元の版と区別して扱います（[shuji-bonji/s1000d-stack#36](https://github.com/shuji-bonji/s1000d-stack/issues/36)）。依存の `@shuji-bonji/s1000d-core` を `^0.26.0` に上げました。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - `build_data_module`・`convert_manual`・`create_comment` の `_notes` に、どの Issue で作ったかを書く文が 1 つ増えます（`issue` を省いて Issue 7 で作ったときも書きます）。
> - Issue 4.1 の配布物を置いた環境では、`S1000D_4-1-A` を宣言した文書の `verification.target.issue` と `verification.schema.issue` が `4.1` ではなく `4.1.A` になり、Patch 4.1.A の XSD だけで検証します。`S1000D_4-1` を宣言した文書は、Patch 4.1.A の XSD を使わなくなります（s1000d-core 0.26.0）。
>
> 設定を足さなければ、作る Issue はこれまでと同じ Issue 7 です。

### 追加

- **設定 `defaultIssue`（環境変数は `S1000D_DEFAULT_ISSUE`）。** `build_data_module`・`convert_manual`・`create_comment` が、引数 `issue` を省いたときに使う S1000D の Issue です。設定ファイル（`~/.config/s1000d-stack/config.json`）には `"defaultIssue": "4.2"` のように文字列で書きます。版が決まる順番は、引数 `issue`、`S1000D_DEFAULT_ISSUE`、設定ファイルの `defaultIssue`、組み込みの既定（Issue 7）です。
- **`_notes` に、作った Issue と、それがどこから決まったかを書きます。** 引数で渡したときは `issue: built for S1000D Issue 4.2, as given in "issue".`、設定から決まったときは設定の場所（`S1000D_DEFAULT_ISSUE` か、設定ファイルのパス）、どちらも無いときは組み込みの既定であることを書きます。
- 引数 `issue` と設定 `defaultIssue` に、英字の付いたパッチの版（`"4.1.A"`）を渡せます。作った文書は `S1000D_4-1-A` を宣言します。

### 変更

- 設定の値が Issue として読めないとき（`"Issue 4.2"`、数の `4.2` など）は、その値を使わずに Issue 7 で作り、設定の誤りを `_notes` に書きます。
- 設定した Issue に置けないものを下書きが含むときは、これまでと同じく、組み立てずに `error.code: "input-error"` を返します。版を設定から決めたときは、`error.detail` の末尾に、どの Issue で作ろうとしたかと、その Issue がどの設定から決まったかを添えます。
- 設定した Issue の配布物が置かれていないときは、これまでと同じく、XML は返しますが、検証せず、書き込みません（`writeSkipped.reason` は `schema-issue-mismatch`）。
- 引数 `issue` の入力スキーマから `default: "7"` を外しました。省いたときの Issue が、設定によって変わるためです。
- 既にある文書を扱うツール（`apply_fixes`・`edit_data_module`・`start_revision`・`add_reason_for_update`・`release_issue`・`extract_segments`・`apply_segments`）は、設定を使いません。文書の Issue は、これまでと同じく文書ごとに読みます。

### テスト

- 自作のテストを 6 件足し、1 件を書き換えました（`src/server.test.ts`）。

## 0.14.0 (2026-11-30)

文書の版と違う版の XSD しか無いときは、検証せず、書き込まないようにしました（[shuji-bonji/s1000d-stack#33](https://github.com/shuji-bonji/s1000d-stack/issues/33)）。依存の `@shuji-bonji/s1000d-core` を `^0.25.0` に上げました。

> [!IMPORTANT]
> 既存の結果が変わります。配布物を 1 つの版しか置いていない環境で、別の版の文書を組み立てたり編集したりすると、これまでは置いてある版の XSD で検証して書き込んでいましたが、検証せず、書き込みません。たとえば、Issue 7 の配布物だけを置いて `issue: "4.2"` で組み立てる場合です。文書の版の配布物を `S1000D_SPEC_DIR` の下に置くと、検証して書き込みます。XSD が 1 つも無い環境（`no-schema-dir`）は、これまでどおり未検証として書き込みます。

### 変更

- **文書の版と同じ版の XSD だけで検証します**（s1000d-core 0.25.0）。別の版の XSD しか無いときは、`verification.schema.state` が `schema-not-found` になり、`verification.schema.missingIssue`（例: `{ "needed": "4.2", "found": ["7"] }`）が足りない版を返します。
- **そのとき、`write: true` でも書き込みません。** `writeSkipped.reason` は `schema-issue-mismatch` です。`build_data_module`・`convert_manual`・`apply_fixes`・`edit_data_module`・`start_revision`・`add_reason_for_update`・`release_issue`・`create_comment`・`apply_segments` のすべてに当てはまります。`allowInvalid: true` でも書きません。XML は、これまでどおり応答に返ります。
- `convert_manual` は、データモジュールを上の理由で書かなかったとき、原本（ICN）もコピーしません（`assets[].copySkipped.reason` が `schema-issue-mismatch`）。

### 追加

- **足りない版の配布物を置くまでの操作を、`_notes` の先頭に書きます。** 入手先（[S1000D Downloads](https://users.s1000d.org/)）、展開する場所（`S1000D_SPEC_DIR` の下）、s1000d-verify-mcp の `list_schemas` での確かめ方です。
- `verification.schema.issueNotCompared`（`document` / `schema` / `both`）。文書の版か XSD の版が読めず、比べられないまま検証したときに付き、`_notes` にも書きます。この場合は、これまでどおり検証して書き込みます。

### 削除

- 「別の版の XSD で検証した」ことを知らせる `_notes` の文（`issue: the XML was built for S1000D Issue …, but XSD validation used the Issue … schemas`）を無くしました。別の版の XSD では検証しなくなったためです。

### テスト

- 自作のテストを 4 件足し、1 件を書き換えました（`src/server.test.ts`）。

## 0.13.0 (2026-11-30)

依存の `@shuji-bonji/s1000d-core` を `^0.23.0` に上げました。

### 追加

- **応答の `knownViolations[]`。** 断らずに行った操作の結果が、文書の S1000D の版の決まりに違反すると分かっているときに返します（[shuji-bonji/s1000d-stack#31](https://github.com/shuji-bonji/s1000d-stack/issues/31)）。`edit_data_module`・`add_reason_for_update`・`start_revision`・`release_issue` が返します。同じ内容の文が `_notes` にも入り、文の先頭は `VIOLATION` です。
  - いま返すのは 1 種類です。Issue 4.0 系は、発行番号が `001` のデータモジュールに更新の理由（`reasonForUpdate`）を置くことを、作業中の版でも認めていません。`001-00` を直した `001-01` に変更の印を付けるには理由が要るので、サーバーは断らずに足し、違反であることを返します。Issue 4.1 では、`reasonForUpdate` を持つ `000-NN` を `001-00` として発行したときに返します。

### 変更

- **`edit_data_module` の `marking` は、Issue 4.0〜4.2 の文書で、`issueType` が `status`・`rinstate-status` の版を `issue-type-not-markable` で断ります**（[shuji-bonji/s1000d-stack#30](https://github.com/shuji-bonji/s1000d-stack/issues/30)）。Issue 4.0〜4.2 の既定 BREX では、変更の印を持てるのは `changed`・`rinstate-changed` だけです。Issue 7 の文書の動きは変わりません。
- CSDB に同じ DMC の版が複数あるとき、発行番号を数の順で比べて、いちばん新しい版を選びます（`999` と `1000` の順。[shuji-bonji/s1000d-stack#32](https://github.com/shuji-bonji/s1000d-stack/issues/32)）。core の修正によるものです。

### テスト

- 自作の CSDB のテストを 2 件足しました。

## 0.12.0 (2026-11-29)

作業中の版を発行するツールを足しました（[shuji-bonji/s1000d-stack#29](https://github.com/shuji-bonji/s1000d-stack/issues/29)。hub の DECISIONS の D-44）。依存の `@shuji-bonji/s1000d-core` を `^0.22.0` に上げました（`releaseIssue` と、`startRevision` の `qualityAssurance` が入った版です）。

### 追加

- **`release_issue`（新しいツール。10 個目）。** 作業中の版（`inWork` が `00` でない DM・PM）から、発行済みの版を作ります。発行番号を 1 つ上げ、`inWork` を `00` にし、発行日を書きます。
  - `issueDate`（`YYYY-MM-DD`）と `qualityAssurance`（`"unverified"`、`{ first, second? }`、`"keep"`）は必須で、サーバーは補いません。利用者に確かめます。
  - `issueType` は変えません。`new` のまま始めた `001-NN` を発行するときだけ受け取ります。
  - `write: true` のときは、発行済みの版を新しいファイル名（応答の `fileName`）で書きます。`path` を渡したときは同じフォルダーに、`xml` を渡したときは CSDB の書き込み先に書きます。作業中の版のファイルは変えず、取り除きもしません。同じ名前のファイルがあれば `write-conflict` です。
  - **XSD のエラーが 1 つでもある結果は書きません。** `allowInvalid` は受け取りません。BREX の違反は止めずに、応答で返します。
  - 変更の印と `issueType` の組、`reasonForUpdate` の有無、発行番号の桁は、core が発行後の版の番号で確かめて断ります。条件は、DM の S1000D の版（応答の `specIssue`）に合わせます。
  - DML と、ほかの DM・PM の参照は書き換えません。`_notes` で、s1000d-verify-mcp の `check_references` と `reconcile_dml` を案内します。
  - `_notes` には、同じ内容の文を 2 つ並べません。何を発行したか、作業中の版と DML・参照を変えないことは core の文が書き、このサーバーの文は、書き換えた範囲とツールの名前だけを書きます。
- **`start_revision` の `qualityAssurance`。** `"unverified"` を渡すと、作業中の版の品質保証の状態を `unverified` に戻します。省略したときは、これまでと同じに変えません。応答に `qualityAssurance[]`（書かれている状態）を足しました。

### 変更

- `start_revision` の説明文と `_notes` で、発行を `release_issue` に案内します（これまでは「このサーバーでは行わない」と書いていました）。

### テスト

- 自作の CSDB のテストを 2 件足しました（作業中の版を始める → 発行する → 同じ名前があれば書かない、の一連。理由の無い `revised` の版を断り、理由を足すと発行できること）。

## 0.11.0 (2026-11-29)

依存の `@shuji-bonji/s1000d-core` を `^0.21.0` に上げました。

### 追加

- **S1000D Issue 7 の「内容を管理する機関」（`controlAuthority`）を書けます**（[shuji-bonji/s1000d-stack#26](https://github.com/shuji-bonji/s1000d-stack/issues/26)）。0.10.0 で対応した Issue 4.0〜4.2 の `authority`（`authorityName`・`authorityDocument`）に当たる、Issue 7 の仕組みです。
  - 下書きの `controlAuthorities: [{ id, type, source?, value?, text? }]` が、`dmStatus`（PM は `pmStatus`）の `controlAuthorityGroup` になります。
  - 節点の `controlAuthorityRefs: ["<id>", …]` が、その節点の要素の属性 `controlAuthorityRefs` になります。
  - `type`（`controlAuthorityType`。`cat01`〜`cat99`）は必須で、サーバーは選びません。意味はプロジェクトが決めるので、利用者に確かめます。
  - 対象の版が Issue 4.2 以前のとき、一覧に無い id を指しているとき、この属性を持てない要素になる節点のときは、`input-error` と下書きの中の位置を返します。
  - `edit_data_module` の insert の節点でも `controlAuthorityRefs` を書けます。指せるのは、編集する文書に既にある `controlAuthority` の id です。
- Issue 7 向けの下書きで `authority` を使ったときの誤りの文で、`controlAuthorities` と `controlAuthorityRefs` を案内します。

## 0.10.0 (2026-11-28)

S1000D Issue 4.2 向けのデータモジュールを作れるようにする、最低限の変更です（hub の `docs/notes/issue-4.2-survey.md`、Issue [shuji-bonji/s1000d-stack#14](https://github.com/shuji-bonji/s1000d-stack/issues/14)）。

依存の `@shuji-bonji/s1000d-core` を `^0.20.0` に上げました。

### 追加

- **`build_data_module`・`convert_manual`・`create_comment` に、対象とする S1000D の版（`issue`）を足しました。** `"4.2"` を渡すと、`xsi:noNamespaceSchemaLocation` が `http://www.s1000d.org/S1000D_4-2/xml_schema_flat/<種類>.xsd` になります。省くと、これまでと同じ Issue 7 です。変わるのは URL だけで、書く要素と属性は Issue 7 のものと同じです。その版に無い要素が入っていれば、その版の XSD の検証で `invalid` になります。XSD と既定 BREX は `S1000D_SPEC_DIR` から探すので、同じ版の配布物を指しておきます。
- **その版に置けないと分かっているものは、組み立てずに `input-error` と位置を返します**（hub の DECISIONS の D-43。その要素を出さずに組み立てることはしません）。Issue 4.2 より前の版では、プロセス DM の節の題名（位置は `…/title`）。`convert_manual` では、該当する DM の行に `error` が付き、ほかの DM は組み立てます。
- **Issue 4.1 より前の版（4.0 系）では、パブリケーションモジュールとコメントを `brexDmRef` 無しで組み立てます。** これらの版の `pmStatus`・`commentStatus` には `brexDmRef` がありません。書かなかったことは `_notes` に `brexDmRef: not written …` と書きます。`create_comment` の `brexDmRef` を明示したときは、`input-error`（`/brexDmRef`）を返します。
- **下書きの節点に、管理された内容の印（`authority: { name, document? }`）を書けます**（[shuji-bonji/s1000d-stack#26](https://github.com/shuji-bonji/s1000d-stack/issues/26)）。Issue 4.0〜4.2 の `authorityName`・`authorityDocument` になります。対象の版が Issue 4.2 より後のとき（`issue` を省いたときの Issue 7 を含む）と、その版でこの属性を持てない要素になる節点（`para` など）では、`input-error`（`…/authority`）を返します。`edit_data_module` の insert の節点でも書けます（版は、編集する文書から読みます）。Issue 7 の `controlAuthority` は書きません。
- `"7"` 以外の版で作ったときは、`_notes` に `issue: built for S1000D Issue …` と書きます。
- **指定した版と違う版の XSD で検証されたときは、`_notes` でそう知らせます。** `S1000D_SPEC_DIR` の下に `xml_schema_flat/` が 1 つしか無いと、文書の版と違っていてもその XSD が使われます。そのまま `valid` と読むと、指定した版の XSD に通ったと誤解するためです。
- 版の書き方として読めない値（`"4-2"` など）は、入力の誤りとして返します。

- **優先して使う XSD のフォルダーを、利用者が選べます**（[shuji-bonji/s1000d-stack#25](https://github.com/shuji-bonji/s1000d-stack/issues/25)）。環境変数 `S1000D_SCHEMA_DIR` か、設定ファイルの `"schemaDirs"` に書いたフォルダーの XSD を、同じ版のほかの XSD より先に使います。s1000d-verify-mcp 0.12.0 と同じ設定です。

### 変わらないこと

- `edit_data_module`・`start_revision`・`add_reason_for_update`・`apply_fixes`・`apply_segments` は、元の XML の `xsi:noNamespaceSchemaLocation` をそのまま残します。Issue 4.2 の DM に使ったときの動きは、まだ確かめていません。

### テスト

- 自作の下書きとマニュアルで、`issue` を渡したときに URL の版だけが変わること、別の版の XSD で検証されたときに注記が付くことを確かめるテストを 5 件足しました。
- Issue 4.2 の配布物を `S1000D_SPEC_DIR` に指定し、自作のマニュアルを `convert_manual` に `issue: "4.2"` でかけると、作った 10 件（DM 9、PM 1）がすべて Issue 4.2 の XSD で `valid` になり、既定 BREX（`S1000D-F-…`）への照合も通ることを、手元で確かめました（配布物は再配布できないので、テストには入れていません）。

## 0.9.0 (2026-11-24)

Grok Build の試用（2026-11-05）の所見のうち、未確認だった F-12 を直しました（hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md`）。

### 追加

- **`convert_manual` の `notRepresented[]` の行に、`whereOmitted` を足しました。** `where` は最初の 5 件だけを持つので、6 件以上あると `count` と `where` の件数が合わず、応答からは理由が分かりませんでした。`where` に入らなかった場所の数を `whereOmitted` に返します（`count` は `where` の件数と `whereOmitted` の和）。5 件以下のときは付きません。`_notes` にも同じことを書きました。`count` と `where` は変わりません。

### テスト

- 自作のマニュアルで、同じ種類の「表せなかったもの」が 6 件あるとき、`where` が 5 件、`whereOmitted` が 1 になることを確かめるテストを足しました。

## 0.8.0 (2026-11-24)

### 追加

- **すべてのツールの応答の最後に、`_server`（`name`・`version`・`core`）を足しました。** 答えたサーバーのパッケージ名と版、実際に読み込んでいる s1000d-core の版です。成功の応答、想定内の失敗（`{"error": …}`）、想定外の失敗（`isError: true`）のすべてに付きます。ホストが古いプロセスのまま動いているときに、応答から見分けるためです（hub の DECISIONS の D-38、Issue [shuji-bonji/s1000d-stack#12](https://github.com/shuji-bonji/s1000d-stack/issues/12)）。成功の応答の、これまでの項目と順番は変わりません。結果がオブジェクトでないときは `{"result": …, "_server": …}` にします。サーバーの instructions にも `_server` の意味を書きました。instructions の「応答は `_notes` で終わる」という文も、`_server` で終わるように直しました。

依存の `@shuji-bonji/s1000d-core` を `^0.17.0` に上げました（`CORE_INFO` を持つ版です）。

## 0.7.0 (2026-11-24)

依存の `@shuji-bonji/s1000d-core` を `^0.16.0` に上げました。core 0.16.0 は、検証状態の参照の数から、仕様書（モデル識別コード `S1000D`）への `dmRef` を除きます。

### 変更（応答が変わります）

- **`verification.references` は、仕様書への `dmRef` を未解決に数えません。** `build_data_module`・`convert_manual`・`apply_fixes` などが返す `verification.references.unresolvedCount` と `state` は、仕様書への参照を除いて決まり、その件数は `specificationReferences` に出ます。未解決が仕様書への参照だけの DM は `state` が `resolved` になります。`convert_manual` の `totals.unresolvedReferenceCount` も同じ数え方です。

### 修正

- 未解決が仕様書への参照だけの DM は「直すものが無い」と判定されるため、そのままでは `omitted.specificationReferences` が 0 になり、`_notes` の注記も消えるところでした。その場合も、検証状態の `verification.references.specificationReferences` から件数を取り、これまでどおり返します。

## 0.6.1 (2026-11-24)

`start_revision` と `add_reason_for_update` の `_notes` で、同じ内容の文が 2 つ並ばないようにしました。応答のほかの項目と、動きは変わりません。

### 変更（`_notes` の文が変わります）

- **`start_revision`。** 「発行済みの版は変えない」という内容の文が、このサーバーの文と core の文の 2 つありました。このサーバーの文から、その部分を外しました（core の文が、元の版を変えないことと、`issueDate`・`qualityAssurance` を変えていないことを書きます）。このサーバーの文は、作業中の版（`fileName`）を編集することと、発行はしないことだけを書きます。
- **`add_reason_for_update`。** 「本文と変更の印は変えていない」という内容の文が、このサーバーの文と core の文の 2 つありました。このサーバーの文から、その部分を外しました（core の文が、本文・版の情報・変更の印を変えていないことを書きます）。

### テスト

- 自作の CSDB のテストで、2 つのツールの `_notes` に、上の内容の文が 1 つだけあることを確かめるようにしました。

## 0.6.0 (2026-11-18)

発行済みのデータモジュールを、S1000D の版の決まりに沿って直すための入口を足しました。ツールは 9 つになります。

### 追加

- **`start_revision`（新しいツール）。** 発行済みの版（`inWork` が `00`）から、作業中の版（`inWork` が `01`）を作ります。`issueType`（`changed`・`revised`・`status`。`001-00` から始めるときだけ `new` も）は必須で、サーバーは選びません。前の版の変更の印と `reasonForUpdate` を消し、`changeType="delete"` の要素を取り除きます。`write: true` のときは、作業中の版を新しいファイル名（応答の `fileName`）で書きます。`path` を渡したときは同じフォルダーに、`xml` を渡したときは CSDB の書き込み先に書きます。発行済みの版のファイルは変えません。同じ名前のファイルがあれば `write-conflict` です。`reason` を渡すと、同じ呼び出しで `reasonForUpdate` を 1 つ足します。理由を足せないときは、版も始めません。
- **`add_reason_for_update`（新しいツール）。** 作業中の版の `dmStatus` に `reasonForUpdate` を 1 つ足します。本文には触らず、変更の印も付けません。変更の印を付けない変更（編集上の変更 `urt01`、`issueType` が `revised`・`status` の版）の理由を書くための入口です。発行済みの版は断ります。
- **`edit_data_module` の `marking`。** 渡すと、作業中の版に変更の印を付けます。insert は `changeType="add"`、remove は要素を残して `changeType="delete"`（`changes[].kept`）、同じ親の中の move は親に `changeType="modify"` です。`marking.reason` は、印が指す `reasonForUpdate` を足します（その理由による最初の編集）。`marking.reasonRefId` は、識別・状態部に既にある `reasonForUpdate` の `id` を指します（同じ理由による 2 回目からの編集）。どちらか一方だけを渡します。応答の `reasonForUpdate`（`added` が `true` なら足したもの）と `changes[].mark` に結果を返します。`marking` を渡したときは、`allowReleasedIssue` があっても発行済みの版を断ります。

### 変わらないもの

- `marking` を渡さない `edit_data_module` の動きは、0.5.1 と同じです。
- 発行（`inWork` を `00` に戻し、`issueNumber` を上げる）、`issueDate`・品質保証の状態の更新は行いません。

### テスト

- 自作の CSDB のテストを 2 件足しました（作業中の版を書く → 印を付けて編集する → 同じ理由で 2 回目の編集をする → 理由だけを足す、の一連。`start_revision` に理由を渡す場合と、断る場合）。

## 0.5.1 (2026-11-17)

`edit_data_module` の応答を、呼んだ側が次の操作を決めやすい形にしました。編集の結果と、書き込むかどうかの判定は変わりません。

### 変更（応答が変わります）

- **編集で増えた XSD のエラーへの候補を、`fixes[]` に載せなくなりました。** これまでは、`newSchemaErrors[]` のエラーに対する候補（その要素を取り除く、前に要素を足す、など）が `fixes[]` に並び、`_notes` が「候補から選んで `apply_fixes` を呼ぶ」と案内していました。この結果は書き込まれないので、`apply_fixes` には渡せません。`_notes` には、位置か編集を変えて `edit_data_module` を呼び直すことを書きます。編集の前からあった問題への候補は、これまでどおり載ります。

### 追加

- **`edit_data_module` に `includeXml` を足しました。** `false` を渡すと、応答に XML を入れません。既定は、`write` が `false` のとき `true`、`write` が `true` のとき `false` です（`convert_manual` と同じ）。0.5.0 は、`write: true` のときも XML を返していました。

## 0.5.0 (2026-11-17)

依存の `@shuji-bonji/s1000d-core` を `^0.13.0` に上げ、`edit_data_module` を足しました。ほかの 6 つのツールの動きは変わりません。

### 追加

- **`edit_data_module` を足しました。** 既にある手順・説明のデータモジュールに、節点を足す（`insert`）・取り除く（`remove`）・移す（`move`）編集を行います。core の `editContent` を呼び、結果を検証し直して返します。
  - 場所は `location.path`（s1000d-reader-mcp の `read_data_module` が返すもの）で指します。複数の編集を渡すときも、すべて編集の前の文書の場所で書きます。足す節点は下書きの節点（`step`・`para`・`admonition`・`listItem`）で、XML は受け取りません。
  - 1 つでも断る理由があれば何も適用せず、`refusals[]` に理由（`id-referenced`・`not-allowed-here`・`unsupported-node`・`released-issue` など）と場所を返します。
  - 元の文字列の編集した範囲だけを書き換えます。ほかは 1 文字も変わりません。
  - 版（`issueInfo`）も変更の印（`changeType`・`changeMark`・`reasonForUpdate`）も変えません。発行済みの版（`inWork` が `00`）は、`allowReleasedIssue: true` が無ければ断ります。
  - **編集の前には無かった XSD のエラーを `newSchemaErrors[]` に返し、その結果は `write: true` でも書き込みません**（`writeSkipped.reason` は `new-schema-errors`）。`allowInvalid` は、元から XSD に合わない文書を書くときだけ効きます。
  - 取り除いた `id` を、CSDB のほかのデータモジュール・PM の `dmRef/@referredFragment` が指しているときは、`referencedFromOtherObjects[]` に返して書き込みません（`referenced-from-other-objects`）。

## 0.4.0 (2026-11-17)

依存の `@shuji-bonji/s1000d-core` を `^0.12.0` に上げ、`apply_fixes` の入力に `position` を足しました。

### 変更（応答が変わります）

- **BREX の違反に返す修正候補が変わります。** core 0.12.0 の変更です。条件付きで禁止する BREX ルールの候補は、「この要素を取り除く」（`exact`）ではなく、条件を成り立たなくする変更（`replace`・`add`。確からしさは `several` か `none`）になります。`exact` の候補は自動で適用するので、これまでは `identAndStatusSection` や文書要素を取り除く候補を適用するおそれがありました。属性が無いことが条件のルールには、`add` の候補か `note` を返します。
- **`apply_fixes` が `candidate-not-offered` で断るときに、食い違った項目を `notes` に書きます。** `action` と値は合うのに `target`・`position` だけが違う候補があれば、その候補の `target` を知らせます。照合の厳しさは変わりません。

### 修正

- **`apply_fixes` の `selections[]` に `position` を足しました。** これまでは `action`・`target`・`value` だけを core に渡していたので、`position: "before"` が付いた候補（XSD の「この要素はここに置けない」に対する、兄弟を前に足す候補）は、候補をそのまま写しても `candidate-not-offered` で断られ、適用できませんでした。候補に `position` があるときは、選択にも写します。

## 0.3.1 (2026-11-16)

依存の `@shuji-bonji/s1000d-core` を `^0.11.0` に上げました。core 0.11.0 の変更は本文の読み取りです。このサーバーの動きは変わりません。

## 0.3.0 (2026-11-16)

実在の技術マニュアルを使った確認で見つかった、`convert_manual` の不足を直しました（s1000d-stack の docs/notes/tm-eval-requests.md の W-3）。ツールの入出力の形は変えていません。

### 変更（出力が変わります）

- **手順の飛び先（`Step.next`）を参照として書きます。** これまでは DM に入れず、`notRepresented` に「Step.next」として件数を返していました。
  - 同じ Topic の手順へは `internalRef`、別の Topic の手順・画面へはその DM への `dmRef` を、「次に進む: 」（条件があれば「〈条件〉、次に進む: 」）の段落にして手順の中に置きます。
  - 困ったときの対処（`isolationProcedureEnd`）は、条件の無い飛び先を対処の文の後ろに参照として並べます。
  - 並びのとおりに次の手順へ進むだけの `next`（条件が無く、行き先が次の手順・最初の子・親の次の手順）は、DM の中の並びが表しているので何も書かず、`notRepresented` にも数えません。
  - 行き先が別の DM の先頭以外の手順のときは、`dmRef` の `@referredFragment` でその手順を指します。変換しない Topic への `next` と、行き先の無い `next` は `notRepresented` に件数で返します。
- **作業前の要件（experiential-manual-model 0.3.0 の `Topic.prerequisites`）を、手順 DM・故障探求 DM の `preliminaryRqmts` に書きます**（W-1）。これまでは置き場所が無く、`preliminaryRqmts` はすべて「なし」でした。
  - `conditions` → 条件（`topicRef` があれば、その Topic の DM への参照を付けた `reqCondDm`）、`personnel` → `reqPersons/personnel`、`references` → `reqTechInfoGroup`（`topicRef` があれば `dmRef`、無ければ題名と番号の `externalPubRef`）、`equipment`・`supplies`・`spares` → `reqSupportEquips`・`reqSupplies`・`reqSpares`、`safety` → `reqSafety/safetyRqmts`。
  - S1000D の品目は識別子と数量が要ります。識別子（`natoStockNumber` か `manufacturerCode`）か `quantity` の無い品目がある Topic の DM は作らず、応答の `dataModules[]` のその行に `error`（`code: "input-error"`、`path` は品目の場所）を返します（W-10）。ほかの DM は作ります。品目を落として書くと、その区分が `noSupplies`・`noSupportEquips`・`noSpares` になり、「要らない」と読める DM になるためです。検証を通すために値を補うことはしません。数量は「As required」のような文でも構いません。
  - 品目の NATO 物品番号（experiential-manual-model 0.4.0 の `natoStockNumber`）を、`natoStockNumber` 要素として書きます。部品番号の無い品目も、NSN があれば書けます。`manufacturerCode` もあるときは、`identNumber` と両方を書きます。部品番号（`partNumber`）は `identNumber` に書くので `manufacturerCode` が要ります。NSN だけがある品目の部品番号は書かず、`notRepresented` に返します。
  - 説明・画面の流れの Topic に置いた `prerequisites` と、変換しない Topic への `topicRef` も、`notRepresented` に返します。
- **画面の手順の文を、Hotspot の名前（`label`）だけから作ります**（W-2）。説明（`description`）は操作の文の後ろに別の文として、図の番号（`callout`）は文の先頭に書きます（「（3）[Exit]を押す。メイン画面に戻る。」）。`label` に名前と説明をまとめて書いていると、文が崩れていました。
- 注意書きの見出し（`Admonition.title`）を書きます。見出しと本文を 2 つの段落にします。これまでは見出しを落としていました。
- **DM への参照（`dmRef`）の題名に、行き先の DM の `infoName` を書きます**（R11）。これまでは `dmTitle` に `techName`（マニュアルの題名）だけを書いていたので、「次に進む: 」の参照、困ったときの対処の参照、画面の流れの節、公開物（PM）の項目のどれにも、行き先の作業の名前が出ませんでした。`infoName` は行き先の DM 自身の `dmTitle/infoName` と同じ値です（Topic は題名、画面は「Topic の題名 - 画面の名前」、用語は「用語」）。作業前の要件の参照は、もともと書いていました。

### 変更

- 依存を `@shuji-bonji/s1000d-core` `^0.10.0`、`@shuji-bonji/experiential-manual-model` `^0.4.0` に上げました。
- 内容を埋め込んだ素材（`Asset.source.data`。model 0.2.0 から `source.path` は任意）は、形式を `mediaType` か data URL の種類から決めます。原本のファイルが無いので、ICN の原本はコピーされません（応答の `assets[].sourceExists` が false になります）。
- テストの券売機の例（`tests/fixtures/kenbaiki.manual.json`）を、model 0.3.0 の例に差し替えました。

## 0.2.0 (2026-11-06)

Grok Build の試用（hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md` の F-03・F-05・F-07）で見つかった点を直しました（[#1](https://github.com/shuji-bonji/s1000d-writer-mcp/issues/1)・[#2](https://github.com/shuji-bonji/s1000d-writer-mcp/issues/2)）。依存の `@shuji-bonji/s1000d-core` は `^0.8.2` のままです（core 0.8.3 の「前に足す」修正候補は、0.8.3 を入れたときに `fixes[]` に出ます）。

### 変更（動きが変わります）

- **`applic` の無い下書きは組み立てません**（#1）。これまでは `_notes` に「applic: not given」と書くだけで、XSD に通らない DM（`schema.state: invalid`）を組み立てていました。`build_data_module` は、組み立てる前に `input-error`（`path` は `/applic`）を返します。適用範囲はサーバーが決めないため、既定の `applic` は入れません。`convert_manual` は、これまでどおり `scopeRefs` の無い Topic に `defaultApplic`（既定は表示文「すべて」）を使うので、動きは変わりません。
- **ツール引数の `csdbDirs` は、設定を置き換えます**（s1000d-verify-mcp#4・s1000d-reader-mcp#3 と同じ直し）。これまでは、渡したフォルダーと `S1000D_CSDB_DIR`・設定ファイルの `csdbDirs` を足し合わせていました。引数で渡したときは、そのフォルダーだけを使い（先頭が書き込み先）、渡さないときは、これまでどおり設定を使います。存在しないフォルダーは `_notes` で知らせます。先頭のフォルダー（書き込み先）がまだ無いときは、「まだ無い。`write: true` のときに作る」と書き分けます。

### 修正

- `convert_manual` を `write: false`・`includeXml: false` で呼ぶと、応答に XML が無いのに `_notes` が「The XML is only returned.」と書いていました（#2）。`includeXml: false` のときは「The XML is not returned either (includeXml is false)」と、応答の形に合う文にしました。

## 0.1.2 (2026-10-29)

hub の E2E テスト（`e2e/`）で見つかった点を直しました。ツールの入出力の形は変えていません。依存の `@shuji-bonji/s1000d-core` は `^0.8.2` です。

### 修正

- `build_data_module` は、既定 BREX が見つからず `brexDmRef` を省いたとき、`_notes` に「`brexDmRef` を省いた」ことしか書かず、BREX を照合していないことが分かりませんでした。照合した層が 0 件で見つからなかった BREX も無いときは、「BREX was not checked」という注記を `_notes` に足します。あわせて core 0.8.2 の修正で、そのときの `verification.brex.state` は `passed` ではなく `not-run` になります（`layers: 0`）。

## 0.1.1 (2026-10-28)

### 修正

- ツールの入力スキーマで、オブジェクトの引数（`draft`・`allocation`・`language` など）を `$ref` だけで書いていたため、`$ref` を解決しないクライアントが引数の型を決められず、オブジェクトを文字列として渡して `data/draft must be object` で拒否されていました（Claude Desktop の plugin 版で確認）。引数の位置に `$defs` の定義を展開し、`type: "object"` をその場に持たせました。入れ子の `$ref`（`DraftNode` の再帰など）は同じ `inputSchema` の `$defs` を指したままです。

## 0.1.0 (2026-10-28)

### 追加

- 初版。S1000D® のデータモジュールを、LLM が XML を書かずに作るための MCP サーバー。6 つのツール:
  - `build_data_module`: 構造化した下書き（`DraftDataModule`）と採番の規則から XML を組み立て、XSD・BREX・参照で検証し、候補が 1 つに決まる修正（`exact`）だけを自動で適用する（最大 `maxFixRounds` 回）。残った修正は `fixes[]` に候補付きで返す。
  - `convert_manual`: 体験型マニュアル（`experiential-manual-model`）を、Topic ごとの DM（説明・手順・故障探求・プロセスと画面ごとの手順・用語集）と PM に変換して組み立てる。DM・PM・ICN の参照は、書き込み前に重ねた CSDB の上で検証する。
  - `apply_fixes`: 提案された候補の写しだけを受け付けて適用する。候補の外の値、範囲に合わない値は理由付きで `rejected` にする。
  - `create_comment`: コメント DM を組み立てて検証する。
  - `extract_segments` / `apply_segments`: 翻訳用の文の取り出しと書き戻し。DM が変わっていれば `skeleton-mismatch` で止まる。
- 書き込みは `write: true` のときだけ。同じ名前のファイルは `overwrite: true` が無い限り上書きせず、XSD に違反する XML は `allowInvalid: true` が無い限り書かない。
- 入力の誤り（`DraftInputError` など）は `isError` ではなく、`path` 付きの構造化された `input-error` で返す。
- マニュアルから下書きへの変換（`manualToDrafts`）を `@shuji-bonji/s1000d-writer-mcp/convert` として公開。
- Streamable HTTP での起動（`--http`）、設定ファイル（`~/.config/s1000d-stack/config.json`）、Claude Code の plugin（`s1000d-writer`）。

### 注意

- core `^0.8.0` に依存する。0.8.0 が npm に出るまで、`package-lock.json` は 0.7.0 のまま。
