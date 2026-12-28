# Pi Sieve

[English](README.md) | 简体中文

Pi Sieve 是一款按需调用 Jev 的 Pi 扩展。主模型在需要时调用 Sieve，对操作结果分类、评估假设的证据、检索项目记忆与指南，或在候选操作中做出选择。Sieve 返回结构化判断或参考资料。日常对话和无关工具调用不会触发 Jev，Sieve 也不会执行所选操作。

**源码兼容性：** Pi `>=0.86.1 <2.0.0`，Node **22.19 或更新版本**。完整测试已在 Pi 0.86.1 和 1.12.0 上通过。SDK 和安装包加载测试还覆盖 0.87.1、0.99.2、1.0.0、1.0.4、1.1.0、1.6.0、1.9.1 和 1.11.0。

**版本范围：** 已发布版本为 [v1.0.0](https://github.com/terencedotl/pi-sieve/releases/tag/v1.0.0)。本检出包含尚未发布的 1.3.1 候选版本，可用本地检出试用有限轮次的证据诊断及浏览器工具。只需要已发布的功能时，请[固定到发布标签](#其他安装选项)。

## 安装与登录

在终端运行：

```sh
pi install git:github.com/terencedotl/pi-sieve
pi list
pi
```

如果 Pi 已在运行，请在当前会话输入 `/reload`。在 **Pi 内**输入以下命令，在登录对话框填入自己的 [TypeSafe 密钥](https://console.typesafe.ai)。

```text
/login typesafe
```

Sieve 仅为认证注册 TypeSafe，主对话继续使用当前模型。Pi 将密钥保存到用户级 `auth.json`，下一次启用的 Sieve 工具调用才会验证密钥。凭证处理详见 [隐私说明](PRIVACY.md#credentials)。

未固定版本的安装可在终端更新，随后在 Pi 输入 `/reload`：

```sh
pi update git:github.com/terencedotl/pi-sieve
```

卸载时在终端运行：

```sh
pi remove git:github.com/terencedotl/pi-sieve
```

## 命令

在 Pi 内使用以下斜杠命令。

| 命令 | 作用 |
| --- | --- |
| `/sieve on` | 启用 Jev，用于检查、检索和候选选择。 |
| `/sieve off` | 停止 Jev 调用。检查返回原始观察，检索使用本地关键词，评分不返回选择。 |
| `/sieve status` | 查看启用状态、最近操作及原因、计数、耗时、模型和服务报告的 Token 用量。 |
| `/reload` | 安装或更新后重新加载扩展。 |
| `/login typesafe` | 通过 Pi 配置 TypeSafe API 密钥。 |

下面是供主模型调用的工具。安装或启用扩展后，由主模型自行判断何时调用这些工具。

| 工具 | 输入 | 结果 |
| --- | --- | --- |
| `sieve_inspect` | `source`、`mode`（`outcome` 或 `evidence`） | 逐条判断，降级时返回原始观察。 |
| `sieve_search` | `query` | 相关记忆和指南正文及来源路径。 |
| `sieve_score` | `context`、`question`、`criteria`、`options`，或 `context`、`profile` | 返回一个选项。服务不可用时不返回选择。 |

### 本地候选版本的工具

安装本地检出后，在 Pi 中输入 `/reload`：

```sh
pi install /path/to/pi-sieve
```

- `sieve_diagnose` 根据已获准读取的初始观察及最多两个后续批次评估证据。各批次使用相同的目标和稳定的条目 ID，只有仍待核实的条目会再次发送给 Jev。调用结果保留已完成的判断和待补证据。[诊断示例](README.md#complete-a-bounded-evidence-diagnosis)
- `sieve_browse` 在有明确授权的浏览任务中，以独立会话返回页面观察、来源和本地 JSON 记录。`sieve_browser_close` 可关闭保留的会话。安装 Chromium、权限边界、数据发送范围和结果验证方式见[浏览器工具说明](README.md#operate-and-crawl-web-pages)。

关闭 Jev 后，诊断工具返回待解释的证据，浏览器工具不可用。诊断的判断取决于所提供的证据，浏览器运行的完成状态也需要核对观察结果。

## 使用示例

英文版提供可复制的合成示例。需要创建示例文件时，请选用没有同名文件的临时项目。业务流程应由现有工具生成获准发送的观察数据。用本地代码处理可以直接校验的状态字段、退出码和计算。

- **对操作结果分类。** 将观察批次保存到 `.pi/sieve/observations/`。用不带 `.json` 的文件名作为 `source`，让 Pi 调用 `sieve_inspect`，并设置 `mode: outcome`。标签为 `completed`、`not_applied`、`partial`、`unknown`。工具逐条判断，超时本身不能证明操作是否生效。[结果分类示例](README.md#classify-operation-outcomes)
- **评估假设的证据。** 让 Pi 调用 `sieve_inspect`，并设置 `mode: evidence`。标签为 `supports`、`contradicts`、`unrelated`、`insufficient`，均针对同一文件的 `objective`。置信度由服务返回，判断仍须结合原始证据核对。[证据评估示例](README.md#assess-evidence-for-a-hypothesis)
- **检索项目资料。** 在 `.pi/sieve/memories/` 和 `.pi/sieve/guides/` 中保存带有 `name` 与获准上传的 `description` 的 Markdown，调用 `sieve_search`。工具先按关键词筛选摘要，再按需让 Jev 判断相关性。精确点名的资料优先，返回正文受预算限制。强制规则写入 `AGENTS.md`。[项目记忆示例](README.md#retrieve-a-project-memory)
- **选择候选操作。** 使用 `sieve_score` 比较候选，分数相同时按输入顺序选择。重复使用的问法和选项可保存到 `.pi/sieve/decisions/<name>.json`，调用时提供 `profile` 与本次 `context`。配置文件与内联问题、标准及选项分开使用。执行前仍须遵守项目规则和权限。该功能处于实验阶段。[候选操作配置示例](examples/decisions/payment-diagnostic.json)

工具调用后，用 `/sieve status` 确认是否使用了 Jev。

| 原因 | 含义 |
| --- | --- |
| `none` | 最近的 Jev 请求成功。 |
| `not_run` | 重置或启用后尚无已完成的操作。 |
| `disabled` / `missing_key` | Jev 已关闭，或缺少 TypeSafe 密钥。 |
| `no_candidates` | 没有需要评估的未点名候选。精确点名的资料仍可在本地返回。 |
| `timeout` | 请求超过 `timeoutMs`。检查降级结果后再决定是否调整超时。 |
| `invalid_input` / `invalid_config` | 检查输入字段、大小限制或配置值。 |
| `untrusted_project` | 通过 Pi 的项目受信任流程授权访问。 |
| `service_error` / `invalid_response` | 服务未返回可用结果，工具已经降级。 |

可用 `/sieve off` 重复执行检查或检索，对照本地模式。如果找不到 `/sieve`，请在终端检查 `pi list`，然后在 Pi 输入 `/reload`。

## 配置

可在目标项目的 `.pi/sieve.json` 中设置以下选项。更改从下一次工具调用起生效。配置文件不接受密钥或其他 API 地址。未知字段及无效的值会停止操作。

```json
{
  "enabled": true,
  "model": "jev-1.13.0",
  "timeoutMs": 1500
}
```

| 字段 | 默认值 | 用途 |
| --- | --- | --- |
| `enabled` | `true` | 启用工具。斜杠命令可在当前会话覆盖此值。 |
| `model` | `jev-1.13.0` | Jev 模型。 |
| `timeoutMs` | `1500` | 请求超时，包含读取响应的时间。 |
| `maxCandidates` | `40` | 检索候选及检查条目上限，检查最多处理 40 条。 |
| `memoryDirs` | `[".pi/sieve/memories"]` | 项目记忆检索目录。 |
| `guideDirs` | `[".pi/sieve/guides"]` | 指南检索目录。 |
| `maxDocuments` | `6` | 返回的记忆和指南总数上限。 |
| `contextChars` | `8000` | 返回资料的字符预算。 |
| `includeThreshold` | `0.5` | 未点名资料的相关性阈值。 |

观察文件最多 32 KiB、40 条观察，每条最多 4,000 字符，`objective` 最多 2,000 字符。评分支持 1–40 个选项与 2–10 个评分等级，请求最多 64,000 字节。检索查询最多 8,000 字符，跳过超过 64 KiB 的 Markdown 及符号链接。资料正文超出返回预算时，只返回来源路径。超时和相关性阈值是实验默认值。

## 数据与凭证

- 检查会向 TypeSafe 发送完整目标和观察正文，只应使用获准上传的资料。
- 检索会向 TypeSafe 发送主模型编写的查询和候选摘要。所选资料正文送给主模型提供商。
- 评分会向 TypeSafe 发送提供的上下文及解析后的问题、评分标准和选项。主模型生成的参数可能包含会话信息。
- 候选版本的诊断会向 TypeSafe 发送评估所需的目标与观察正文。浏览器工具会发送任务目标、有限的页面文本、控件信息及操作记录，页面证据保存在本地 `.pi/sieve/browser-runs/`。可选的保留会话只在独立浏览器的内存中保留 Cookie。[浏览器数据范围](README.md#data-and-credentials)

Pi 已保存的 TypeSafe 凭证优先于 `TYPESAFE_API_KEY`。非交互运行时可在启动 Pi 前设置该变量。Sieve 不加载 `.env`。Pi 可在 `auth.json` 中使用密钥管理器命令，也可能以明文存储直接输入的密钥。请勿把凭证放进提示词、示例或项目配置。[Pi 认证文档](https://pi.dev/docs/latest/providers#key-resolution)

Sieve 没有额外遥测或会话缓存。工具结果可以保存在 Pi 会话中，包括降级时返回的原始观察。可将 `.pi/sieve/` 和 `.pi/sieve.json` 加入项目的 `.gitignore`。[完整隐私说明](PRIVACY.md)

## 降级与缓存行为

对于有效输入，停用、缺少凭证、超时或服务响应不可用时，检查返回原始观察，检索返回有上限的本地结果，评分不返回选择。工具不会自动重试。无效输入、无效配置或未信任的项目不返回私有内容。取消或切换模式时不会沿用旧结果。重新加载或切换会话会重置会话覆盖项和诊断状态。

Sieve 追加普通的工具消息，保持工具定义固定。已有消息前缀保持完整，新增工具结果仍会增加输入。供应商的缓存命中取决于实际请求和服务条件。

## 验证

一次使用 Sol medium 的探索性对照中，主模型 Token 数从 63,760 减至 50,728（含缓存输入，减少 **20.4%**）。Jev 另外使用 42,105 个输入 Token 和 7,149 个输出 Token。两组每阶段均由主模型发起两次请求。操作结果一致性均为 72/72，证据判断为 72/72 与 69/72，Jev 组严格通过的证据运行数为 0/3。

该实验是对 48 条独立编写的观察进行的 12 次运行，采用 10 秒超时，其中一次 Jev 请求超过 1.5 秒默认值。尚未确认稳定的速度或总费用收益。[Pi Sieve Bench 方法与限制](https://github.com/terencedotl/pi-sieve-bench)

## 其他安装选项

仅在当前项目安装：

```sh
pi install -l git:github.com/terencedotl/pi-sieve
```

固定到已发布版本：

```sh
sieve_version=v1.0.0
pi install "git:github.com/terencedotl/pi-sieve@$sieve_version"
```

固定安装需要明确选择新标签才能升级。按项目安装或卸载时使用 `-l`，更改后重新加载 Pi。卸载扩展会保留认证信息。若需删除已保存的 TypeSafe 凭证，请执行 `/logout` 并选择 TypeSafe，另行管理环境变量中的密钥。当前没有 npm 发行包。[Pi 包管理文档](https://pi.dev/docs/latest/packages)

## 开发、发布与许可证

```sh
git clone https://github.com/terencedotl/pi-sieve.git
cd pi-sieve
npm ci --ignore-scripts
pi -e ./src/index.ts
```

上述命令为当前会话加载扩展。通过 `pi install .` 持久安装时需保留本地检出目录。[贡献指南](CONTRIBUTING.md)

当前发布版本为 [v1.0.0](https://github.com/terencedotl/pi-sieve/releases/tag/v1.0.0)。工具接口、配置与命令在 1.x 内遵循语义化版本规范。模型判断、正确率与耗时以实际证据为准。发布详情见 [GitHub Releases](https://github.com/terencedotl/pi-sieve/releases)。

项目采用 [Apache-2.0](LICENSE) 许可证，由独立维护者开发。
