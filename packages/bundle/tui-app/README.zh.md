---
description: "dsh 终端 bundle：基于 dsh-base 的进程内 Ink 聊天应用，面向无法或不想运行 Web 应用的用户。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tui

[English](README.md) | 中文

## 摘要

`dsh --profile tui` 在终端里打开交互式聊天，使用与 Web 应用相同的 Agent、工具、权限预设和持久化会话。它运行在 `dsh` 进程内，不打开端口、浏览器或 HTTP 服务，因此适用于只有终端可用的机器。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

```sh
export DEEPSEEK_API_KEY=...            # or run /login inside the app
dsh --profile tui                      # new Session
dsh --profile tui "explain this repo"  # new Session with a first prompt
dsh --profile tui --resume             # newest Session recorded in this directory
dsh --profile tui --resume <id>        # an exact Session
dsh --profile tui --permission-mode workspace-write --approval-policy ask
dsh --profile tui --lang zh            # interface language: en or zh (default follows DSH_LANG, LC_ALL, LANG)
```

应用需要交互式终端。脚本请使用 `--profile headless`。

### 输入框

| 按键 | 作用 |
|---|---|
| Enter | 发送 |
| Alt+Enter，或 `\` 后回车 | 换行 |
| ←/→、Ctrl+A/E | 移动光标；Ctrl+U/K/W 删除到行首、行尾、上一个词 |
| ↑/↓ | 在多行间移动；位于首行或末行时浏览已发送的提示词 |
| 在补全项上按 Tab 或 Enter | 接受 `/命令` 或 `@文件` 补全 |
| Esc | 关闭补全；中断运行中的回合 |
| Ctrl+C | 中断运行中的回合；清空输入框；然后退出 |
| Ctrl+D | 输入框为空时退出 |

`@路径` 通过与 Web 应用相同的服务插入文件引用。它不会附带文件内容，模型用自己的工具读取文件。

### 对话框

- **审批：** `y` 允许一次，`n` 或 Esc 拒绝。
- **模型提问：** ↑/↓ 选择并按 Enter；多选时用空格切换；最后一行可输入自定义答案；Esc 跳过。
- **`/model`、`/effort`、`/resume` 的选择器：** ↑/↓、Enter、Esc。

### 命令

| 命令 | 作用 |
|---|---|
| `/help` | 列出内置命令和插件命令 |
| `/model [id]`、`/effort [id]` | 为本会话选择模型或推理强度 |
| `/permissions [预设]`、`/approvals ask\|never` | 查看或设置权限预设与审批策略 |
| `/resume`、`/new` | 切换到本目录的历史会话，或新建会话 |
| `/fork`、`/rewind` | 在最近完成的回合处分叉出新会话；或回到某条历史提示词之前，并把该提示词放回输入框 |
| `/schedule [add in\|every\|daily\|weekly\|cron …]`、`/schedule pause\|resume\|run\|rm <id>` | 向本会话投递的定时提示词 |
| `/rename <标题>`、`/export [文件]` | 设置会话标题；把对话保存为 Markdown |
| `/agents`、`/jobs [kill <id>]` | 列出子代理；列出或停止后台任务 |
| `/login`、`/login status`、`/logout` | 保存、查看或清除 API 密钥（输入隐藏） |
| `/image <路径>`、`/image clear` | 为下一条提示词暂存 PNG、JPEG、WebP 或 GIF；丢弃已暂存的图片 |
| `/diff [n]` | 列出最近一轮改动的文件，或显示第 `n` 个文件的 diff |
| `/files [路径]`、`/open <路径> [行号]` | 列出目录；以文本形式预览文本、PDF（需要 `pdftotext`）或 docx、pptx、xlsx 文件（需要 `unzip`），每次 200 行 |
| `/stats`、`/outline`、`/trajectory [轮次]`、`/team [on\|off]` | 会话统计；每轮的首个提示词与回答；带耗时的事件账本；Agent Team 任务板 |
| `/settings [条目]`、`/settings set <条目> <路径> <值>`、`/settings unset <条目> <路径>` | 实时查看或修改插件设置；密钥字段会被拒绝（请用 `/login`） |
| `/mcp [add <名称> <命令…\|url>\|rm\|restart\|signout\|auth <名称>]` | 列出、添加、删除、重启 MCP 服务器，退出其登录或登录（打印需在浏览器打开的 OAuth 页面） |
| `/plugin add\|remove\|ls …` | 对本配置文件运行包管理操作；重启后生效 |
| `/feedback [up\|down [备注]\|clear]`、`/quote [n]` | 给最近的回答打分；把之前的消息引用到输入框 |
| `/export log [文件]` | 把原始会话日志保存为 JSON 行 |
| `/web <url>`、`/search <查询>` | 以文本获取网页；搜索网页（使用已配置的 web 提供方） |
| `/shell` | 在工作目录打开交互式 shell；`exit` 返回应用 |
| `/skills [名称]` | 列出模型可加载的技能，或查看某个技能 |
| `/deliverables` | 列出模型在本会话中提交的文件；用 `/open` 预览其中一个 |
| `/ref [搜索词]` | 选择另一个会话并插入 `@` 引用，让模型获得它的只读快照 |
| `/status`、`/plugins` | 显示模型、推理强度、权限、目录和密钥状态；列出已加载的插件（用 `dsh plugin` 修改） |
| `/clear`、`/session`、`/interrupt`、`/exit` | 清屏、打印会话 id、中断、退出 |

以 `!` 开头的行会在工作目录中以你自己的权限运行 shell 命令，不经过模型及其沙箱，输出只显示在对话里。其他插件注册的命令（如 `/goal`、`/plan`、`/compact`）通过 commands 服务执行，并出现在补全和 `/help` 中。模型的待办列表显示在输入框上方。

-----

<a id="understand-the-implementation"></a>
## 了解实现

| 文件 | 作用 |
|---|---|
| [`cordis.patch.yml`](cordis.patch.yml) | 在 `dsh-base` 之上挂载启动解析器、`tool-ask-user`、文件引用和运行器；关闭配置热重载 |
| [`src/startup.ts`](src/startup.ts) | 把提示词、`--resume` 和权限选项解析为 `tuiStartup` |
| [`src/index.ts`](src/index.ts) | 创建或恢复 Agent，应答审批与提问请求，切换会话，接入命令 |
| [`src/controller.ts`](src/controller.ts) | 与框架无关的对话存储，由会话事件和实时流帧折叠而成；回放使用同一折叠逻辑 |
| [`src/input.ts`](src/input.ts) | 输入缓冲区、补全检测、历史 |
| [`src/commands.ts`](src/commands.ts) | 基于窄宿主接口的内置斜杠命令 |
| [`src/ui.ts`](src/ui.ts) | Ink 组件 |

对话内容由会话日志推导，所以恢复的会话显示相同的历史。注入的模型上下文不会显示。同一时间只打开一个 Agent；切换会话会先落盘并释放前一个。

-----

<a id="model-experience"></a>
## 模型体验

无，因为运行器把每条提示词作为普通用户消息提交，其余提示词段落和工具由组合进来的 base 行与 `tool-ask-user` 负责。

#### KV Cache 影响

运行器不会向请求前缀添加内容。挂载 `tool-ask-user` 会在会话开始时加入它的 schema，因此会话期间不会改变前缀；`/model` 和 `/effort` 会像 Web 应用一样开启新的请求序列。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- 暂不支持：可交互的浏览器面板（`/web` 以文本显示网页）、带排版的 Office 和 PDF 预览（`/open` 只显示其中的文字）、远程执行主机和设备中心、DeepSeek 聊天导入，以及 Web 的推荐卡片。
- 仅当提供方公布模型目录时，`/model` 才会列出模型；否则使用 `/model <id>`。
- `--lang zh` 会翻译固定的界面文字和内置命令摘要；插件命令摘要、提示和错误信息仍为英文。

<a id="dev-note"></a>
### 开发备注

无。
