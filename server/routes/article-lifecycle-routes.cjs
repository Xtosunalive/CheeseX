// Component: Article-Lifecycle-Routes
// @responsible: 生命周期 transitions 边的公开端点（Wave3 走查缺口①阶段二）——按 OpenMAIC/Strapi
//               标准形态登记为每动作专用端点（POST /api/articles/lifecycle/:articleId/{action}），
//               状态合法性由服务端生命周期守卫执法；执行器全部委托既有单源服务（promote=validate→
//               promoteDraft 链、publish=审批状态机 transition 单驱动、archive=归档随迁语义、
//               retire=retireArticle 退役管理流），不造第二语义。写端点经统一执行工厂（WP-048）。
//               路径字面量逐条注册（contract-route-parity 静态扫描口径）。
// @inputs: articleWorkflowService（promote/archive/validateDraft）、approvalStateMachine（publish 单驱动）、
//          lifecycleReconciler（retire 实弹）、article-lifecycle.json（转移边单源）
// @outputs: 四条 POST 端点注册（执行器经 registerActionExecutor 在册）
// @context: SPEC-030 §十一＋Wave3 走查报告（docs/design/wave3-paper-walkthrough-article.md 缺口①）；
//           Master 2026-11-17 裁：promote/publish 通用端点、archive 独立端点、retire 纳入（confirmed 闸防误触）

const { registerActionExecutor, executeAction, checkActionAvailability } = require("../shared/action-execution-factory.cjs");
const { createError } = require("../shared/error-factory.cjs");
const path = require("node:path");
const { WORKING_ROOT } = require("../shared/article-lifecycle-paths.cjs");

function register(registerRoute, dependencies) {
  const { articleWorkflowService, approvalStateMachine, lifecycleReconciler, logger } = dependencies;
  const log = logger || { warn() {}, info() {} };
  const assertConfirmed = (ctx) => {
    if (ctx.body?.confirmed !== true) {
      throw createError("CONFIRMATION_REQUIRED", "生命周期写操作需要显式确认", 400);
    }
  };

  const __exec_lifecycle_promote = async function (ctx) {
    assertConfirmed(ctx);
    const draftPath = String((ctx.body && ctx.body.draftPath) || "").trim();
    if (!draftPath) throw Object.assign(new Error("promote 需要 draftPath（草稿 vault 相对路径）"), { code: "VALIDATION_ERROR", status: 400 });
    const resolvedPath = articleWorkflowService.resolveLifecycleDraft(ctx.request.params.articleId, draftPath, "promote");
    await articleWorkflowService.validateDraft(resolvedPath, {});
    return articleWorkflowService.promoteDraft(resolvedPath, true);
  };
  const __exec_lifecycle_publish = function (ctx) {
    assertConfirmed(ctx);
    // 单驱动：委托审批状态机 transition（approved→snapshot；批准哈希前置由审批机执法）
    const { articleId } = ctx.request.params;
    const availability = checkActionAvailability({
      actionId: "approval.transition",
      snapshot: ctx.snapshot,
      body: { operation: "publish" },
      params: { articleId },
    });
    if (!availability.allowed) {
      throw createError(availability.reason, "审批发布的动作条件未满足，请通过审批工作台处理", 403);
    }
    const candidate = articleWorkflowService.getStatusCandidate(articleId);
    return approvalStateMachine.transition(articleId, "publish", {
      sourcePath: candidate?.sourcePath,
      title: candidate?.title,
      product: candidate?.product,
      version: candidate?.version,
    });
  };
  const __exec_lifecycle_archive = function (ctx) {
    assertConfirmed(ctx);
    const draftPath = String((ctx.body && ctx.body.draftPath) || "").trim();
    if (!draftPath) throw Object.assign(new Error("archive 需要 draftPath（草稿 vault 相对路径）"), { code: "VALIDATION_ERROR", status: 400 });
    const resolvedPath = articleWorkflowService.resolveLifecycleDraft(ctx.request.params.articleId, draftPath, "archive");
    return articleWorkflowService.archiveDraft(resolvedPath, true);
  };
  const __exec_lifecycle_retire = function (ctx) {
    assertConfirmed(ctx);
    const candidate = articleWorkflowService.getStatusCandidate(ctx.request.params.articleId);
    if (!candidate?.sourcePath) throw createError("ARTICLE_NOT_FOUND", "当前文章没有可退役的工作副本", 404);
    if (path.posix.dirname(candidate.sourcePath) !== WORKING_ROOT) {
      throw createError("VALIDATION_ERROR", "嵌套工作副本暂不能从生命周期入口退役", 400);
    }
    return lifecycleReconciler.retireArticle({ basename: path.posix.basename(candidate.sourcePath), dryRun: false });
  };

  registerActionExecutor("articles.lifecycle.promote", __exec_lifecycle_promote);
  registerActionExecutor("articles.lifecycle.publish", __exec_lifecycle_publish);
  registerActionExecutor("articles.lifecycle.archive", __exec_lifecycle_archive);
  registerActionExecutor("articles.lifecycle.retire", __exec_lifecycle_retire);

  // 路径字面量逐条注册（contract-route-parity 契约⇄路由双向对齐口径）
  registerRoute("POST", "/api/articles/lifecycle/:articleId/promote", (req, res) => executeAction({ actionId: "articles.lifecycle.promote", executor: __exec_lifecycle_promote, request: req, reply: res }), "articles.lifecycle.promote");
  registerRoute("POST", "/api/articles/lifecycle/:articleId/publish", (req, res) => executeAction({ actionId: "articles.lifecycle.publish", executor: __exec_lifecycle_publish, request: req, reply: res }), "articles.lifecycle.publish");
  registerRoute("POST", "/api/articles/lifecycle/:articleId/archive", (req, res) => executeAction({ actionId: "articles.lifecycle.archive", executor: __exec_lifecycle_archive, request: req, reply: res }), "articles.lifecycle.archive");
  registerRoute("POST", "/api/articles/lifecycle/:articleId/retire", (req, res) => executeAction({ actionId: "articles.lifecycle.retire", executor: __exec_lifecycle_retire, request: req, reply: res }), "articles.lifecycle.retire");
  log.info({ event: "article-lifecycle-routes-registered", actions: ["promote", "publish", "archive", "retire"] });
}

module.exports = { register };
