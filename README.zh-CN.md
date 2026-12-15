# CausalGuard · A/B 实验诊断工作台

[English](README.md) · **中文** · [在线演示](https://plii05.github.io/CausalGuard/) · [设计说明](docs/design.zh-CN.md) · [更新记录](CHANGELOG.md)

CausalGuard 帮助实验分析师和产品负责人判断一项改动是否值得上线。它先检查分流，再估计整体效果，最后用独立样本验证哪些人群可能受损。可以直接在浏览器中分析 CSV，也可以用 Python 批量生成报告。

[![模拟留存实验中的分流、决策建议和方差缩减](docs/images/workspace-zh.png)](https://plii05.github.io/CausalGuard/)

## 从一个业务问题开始

| 问题 | 打开案例 | 重点看什么 |
|---|---|---|
| 把首次等待从第 30 关推迟到第 40 关，能提高留存吗？ | [Cookie Cats 真实实验](https://plii05.github.io/CausalGuard/cookie-cats.html) | 第 7 日留存、分流假设与上线建议 |
| 整体留存持平，是否可以全量上线？ | [模拟留存实验](https://plii05.github.io/CausalGuard/) | 切换 T/X 学习器，查看高价值用户在独立验证集中的变化 |
| 多次查看点击率，会增加误报吗？ | [点击率实验](https://plii05.github.io/CausalGuard/import.html?demo=ctr) | 在 1,000、2,000、4,000 人三个节点比较校正区间 |
| 小样本能完整找出受损人群吗？ | [统计可靠性验证](https://plii05.github.io/CausalGuard/reliability.html) | 切换样本量，区分发现部分人群和完整识别 |
| 如果只有 5% 的用户受损，能及时发现吗？ | [八种人群对照实验](https://plii05.github.io/CausalGuard/reliability.html#benchmark) | 比较预设分层、线性交互回归、T 和 X 的识别率与误标率 |

### 真实案例的决策依据

Cookie Cats 共有 90,189 名玩家。首次等待推迟到第 40 关后，第 7 日留存从 19.02% 降到 18.20%，相差 **−0.82 个百分点**，多重比较校正后的区间为 −1.40 至 −0.24 个百分点。建议保留第 30 关，并核查原始分流计划和曝光日志。

公开数据没有说明计划分流比例。假设各分一半，分流检验的 p 值为 0.00861，未触发工具默认的 0.001 暂停阈值。数据缺少实验前特征，因此本案例只比较原始留存率。用实验后的游戏局数给玩家分层会引入偏差。

[完整业务复盘](docs/cookie-cats.zh-CN.md) · [复现脚本](examples/cookie_cats.py) · [汇总结果](web/cookie-cats.json)

<details>
<summary>展开查看 Cookie Cats 的真实案例页面</summary>

[![第 7 日留存对比、分流提醒和人数换算](docs/images/cookie-cats-zh.png)](https://plii05.github.io/CausalGuard/cookie-cats.html)

</details>

### 如何理解模拟验证

在 2,000 次模拟中，真实效应为提升 4 个百分点时，原始均差的检出率为 71.25%，使用实验前指标做 CUPED 调整后为 86.95%。在两个指标都没有真实变化、按计划查看三次的条件下，至少一次误报的比例由 20.25% 降至 3.70%。

另一组模拟预先设定了可观测的受损群体。每种样本量重复 200 次，两种学习器完整识别受损人群的次数均为 4,000 人时 44 次、24,000 人时 200 次。样本量和特征可用性都会影响实际表现，不能将这组结果当作真实玩家的预测准确率。

[模拟条件与区间](README.md#simulation-validation) · [验证脚本](examples/reliability.py) · [结果数据](web/reliability.json)

新增的[人群实验](docs/segment-benchmark.zh-CN.md)在 8 个场景中分别重复了 400 次。基准场景中，X-Learner 在 208 次实验里发出负向告警，平均只识别了 31.98% 的受损用户。当受损用户仅占 5% 时，平均识别率降到 2.03%。如果已知某类用户需要重点保护，应提前确定分层和样本量。

### 动手复现

| 笔记或脚本 | 运行后可以核对 |
|---|---|
| [01 · Cookie Cats 业务复盘](notebooks/01_cookie_cats_analysis.ipynb) | 根据回访人数还原留存区间，换算每万名玩家的预期影响 |
| [02 · CUPED 模拟验证](notebooks/02_cuped_validation.ipynb) | 复跑配对实验，对照检出率、误报率和区间覆盖率 |
| [03 · 人群效应分析](notebooks/03_heterogeneous_effects.ipynb) | 比较四种方法的识别率、误标率和零效应下的误报次数 |
| [SQL 案例](sql/) | 核查真实留存人数，用独立模拟日志计算七日有序转化漏斗 |

三份笔记保留了运行结果，默认可用仓库内的汇总数据离线执行。可按[真实案例说明](docs/cookie-cats.zh-CN.md)准备原始 CSV，并将 `COOKIE_CATS_CSV` 设成该文件的绝对路径，额外运行 SQL 全量核查。

## 快速使用

**网页端**可直接打开[上传页面](https://plii05.github.io/CausalGuard/import.html)，用[示例 CSV](web/example.csv) 试跑。需要离线使用时，下载 [offline.html](web/offline.html) 后在浏览器打开。数据在本机处理。

**Python 端**需要 Python 3.10 或更高版本。在仓库根目录运行以下命令，生成 [Markdown 决策简报](examples/retention-brief.md)、离线 HTML 和 JSON 报告。

```bash
python -m pip install .
causalguard demo --brief brief.md --html report.html --output report.json
```

使用仓库中的示例数据复现 X-Learner 人群分析。

```bash
causalguard audit web/example.csv --unit user_id --treatment treatment \
  --outcome retained --baseline prior_active --strata tier --learner x --seed 42 \
  --segment-features prior_active tier --output audit.json
```

每行对应一个独立随机化单元，分组用 0 表示对照、1 表示实验。效应统一按实验组减对照组计算。退款率、延迟等越低越好的指标加上 `--direction down`。跨端复现时要保持行序、字段、分流计划、查看节点、模型和种子一致。

网页、离线页和 Node 回放会逐项检查基线、分层和勾选的实验前特征。分类变量按各类别占比比较。当标准化均差绝对值达到 0.1，或组内无变化而组间均值不同时，需先核查分组和数据完整性。Python 对声明的全部协变量执行检查，跨端对照时请保持特征清单一致。若分组比例正常但 VIP 占比分别为 20% 和 80%，即使各层效果都是正向，也会提示核查。

## 文件导航

| 目录或文件 | 中文说明 |
|---|---|
| [causalguard/analysis.py](causalguard/analysis.py) · [cli.py](causalguard/cli.py) | Python 分析入口和命令行参数 |
| [stats.py](causalguard/stats.py) · [inference.py](causalguard/inference.py) · [planning.py](causalguard/planning.py) | 统计估计、分次检验、多指标校正与样本量规划 |
| [segments.py](causalguard/segments.py) · [discovery.js](web/discovery.js) | Python 与网页端的人群发现和独立验证 |
| [report.py](causalguard/report.py) · [decision.js](web/decision.js) | 报告生成与网页决策规则 |
| [web/](web/) | [演示首页](web/index.html)、[CSV 工作台](web/import.html)、[Node.js 回放工具](web/exp-review.cjs) |
| [examples/](examples/) | 实验脚本、[点击率简报](examples/ctr-brief.md)、[留存报告](examples/retention-report.json) |
| [notebooks/](notebooks/) · [sql/](sql/) | 三份可运行的分析笔记及 SQLite 示例 |
| [docs/](docs/) | 方法假设、技术架构与 Cookie Cats 业务复盘 |
| [scripts/](scripts/) | 重新生成首页案例、离线网页和命令行回放工具 |
| [tests/](tests/) · [持续集成配置](.github/workflows/tests.yml) | 统计方法、决策建议、跨端一致性及多版本测试 |
| [pyproject.toml](pyproject.toml) · [LICENSE](LICENSE) | 安装依赖、命令行入口与 Apache 2.0 许可 |

## 开发与验证

安装 Python 包和 Node.js 后，在仓库根目录运行测试。真实数据的完整复验需要按[案例说明](docs/cookie-cats.zh-CN.md)另行准备原始 CSV，仓库只保存汇总结果。

```bash
python -m unittest discover -s tests
node tests/review.cjs
python -m examples.sql_review
```

可选的笔记和浏览器测试会逐份启动独立内核，并在本机浏览器内实际完成 CSV 上传、指标切换、场景对比与报告下载。加上 `--screenshots` 可重新生成中英文页面截图，系统需安装中文字体。

```bash
python -m pip install nbclient nbformat ipykernel playwright==1.62.0
python -m playwright install --only-shell chromium
python tests/run_notebooks.py
python tests/browser_e2e.py
```

本工具适用于独立随机分配的双组实验。分流异常时应先排查日志。区间跨零意味着证据不足，不能据此断言两组等效。人群发现结果适合提出复验假设，上线前还应结合业务门槛和护栏指标判断。
