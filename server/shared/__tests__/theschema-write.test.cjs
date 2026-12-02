// 层级：纯单元＋Adapter 契约（唯一门形态）。
// WP-079 收口断言：TheSchema 文件的写只经仓内通道（主源 data/theschema ∪ 显式钉扎 THESCHEMA_DIR 领地），
// vault 侧落点未被钉扎即 fail-closed——这是 SPEC-012 F1「经合法通道写回 vault 须构造性不可能」的立法原意
// 与 A1-2 在册断言（迁移窗翻回＝读得到、写不进）在咽喉层的等价钉，不因换实现而松。
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const test = require("node:test");
const { writeTheSchemaFile, replaceTheSchemaFile } = require("../theschema-write.cjs");
const { contentRevision, ABSENT_REVISION } = require("../vault-io.cjs");

const LEDGER = "schema_version: 1\ndecisions: []\n";

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

/** 钉扎一块仓外自含领地（repo-schema-io 认的合法领地），并备好 vault 根。 */
function pinnedTerritory(t) {
  const previous = process.env.THESCHEMA_DIR;
  const base = tmpDir("throat-");
  process.env.THESCHEMA_DIR = path.join(base, "TheSchema");
  t.after(() => {
    if (previous === undefined) delete process.env.THESCHEMA_DIR;
    else process.env.THESCHEMA_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  return path.resolve(process.env.THESCHEMA_DIR);
}

test("钉扎领地内更新写：凭据齐即落盘，内容为唯一事实", function (t) {
  const dir = pinnedTerritory(t);
  const target = path.join(dir, "article_associations.yaml");
  writeTheSchemaFile(target, LEDGER, { expectedContentHash: ABSENT_REVISION, summary: "首建" });
  assert.equal(fs.readFileSync(target, "utf8"), LEDGER);
});

test("缺凭据即拒（不盲覆盖），磁盘零落盘", function (t) {
  const dir = pinnedTerritory(t);
  const target = path.join(dir, "article_associations.yaml");
  writeTheSchemaFile(target, LEDGER, { expectedContentHash: ABSENT_REVISION, summary: "首建" });
  assert.throws(
    () => writeTheSchemaFile(target, "decisions: [污染]\n", { summary: "无凭据覆盖" }),
    (error) => error.code === "SCHEMA_REVISION_REQUIRED",
    "更新写凭据必填（PR-083 同闸形）",
  );
  assert.equal(fs.readFileSync(target, "utf8"), LEDGER, "拒绝后磁盘未被覆盖");
});

test("过期基线即拒并回 409 形冲突码，原内容不丢", function (t) {
  const dir = pinnedTerritory(t);
  const target = path.join(dir, "article_associations.yaml");
  writeTheSchemaFile(target, LEDGER, { expectedContentHash: ABSENT_REVISION, summary: "首建" });
  const second = "schema_version: 1\ndecisions:\n  - articleId: ART-2\n";
  writeTheSchemaFile(target, second, { expectedContentHash: contentRevision(LEDGER), summary: "追加" });
  assert.throws(
    () => writeTheSchemaFile(target, "盲覆盖\n", { expectedContentHash: contentRevision(LEDGER), summary: "拿过期首建基线" }),
    (error) => error.code === "SCHEMA_REVISION_CONFLICT" && error.status === 409,
  );
  assert.match(fs.readFileSync(target, "utf8"), /ART-2/, "冲突写未落盘");
});

test("vault 侧落点未钉扎 → fail-closed 且册内零落盘（A1-2 语义在咽喉层不失）", function (t) {
  const previous = process.env.THESCHEMA_DIR;
  delete process.env.THESCHEMA_DIR; // 未钉扎＝生产形态：合法领地只有仓内 data/theschema
  const vault = tmpDir("throat-vault-");
  t.after(() => {
    if (previous !== undefined) process.env.THESCHEMA_DIR = previous;
    fs.rmSync(vault, { recursive: true, force: true });
  });
  const vaultSide = path.join(vault, "知识库", "TheSchema", "enums.yaml");
  assert.throws(
    () => writeTheSchemaFile(vaultSide, LEDGER, { expectedContentHash: ABSENT_REVISION, summary: "迁移窗翻回态" }),
    (error) => error.code === "REPO_SCHEMA_DESTINATION",
    "TheSchema 文件不得经咽喉写回 vault（SPEC-012 F1 立法原意）",
  );
  assert.equal(fs.existsSync(vaultSide), false, "拒写即零落盘");
  assert.equal(fs.existsSync(path.dirname(vaultSide)), false, "连目录都不该被建出来");
});

test("全权替换同样单路：钉扎领地可用、vault 侧未钉扎即拒", function (t) {
  const dir = pinnedTerritory(t);
  const repoTarget = path.join(dir, "versions.yaml");
  replaceTheSchemaFile(repoTarget, "schema_version: 1\n", { summary: "注册表全权替换" });
  assert.equal(fs.readFileSync(repoTarget, "utf8"), "schema_version: 1\n", "生成器形态免凭据可整表替换");
  const previous = process.env.THESCHEMA_DIR;
  delete process.env.THESCHEMA_DIR;
  const vault = tmpDir("throat-vault2-");
  t.after(() => {
    process.env.THESCHEMA_DIR = previous;
    fs.rmSync(vault, { recursive: true, force: true });
  });
  assert.throws(
    () => replaceTheSchemaFile(path.join(vault, "知识库", "TheSchema", "versions.yaml"), "x\n", { summary: "误写 vault" }),
    (error) => error.code === "REPO_SCHEMA_DESTINATION",
  );
});

// ── WP-203 测试回落拒写闸（repo-schema-io 落点谓词）──
const { REPO_SCHEMA_ROOT, listGitSnapshots, readGitSnapshot, repoWrite } = require("../repo-schema-io.cjs");
const { execFileSync } = require("node:child_process");

test("git 历史适配器按目标文件所属仓解析，并规范化 macOS 临时路径别名", function (t) {
  const base = tmpDir("schema-history-e2e-");
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const target = path.join(base, "知识库", "TheSchema", "enums.yaml");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "modules: {}\n");
  execFileSync("git", ["init", "-q"], { cwd: base });
  execFileSync("git", ["add", "--", "知识库/TheSchema/enums.yaml"], { cwd: base });
  execFileSync("git", ["-c", "user.name=U3 Test", "-c", "user.email=u3@example.invalid", "commit", "-qm", "fixture"], { cwd: base });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: base, encoding: "utf8" }).trim();
  const alias = path.join(os.tmpdir(), path.basename(base), "知识库", "TheSchema", "enums.yaml");
  const snapshots = listGitSnapshots(alias);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].id, sha.slice(0, 10));
  assert.equal(readGitSnapshot(alias, sha), "modules: {}\n");
});

test("git 历史适配器可读取并回滚已提交删除的 schema 文件", function (t) {
  const base = tmpDir("schema-history-deleted-");
  const schemaDir = path.join(base, "知识库", "TheSchema");
  const target = path.join(schemaDir, "enums.yaml");
  const previous = process.env.THESCHEMA_DIR;
  process.env.THESCHEMA_DIR = schemaDir;
  t.after(() => {
    if (previous === undefined) delete process.env.THESCHEMA_DIR;
    else process.env.THESCHEMA_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  fs.mkdirSync(schemaDir, { recursive: true });
  fs.writeFileSync(target, "modules: {}\n");
  execFileSync("git", ["init", "-q"], { cwd: base });
  execFileSync("git", ["add", "--", "知识库/TheSchema/enums.yaml"], { cwd: base });
  execFileSync("git", ["-c", "user.name=U3 Test", "-c", "user.email=u3@example.invalid", "commit", "-qm", "create schema"], { cwd: base });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: base, encoding: "utf8" }).trim();
  fs.unlinkSync(target);
  execFileSync("git", ["add", "-u"], { cwd: base });
  execFileSync("git", ["-c", "user.name=U3 Test", "-c", "user.email=u3@example.invalid", "commit", "-qm", "delete schema"], { cwd: base });

  const snapshots = listGitSnapshots(target);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].id, sha.slice(0, 10));
  repoWrite(target, readGitSnapshot(target, sha), { silent: true });
  assert.equal(fs.readFileSync(target, "utf8"), "modules: {}\n");
});

test("WP-203 闸：测试上下文写真仓 data/theschema → 拒且零落盘（夹具投影穿透实录防线）", function (t) {
  const previous = { dir: process.env.THESCHEMA_DIR, runnerRoot: process.env.NODE_TEST_RUNNER_ROOT };
  delete process.env.THESCHEMA_DIR; // 未钉扎；本进程由 node --test 拉起，NODE_TEST_CONTEXT 在场＝测试上下文
  // 跑批器仓根标记自设（语义单测两态可测：npm run test:node 由 buildRunnerEnv 下发同值；直跑 node --test 无标记）
  process.env.NODE_TEST_RUNNER_ROOT = path.resolve(REPO_SCHEMA_ROOT, "..", "..");
  const realRepoTarget = path.join(REPO_SCHEMA_ROOT, "wp203-probe-should-not-exist.yaml");
  t.after(() => {
    if (previous.dir === undefined) delete process.env.THESCHEMA_DIR;
    else process.env.THESCHEMA_DIR = previous.dir;
    if (previous.runnerRoot === undefined) delete process.env.NODE_TEST_RUNNER_ROOT;
    else process.env.NODE_TEST_RUNNER_ROOT = previous.runnerRoot;
    fs.rmSync(realRepoTarget, { force: true });
  });
  assert.throws(
    () => replaceTheSchemaFile(realRepoTarget, "schema_version: 1\n", { summary: "测试态禁写真仓" }),
    (error) => error.code === "REPO_SCHEMA_TEST_WRITE",
    "测试上下文禁写真仓 data/theschema（fail-closed）——测试领地请钉扎 THESCHEMA_DIR",
  );
  assert.equal(fs.existsSync(realRepoTarget), false, "拒写即零落盘");
});

test("WP-203 生产分支保持：无 NODE_TEST_CONTEXT 的子进程写真仓唯一名文件成功且即清", function (t) {
  // 真进程证据：生产上下文（无 NODE_TEST_CONTEXT）回落仓内＝生产正解，闸不得误伤（真 vault 迁离后唯一写径）。
  const probe = path.join(REPO_SCHEMA_ROOT, `wp203-prod-probe-${process.pid}.yaml`);
  t.after(() => fs.rmSync(probe, { force: true }));
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT; // 生产形态子进程
  const out = execFileSync(
    process.execPath,
    [
      "-e",
      `const { replaceTheSchemaFile } = require(${JSON.stringify(path.join(__dirname, "..", "theschema-write.cjs"))});
       replaceTheSchemaFile(${JSON.stringify(probe)}, "schema_version: 1\\n", { summary: "WP-203 生产分支真进程证据" });
       console.log("written");`,
    ],
    { env: childEnv, encoding: "utf8" },
  );
  assert.match(out, /written/);
  assert.equal(fs.readFileSync(probe, "utf8"), "schema_version: 1\n", "生产形态写成功");
});

// ── WP-206 待修项清账：仓内 TheSchema 写接入遥测留痕（schema-repo-write）──
const { TRACE_KINDS, getTelemetryStore } = require("../persistence/telemetry-store.cjs");

test("遥测留痕：钉扎领地写 → schema-repo-write 痕迹（territory=pinned，载荷含 path/bytes/revision/summary）", function (t) {
  const dir = pinnedTerritory(t);
  const target = path.join(dir, "versions.yaml");
  const content = "schema_version: 1\n";
  replaceTheSchemaFile(target, content, { summary: "遥测留痕断言" });
  const trace = getTelemetryStore("repo-schema-io").latestTrace(TRACE_KINDS.SCHEMA_REPO_WRITE);
  assert.ok(trace, "落盘成功即应有 schema-repo-write 痕迹");
  const moduleRoot = path.resolve(REPO_SCHEMA_ROOT, "..", ".."); // 与 repo-schema-io 内部 ROOT 同一推导，规避 /tmp realpath 别名差层
  const expectedPath = path.relative(moduleRoot, target).split(path.sep).join("/");
  assert.equal(trace.payload.path, expectedPath);
  assert.equal(trace.payload.territory, "pinned");
  assert.equal(trace.payload.bytes, Buffer.byteLength(content, "utf8"));
  assert.match(trace.payload.revision, /^sha256:[0-9a-f]{64}$/);
  assert.equal(trace.payload.summary, "遥测留痕断言");
});

test("遥测留痕：THESCHEMA_REPO_FALLBACK_DIR 注入口写 → territory=fallback；silent 只静默 stderr 行痕迹照记", function (t) {
  const previous = { dir: process.env.THESCHEMA_DIR, fb: process.env.THESCHEMA_REPO_FALLBACK_DIR };
  delete process.env.THESCHEMA_DIR;
  const base = tmpDir("throat-fallback-");
  process.env.THESCHEMA_REPO_FALLBACK_DIR = path.join(base, "TheSchema");
  t.after(() => {
    if (previous.dir === undefined) delete process.env.THESCHEMA_DIR;
    else process.env.THESCHEMA_DIR = previous.dir;
    if (previous.fb === undefined) delete process.env.THESCHEMA_REPO_FALLBACK_DIR;
    else process.env.THESCHEMA_REPO_FALLBACK_DIR = previous.fb;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const target = path.join(path.resolve(process.env.THESCHEMA_REPO_FALLBACK_DIR), "enums.yaml");
  fs.mkdirSync(path.dirname(target), { recursive: true }); // repoWrite 不建父目录（建目录是咽喉层 prepareDirectory 职责）
  repoWrite(target, "modules: {}\n", { silent: true }); // silent：stderr 行静默，遥测照记（审计面不受静默影响）
  const trace = getTelemetryStore("repo-schema-io").latestTrace(TRACE_KINDS.SCHEMA_REPO_WRITE);
  assert.ok(trace, "silent 写也应有痕迹");
  assert.equal(trace.payload.territory, "fallback");
  assert.equal(trace.payload.path.endsWith("TheSchema/enums.yaml"), true);
});

test("遥测留痕：拒写路径零痕迹（fail-open 只覆盖成功写，目的执法照旧在写前拒）", function (t) {
  const before = getTelemetryStore("repo-schema-io").listTraces(TRACE_KINDS.SCHEMA_REPO_WRITE).length;
  const previous = process.env.THESCHEMA_DIR;
  delete process.env.THESCHEMA_DIR;
  const vault = tmpDir("throat-trace-reject-");
  t.after(() => {
    if (previous !== undefined) process.env.THESCHEMA_DIR = previous;
    fs.rmSync(vault, { recursive: true, force: true });
  });
  assert.throws(
    () => writeTheSchemaFile(path.join(vault, "知识库", "TheSchema", "enums.yaml"), LEDGER, { expectedContentHash: ABSENT_REVISION, summary: "拒写不得留痕" }),
    (error) => error.code === "REPO_SCHEMA_DESTINATION",
  );
  const after = getTelemetryStore("repo-schema-io").listTraces(TRACE_KINDS.SCHEMA_REPO_WRITE).length;
  assert.equal(after, before, "拒写零痕迹");
});
