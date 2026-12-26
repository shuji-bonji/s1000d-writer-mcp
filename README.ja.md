# @shuji-bonji/s1000d-writer-mcp

[English](./README.md) | **日本語**

S1000D® のデータモジュールを、LLM が XML を書かずに作るための MCP サーバーです。LLM は構造化した下書き（`draft`）と採番の規則を渡し、サーバーが XML を組み立て、XSD・BREX・参照で検証して、候補が 1 つに決まる修正（`exact`）だけを自動で適用します。候補が複数ある修正は選択を受けて適用し、候補の外の値は受け付けません。既定では何も書き込みません。

> [!IMPORTANT]
> このサーバーは ASD（Aerospace, Security and Defence Industries Association of Europe）とは無関係の個人プロジェクトです。S1000D® は ASD の登録商標です。
> S1000D の仕様書・XML スキーマ・公式サンプルは、利用条件により再配布できないため、このパッケージには含まれていません。XSD 検証を行うには、利用者ご自身で [s1000d.org](https://s1000d.org/) から配布物を入手し、展開したフォルダーを環境変数 `S1000D_SPEC_DIR` で指定してください。

## できること

| ツール | 内容 |
|---|---|
| `build_data_module` | 下書き 1 件（説明・手順・プロセス・故障探求・PM）と採番の規則から、データモジュールを組み立てます。DMC・ICN・版は台帳（`ledger`）と CSDB から決まり、同じ `sourceId` には同じ DMC が付きます。組み立てたあとに XSD・BREX・参照を検証し、`exact` の修正だけを最大 `maxFixRounds` 回まで自動で適用します。残った修正は `fixes[]` に候補付きで返します |
| `convert_manual` | 体験型マニュアル（[`@shuji-bonji/experiential-manual-model`](https://www.npmjs.com/package/@shuji-bonji/experiential-manual-model)）を、Topic ごとのデータモジュールとパブリケーションモジュールに変換して組み立てます。説明・手順・故障探求のほか、画面遷移はプロセス 1 件と画面ごとの手順にします。マニュアルに目次のまとまり（`topicGroups`）があれば、PM はまとまりごとの `pmEntry` の中に Topic を入れます。DM・PM・ICN の相互の参照は、CSDB に今回作った DM と原本のある ICN を重ねた上で解決します。変換で表せなかったものは `notRepresented` に件数で返します |
| `apply_fixes` | `fixes[]` で返した候補の中から選んだ修正を適用します。選択は候補の写しでなければならず、候補の外の値や、範囲に合わない値は理由付きで `rejected` にします。適用後に再検証します |
| `edit_data_module` | 既にある手順・説明のデータモジュールに、節点を足す・取り除く・移す編集を行います。場所は `location.path` で指し、足す節点は下書きの節点（`step`・`para`・`admonition`・`listItem`）で渡します。元の文字列の編集した範囲だけを書き換え、ほかは 1 文字も変えません。`marking` を渡さなければ、版と変更の印（`changeType` など）は変えないので、発行済みの版（`inWork` が `00`）は `allowReleasedIssue: true` が無ければ断ります。`marking` を渡すと、作業中の版に変更の印を付けます。足した節点は `changeType="add"`、取り除く節点は残して `changeType="delete"`、同じ親の中の移動は親に `changeType="modify"` です。`marking.reason` は印が指す更新の理由を足し、`marking.reasonRefId` は既にある更新の理由を指します。編集で XSD のエラーが増えた結果は書き込みません |
| `start_revision` | 発行済みのデータモジュールから、作業中の版を始めます。`inWork` を "01" にし、`issueNumber` はそのまま、`issueType` は渡された値（`changed`・`revised`・`status`。サーバーは選びません）にします。前の版の変更の印と更新の理由を消し、`changeType="delete"` の要素を取り除きます。発行済みの版は変えず、作業中の版を新しいファイルとして書きます。`reason` を渡すと、同じ呼び出しで更新の理由を 1 つ足します。`qualityAssurance: "unverified"` を渡すと、品質保証の状態を「検証していない」に戻します。発行は `release_issue` で行います |
| `release_issue` | 作業中のデータモジュール・パブリケーションモジュールを発行します。`issueNumber` を 1 つ上げ、`inWork` を "00" にし、`issueDate` を渡された日付にします。`issueDate` と `qualityAssurance`（`unverified`・検証の方法・`keep`）は必須で、サーバーは補いません。作業中の版は変えず、発行済みの版を新しいファイルとして書きます。XSD のエラーが 1 つでもある結果は書きません。変更の印を持てない `issueType` の版に変更の印がある場合と、発行番号が 002 以降で `changed` 以外なのに更新の理由が無い場合は、何も変えずに断ります。データ管理リストと、ほかのオブジェクトからの参照は書き換えません |
| `add_reason_for_update` | 作業中の版のデータモジュールの状態の要素に、更新の理由（`reasonForUpdate`）を 1 つ足します。本文には触らず、変更の印も付けません。変更の印を付けない変更（編集上の変更 `urt01`、`issueType` が `revised`・`status` の版）の理由を書くときに使います |
| `create_comment` | コメント DM（`comment`）を組み立てて検証します。連番は CSDB の次の番号です |
| `extract_segments` | データモジュールから、人が読む文（題名・段落・手順・警告・表のセル・図の題）を、翻訳用に取り出します。インライン要素は `{1}` `{2}` の記号に置き換え、`skeletonHash` を返します |
| `apply_segments` | 訳した文を元のデータモジュールに戻します。DMC は同じで、言語だけが変わります。取り出したあとにデータモジュールが変わっていれば `skeleton-mismatch` で止まります |

### 書き込みの規則

- **既定では何も書きません。** `write: true` を渡したときだけ、CSDB の最初のフォルダー（`S1000D_CSDB_DIR`、または設定ファイルの `csdbDirs`）に `DMC-….XML` を書きます。書き先が無ければ書かず、理由（`no-csdb-dir`）を返します。
- 同じ名前のファイルがあるときは上書きしません（`write-conflict`）。`overwrite: true` を渡すと上書きします。
- XSD に違反する XML は書きません（`schema-invalid`）。`allowInvalid: true` を渡すと書きます。`schema-not-found`（XSD が見つからない）は違反ではなく、未検証として書きます。
- ただし、文書の版と違う版の XSD しか無いときは書きません（`schema-issue-mismatch`）。たとえば、Issue 7 の配布物だけを置いて、Issue 4.2 の文書を組み立てたり編集したりしたときです。`verification.schema.missingIssue`（例: `{ "needed": "4.2", "found": ["7"] }`）が足りない版を返し、`_notes` に、配布物を入手して `S1000D_SPEC_DIR` の下に置くまでの操作を書きます。`allowInvalid: true` でも書きません。XML は応答に返ります。
- `convert_manual` は、`write: true` のとき原本の素材を ICN のファイル名でコピーします。

### 自動で直す範囲

自動で適用するのは、`confidence` が `exact` で、候補がちょうど 1 つの修正だけです（例: BREX が責任企業を 1 つに決めているときの置き換え、BREX が禁じている要素の削除）。`several`（候補が複数、または範囲で示された値）と `none` は適用せず、`fixes[]` に返します。選ぶのは利用者で、サーバーは候補の外の値では直しません。適用した修正は `appliedFixes[]` に、変更前後の値つきで返します。

### 検証状態（`verification`）

すべての応答に、XSD・BREX・参照の検証状態が付きます。XSD が見つからなければ `schema-not-found`、省いた工程は `not-run` と明記され、どちらも `valid` ではありません。サーバーは検証の結果を伝えるだけで、S1000D への準拠は判定せず、違反の重大度も解釈しません。

### 入力の誤り

下書きや採番の規則の誤りは `isError` ではなく、`error: { code: "input-error", path, detail }` で返します。`path` は誤りの位置です（例: `/body[1]`、`/allocation/rules/infoCodeByKind/proced`）。直して呼び直してください。

## できないこと

> [!WARNING]
> - **LLM が書いた XML は受け取りません。** 組み立てるのは下書きからだけです。既存の XML を渡せるのは `apply_fixes` / `edit_data_module` / `extract_segments` / `apply_segments` です。構造を変えるのは `edit_data_module` だけで、足す中身は XML ではなく下書きの節点で渡します。
> - **候補の外の値では直しません。** 値を自由に書き込む入口はありません。
> - **検証を省きません。** 組み立てた XML は必ず検証して返します。
> - **S1000D への準拠は判定せず、違反の重大度も解釈しません。** 違反の中身は `s1000d-verify-mcp`、BREX のルールの説明は `s1000d-brex-mcp` で読んでください。
> - **翻訳はしません。** 文を取り出して戻すだけです。訳すのは LLM か人です。
> - **図の作成や、制限言語（STE）の判定はしません。** 図は ICN を採番して参照を入れるだけです。
> - 体験型マニュアルのホットスポットの座標や、`scopeRefs` の一部など、データモジュールで表せないものは `notRepresented` に報告し、黙って捨てません。
> - `convert_manual` は、`prerequisites` に識別子（`natoStockNumber` か `manufacturerCode`）か `quantity` の無い品目がある Topic のデータモジュールを作りません。`dataModules[]` のその行に `error`（`input-error`。`path` は品目の場所）を返し、ほかのデータモジュールは作ります。S1000D の品目には識別子と数量が要り、品目を落として書くと `noSupplies` になって「要らない」と読めるためです。
> - ACT・CCT・PCT は作りません。適用性は、下書きの `applic` と既存の適用性リポジトリを前提にします。`build_data_module` の下書きに `applic` が無いときは、組み立てずに `input-error`（`path` は `/applic`）を返します。適用範囲はサーバーが決めないので、少なくとも `applic.displayText` を渡してください（`convert_manual` は、`scopeRefs` の無い Topic に `defaultApplic`、既定では表示文「すべて」を使います）。

## 設定

| 環境変数 | 内容 |
|---|---|
| `S1000D_SPEC_DIR` | 利用者が入手した S1000D の配布物を展開したフォルダー。XSD（`xml_schema_flat/`）と既定 BREX をこの下から探します |
| `S1000D_CSDB_DIR` | プロジェクトのデータモジュールが置かれたフォルダー。`:`（Windows は `;`）区切りで複数指定できます。BREX の連鎖・参照先・既存の版をここから探し、最初のフォルダーが書き込み先になります |
| `S1000D_DEFAULT_ISSUE` | 新しく作るとき（`build_data_module`・`convert_manual`・`create_comment`）の既定の S1000D の Issue。`"4.2"`・`"4.1.A"` のように書きます。引数 `issue` を省いたときに使います。無ければ Issue 7 で作ります |
| `S1000D_INPUT_DIRS` | 入力の置き場所。CSDB の外で、ツールに読ませてよいファイルを置くフォルダー（`path`・`manualPath`・`assetBaseDir`・素材の原本のパス）。読むだけで、サーバーはここへ書き戻しません。`:`（Windows は `;`）で区切って複数指定できます。設定ファイルの `inputDirs` でも指定できます |
| `S1000D_HTTP_TOKEN` | `--http` で起動したときに求めるトークン（16 文字以上）。設定すると、MCP のエンドポイントへの要求に `Authorization: Bearer <トークン>` を求めます。`--host` をループバック以外にするときは必須です |

フォルダーを渡すツールの引数はありません。CSDB と入力の置き場所は、ここ（か設定ファイル）だけで決まります。0.21.0 以降、`csdbDirs` を渡すと `argument-removed` を返します。パスの引数（`path`・`manualPath`・`assetBaseDir`・素材の原本のパス）は、絶対パスか、入力の置き場所・CSDB を基準にした相対パス（例 `dm/DMC-….XML`）で渡し、そのどちらかの中に限ります。どちらも設定していないときは、パスを伴う呼び出しを `locations-not-set` で断り、起動時と instructions の先頭で知らせます（`xml` で渡す呼び出しは動きます）。存在しない CSDB のフォルダーは使わず、応答の `_notes` で知らせます。入力の置き場所の中を一覧・検索するツールはありません。LLM は、利用者が伝えたパスや、マニュアルに書かれたパスを使います。

### 設定ファイル（Claude Desktop の plugin など、環境変数が渡らないとき）

`S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` が無いときは、設定ファイル `~/.config/s1000d-stack/config.json`（`XDG_CONFIG_HOME` があればその下、`S1000D_CONFIG` で場所を変更可）を読みます。Claude Desktop は、plugin で入れたサーバーに環境変数を渡さないので、plugin で入れたときはこちらに書いてください。

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/your/csdb"],
  "defaultIssue": "4.2"
}
```

`defaultIssue` は、新しく作るときの既定の S1000D の Issue です（省略できます。環境変数は `S1000D_DEFAULT_ISSUE`）。文字列で書きます。

- 版が決まる順番は、ツールの引数 `issue`、`S1000D_DEFAULT_ISSUE`、設定ファイルの `defaultIssue`、組み込みの既定（Issue 7）です。どの版で作り、それがどこから決まったかを、応答の `_notes` に書きます。
- Issue として読めない値（`"Issue 4.2"`、数の `4.2` など）は使わず、Issue 7 で作り、設定の誤りを `_notes` に書きます。
- 設定した Issue の配布物を置いていなければ、XML は作りますが、検証せず、書き込みません（`schema-issue-mismatch`）。
- 既にあるデータモジュールの検証・編集・改版・発行には使いません。CSDB には Issue の違うオブジェクトが同居でき、既にあるオブジェクトは、そのオブジェクト自身の Issue のまま扱います。別の Issue への書き換えは行いません。

環境変数があれば、そちらが優先します。設定ファイルは呼び出しのたびに読み直します。

#### 読み書きする場所（`csdbDirs`・`inputDirs`）

場所は目的ごとに、起動時の設定（環境変数か設定ファイル）で決めます。ツールの引数では渡しません。

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/project/csdb"],
  "inputDirs": ["/path/to/project/input"]
}
```

| 場所 | 環境変数 | 設定ファイル | 使い道 |
|---|---|---|---|
| CSDB | `S1000D_CSDB_DIR` | `csdbDirs` | 読み書き。1 件目が writer の書き込み先 |
| 入力の置き場所 | `S1000D_INPUT_DIRS` | `inputDirs` | 読むだけ。CSDB の外に置いた下書き・マニュアル・素材・DM の写しなど |
| レポートの出力先 | `S1000D_REPORT_DIR` | `reportDir` | s1000d-verify-mcp の `verify_csdb` のレポート（`reportFile` はこの中のファイル名。サブフォルダーはサーバーが作る） |

- パスの引数は、シンボリックリンクを解いた実際の場所で比べます。CSDB と入力の置き場所の外は、読みも書きもせず（`outside-locations`）、ファイルの有無も知らせません。名前の前半だけが同じ隣のフォルダーは外です。
- 相対パスは、入力の置き場所、次に CSDB を基準に解きます。2 か所以上で見つかったときは `ambiguous-path`（`candidates` 付き）で断ります。絶対パスで渡してください。
- CSDB も入力の置き場所も設定していないときは、パスを伴う呼び出しをすべて断ります（`locations-not-set`）。これまでの「`allowedDirs` を書かなければ制限しない」動きは無くなりました。
- `S1000D_ALLOWED_DIRS` と `allowedDirs` は読みません。残っていると、起動時と instructions で知らせます。消して、上の場所を設定してください。
- 設定ファイルの相対パスは、設定ファイルのあるフォルダーを基準に解きます。設定ファイルは呼び出しのたびに読み直します。起動時の告知を見直すときは、クライアントを起動し直してください。

### Claude Desktop / Claude Code の設定例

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

### HTTP で起動する（製品への組み込み）

既定は stdio です。`--http` を付けると Streamable HTTP で起動します。

```sh
npx -y @shuji-bonji/s1000d-writer-mcp --http                      # http://127.0.0.1:3000/mcp
npx -y @shuji-bonji/s1000d-writer-mcp --http --port 3102 --path /writer
```

| 引数 | 既定 | 内容 |
|---|---|---|
| `--host` | `127.0.0.1` | 束縛するアドレス |
| `--port` | `3000` | ポート。`0` で空いているポート |
| `--path` | `/mcp` | MCP のエンドポイントのパス。`GET /healthz` は名前と版を返します |
| `--allowed-host` | （下記） | `Host` ヘッダーに許すホスト名。カンマ区切りか複数回 |
| `--allowed-origin` | （下記） | `Origin` ヘッダーに許すホスト名 |

`--host` が loopback のときは、`Host` と `Origin` を localhost 系に限ります（DNS rebinding 対策）。それ以外のアドレスに束縛したときは検査しないので、製品側のリバースプロキシや認証の後ろに置いてください。このサーバーはファイルを書き込めるため、とくに認証の無い公開は避けてください。

`--host` をループバック以外（`0.0.0.0` など）にするときは、環境変数 `S1000D_HTTP_TOKEN` が必須です。無ければ起動しません。トークンを設定すると、束縛するアドレスによらず、`/mcp` への要求に `Authorization: Bearer <トークン>` を求め、一致しなければ 401 を返します（`/healthz` は認証なしで名前と版だけを返します）。

## 仕組み

組み立て・検証・修正・コメント・セグメントの処理はすべて共有ライブラリ [`@shuji-bonji/s1000d-core`](https://www.npmjs.com/package/@shuji-bonji/s1000d-core) にあり、このサーバーは引数の解釈と応答の形、そしてマニュアルから下書きへの変換（`src/convert/`）だけを持ちます。入力スキーマは core の `draft.schema.json` の定義を取り込んでいます。変換は `@shuji-bonji/s1000d-writer-mcp/convert` からも使えます。

## 開発

```sh
npm install
npm test            # 自作のテストデータ（tests/fixtures/）だけで動く
npm run test:spec   # 利用者が入手した配布物を使う（S1000D_SPEC_DIR で場所を指定。既定 ../../specs/s1000d/issue-7）
npm run build && S1000D_SPEC_DIR=/path/to/issue-7 S1000D_CSDB_DIR=/path/to/csdb npm start   # stdio で起動
```

## ライセンス

MIT。S1000D® は ASD の登録商標です。このソフトウェアは ASD とは無関係で、仕様書・スキーマ・公式サンプルを含みません。
