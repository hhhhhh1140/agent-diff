# Agent Diff

**AI 操作的预览、可视化对比与时光机撤销工作台。**

像 Review Git PR 一样清晰地审查 AI Agent 的每一步文件修改与终端命令——支持**事前预览与风险拦截**、**双栏 / 单栏词级 Diff**、**多文件勾选批准**、**单文件/单步撤销与重做**，以及**任意节点时光机回滚**。

## 核心能力

- **事前预览审批队列（Pre-flight Review）**：AI 提议在写入磁盘前进入待审批队列，自动基于当前真实文件渲染精确 Diff 与风险评分（删除文件、修改 `.env`/认证路径、高危 `rm -rf` / `git reset --hard` 等），支持多文件勾选部分批准或拒绝。
- **高精可视化 Diff 引擎**：基于 Myers 算法提供双栏（Split）与单栏（Unified）对比视图，支持行内词级差异高亮、Hunk 折叠与目录树变更总览。
- **三级撤销与时光机回滚（Time-Travel Undo）**：
  1. **单文件撤销**：在多文件操作中仅还原某一个文件。
  2. **单步撤销 / 重做（Undo / Redo）**：一键恢复或重做某一步 AI 操作。
  3. **工作区时光机回滚**：将整个工作区精确还原至任意历史步骤或初始基线，且回滚操作本身也被快照记录，永不丢代码。
- **Shell 命令副作用追踪**：批准执行 Shell 命令时自动捕获退出码、标准输出/错误输出，并通过前后快照对比自动可视化该命令产生的所有磁盘文件变更。
- **无侵入实时文件监听（FS Watcher）**：直接接入任意本地目录（不污染目标目录 Git 状态），外部 AI Agent（如 Claude Code、Cursor 等）或编辑器修改磁盘文件时自动捕获 Diff 并保存可撤销快照。

## 快速开始

```bash
npm install
npm run dev
```

- 前端工作台：`http://localhost:5173`
- 本地后端 API：`http://127.0.0.1:4318`

或者构建后单进程启动：

```bash
npm run build
npm start
# 打开 http://127.0.0.1:4318
```

## CLI 使用示例

```bash
# 监听任意本地项目目录
node bin/agent-diff.mjs watch /path/to/your-project

# 向待审批队列提交一条文件修改提议
node bin/agent-diff.mjs propose --workspace ws_demo --title "新增工具函数" --file src/util.ts --action create --content-file ./util.ts

# 提交一条 Shell 命令等待人工预览审批
node bin/agent-diff.mjs run --workspace ws_demo --title "运行测试" -- npm test
```

## 快捷键

- `J` / `K`：在时间线步骤间上下切换
- `S` / `U`：快速切换双栏（Split）/ 单栏（Unified）Diff 视图
