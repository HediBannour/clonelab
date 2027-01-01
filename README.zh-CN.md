# CloneLab

**输入一个 HAR 文件，得到 OpenAPI 规范、带类型的客户端和模拟服务器。**

打开浏览器的 Network（网络）面板，像平时一样使用一个 Web 应用，把记录保存为 HAR 文件，交给 CloneLab。它会分析这个 API 的行为，写出全新的 MIT 代码，运行它并打分。全部在你自己的电脑上完成。[English](README.md)

[![输入一份网络记录，输出一个能响应请求的后端，得分 100/100。](docs/media/api.gif)](https://clonelab.sillageresearch.com/labs/api)

```bash
npx clonelab-agents analyze product.har
```

| 你会得到 | 内容 |
| --- | --- |
| `openapi.json` | 接口契约，OpenAPI 3.1 |
| `client.ts` | 带类型的客户端，支持重试、分页和流式响应 |
| `server.ts` | 模拟服务器，数据是虚构的，保存在内存中：`node server.ts` |
| `contract.test.ts` | 契约测试，可以按原来的用法检查任何服务器 |
| `evidence.md` | 哪些是看到的，哪些是推断的，哪些还没有人知道 |

读取记录时，令牌、姓名和消息内容会被丢弃，既不会出现在报告里，也不会出现在代码里。手边没有记录？`npx clonelab-agents demo api` 会分析一个虚构的例子。

想让智能体来做，运行一次 `npx clonelab-agents setup`，即可接入 Claude Code、Claude Desktop、Cursor 和 Codex。然后用自己的话提问：

> 用 CloneLab 分析 ~/Downloads/product.har，给我一个带类型的客户端和一个用于测试的后端。

也可以直接在智能体里安装：

| 工具 | 操作 |
| --- | --- |
| Claude Code | `/plugin install clonelab --marketplace HediBannour/clonelab` |
| Codex | `codex plugin marketplace add HediBannour/clonelab`，然后 `codex plugin add clonelab@clonelab` |
| Cursor、VS Code | [<img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="添加到 Cursor" height="28">](https://cursor.com/install-mcp?name=clonelab&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNsb25lbGFiLWFnZW50cyIsIm1jcCJdfQ%3D%3D) [<img src="https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white" alt="安装到 VS Code" height="28">](https://vscode.dev/redirect/mcp/install?name=clonelab&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22clonelab-agents%22%2C%22mcp%22%5D%7D) |

npm 上的包名是 `clonelab-agents`。用 `npm install -g clonelab-agents` 全局安装后，命令是 `clonelab`。

## 不只是 API

**从外部观察任何软件，重新写出干净的 MIT 代码。**

![给 CloneLab 看四样东西，得到四个程序：一个游戏、一个后端、一个智能体和一套设计系统。](docs/media/clonelab.gif)

画面里的产品都是虚构的，屏幕上的内容都是真实输出。

| 你展示的 | 你得到的 | 如何检查 |
| --- | --- | --- |
| **界面**：公开网页、截图或录屏 | 8 种格式的组件、动画曲线、设计变量 | 用鼠标和键盘实际操作并测量 |
| **API**：从浏览器网络面板保存的 HAR 文件 | 带类型的客户端、OpenAPI 3.1、能响应的后端、契约测试 | 调用每一条路由，再故意用错误的方式调用 |
| **智能体**：带工具调用的对话，或 MCP 工具列表 | 带审批、限额、重试和运行记录的执行框架，带实时事件的 API，控制台 | 一个故意捣乱的模型尝试绕过它 |
| **平台跳跃游戏**：镜头固定的录像，或角色的运动轨迹 | 一个新游戏：跳跃手感相同，关卡、画面和声音都是自己的 | 给每次跳跃计时，并让机器人通关 |
| **界面音效**：一段录音 | 不含任何音频文件的 Web Audio 代码，以及逐个调整音效的页面 | 播放每个声音，再测量一次 |
| **设计系统**：样式表或网页 | 一个只有二十个值的文件，以及由它推出的两套主题、十六个组件、CSS、Tailwind CSS 4、React Native 和设计令牌 | 在两套主题下测量每一对颜色 |

所有输入都用同一个命令，它会自己识别：

```bash
npx clonelab-agents analyze https://example.com
npx clonelab-agents analyze product.har
npx clonelab-agents analyze conversation.jsonl
npx clonelab-agents analyze jump.mp4 --as game
```

可以[在网站上](https://clonelab.sillageresearch.com)直接试用这六个实验室（英文）。

## 它会说明依据

- **看到的、推断的、假设的、未知的。** 报告里的每一句话都会标明属于哪一类、依据是什么。未知的部分会告诉你怎样去弄清楚。
- **`verify` 会真正运行代码**，并且断开网络，然后把结果写在每一句话旁边。满分 100，分为四部分，每部分 25 分，并指出最应该先改什么。
- **分数只属于得到它的那份代码。** 改动任何一个文件，就要重新打分。

## 环境要求

- **Node.js 22.13 或更高版本。** 生成的程序在 22.18 及以上版本可以直接运行。
- **Chrome、Edge 或 Chromium**：完整读取网页和大部分 `verify` 检查都需要。
- **ffmpeg**：处理视频，以及非 WAV 格式的声音。

`npx clonelab-agents doctor` 会告诉你缺少什么。它不会在你不知情的情况下安装任何东西。

## 净室原则与限制

CloneLab 只从外部观察行为，再根据自己的笔记写新代码。它不保留也不复用源代码、提示词、文字、标志、图片或音频，也不绕过登录、验证码或付费墙：遇到时会停下来并说明。没有遥测。

它只知道你给它看过的内容。服务器上隐藏的规则、你没有打开过的页面，它都不会知道。100 分表示代码做到了测量到的行为，并不表示与原产品完全相同。

完整的命令、格式、许可说明和限制见[英文 README](README.md)。本文由 AI 翻译，如有出入，以英文版为准；欢迎指正。

## 同一作者的项目

- [Movepedia](https://github.com/HediBannour/movepedia)：2000 多个 3D 健身动作，可免费用于你的应用。
- [Sillage Research](https://github.com/HediBannour/sillage-research)：免费的 React 组件、WebGL 效果和 100 个可直接复制的 SaaS 网站。

## 联系与许可

X：[@BannourHedi](https://x.com/BannourHedi)，邮箱：[hello@sillageresearch.com](mailto:hello@sillageresearch.com)。

[MIT](LICENSE) 许可，适用于 CloneLab 本身以及它写出的代码。`gsap` 格式使用的 [GSAP](https://gsap.com/community/standard-license/) 可以免费使用，但它有自己的许可，不是 MIT。

与 Anthropic、OpenAI、Cursor 以及你所分析的任何产品的制造者均无关联。
