# 保险每街判断 + 牌局记录 + 后台全过程记录（perf12）

累积于 perf11。部署：停服务端 → 平铺包解压覆盖项目根目录（或累积包内文件覆盖）→ 重启服务端 → 浏览器强制刷新（Ctrl+F5）。面板版本 table-ui v39 / table.css v24。

## 每街判断时序（取消一手只买一次）

全下跑牌中，翻牌后、转牌后每街都重新判断报价，不因已购买跳过：

- 翻牌圈：最大底池领先者报价（保转牌），outs/赔率/保费自动计算。
- 转牌开出后先判断是否被反超：
  - 未被反超（翻牌购买者仍是最大底池领先者）：弹「继续投保（保河牌）」，outs 重新自动计算。outs 未增加时按本街张数赔率计价（同张数同保障同保费）；outs 增加按增加后张数重算保费；outs 减少同样重算。面板显示「上街 X 张outs → 本街 Y 张（outs增加/未增加/减少）· 上街保险已命中/未命中」。
  - 被反超（领先者换人）：向新的领先一方弹「被反超·领先方保险（保河牌）」。原购买者翻牌保险若命中已购 outs，结算照常赔付。
  - 翻牌放弃/超时：转牌照常向当街领先者报价。
- 每街购买只保下一张牌；两街都买、都命中赔两次，保费分别扣。

## 多人 allin

审计结论：perf10/11 已支持，本版确认并在面板标注人数。

- 按投入分层算底池层（退款层不算，并列取主池），最大层内牌力最高者获得购买权；牌力并列领先不报价；短码不在最大层无购买权。
- outs 含所有未弃牌对手的反超牌；未知牌减公共牌与所有未弃牌玩家秀牌（多人未知牌更少）。
- 面板显示「多人全下 N 人」与最大底池金额。

## 牌局记录保险盈亏

- 牌谱详情（牌局记录 → 某手）：结算区下方 note 增加保险盈亏行，例：
  `保险 张三：翻牌圈 5张outs 保障794 保费133 未命中 净-133；转牌圈 8张outs 保障794 保费227 命中赔付794 净+567；保险合计 +434`
- 行动记录中每街一条「保险 净额」move，move 字段扩展：insStreet、outs、outCards、cover、premium、dealtCard、hit、payout、net。
- 快照/牌谱结构化字段 `insuranceSummary`：按玩家汇总 bets[]（街、outs牌面、保障、保费、命中牌、赔付、净额、作废标记）与 premium/payout/net 合计。bundle 牌谱 UI 无干净扩展点，故用 note 文本呈现 + 结构化字段供后续 UI 使用。

## 后台记录全过程

每手 `h.insuranceLog` 事件数组，随手牌 archive 落盘到服务端 SQLite `hands` 表（id/room/at/value，value 为整手 JSON，含 insuranceLog、insuranceBets、insuranceSummary、moves）。后台查某手：按 hands.id 取 value JSON 看 insuranceLog。事件类型：

- `offer`：街、对象 id/名字、outs 牌面与张数、未知牌、最大底池、赔率、满池保费、参与/eligible 人数、上街 outs、continuation/overtaken。
- `buy`：组明细（outs 牌面、保障、赔率、保费）、总保费、总保障。
- `decline`：放弃原因 reason = manual / timeout / leave，及当时 outs/最大底池/满池保费。
- `cancel`：对手离桌取消报价（reason=opponent-leave，by=离桌者）。
- `settle`：每组命中判定（发出的牌、命中与否、赔付、保费、净额、作废）。
- `summary`：每位购买者保险合计（保费/赔付/净额）。

outs 基于秀牌计算，公开无碍；已弃牌玩家底牌不写入保险记录。手牌结束后的快照/牌谱也下发 insuranceLog 与 insuranceSummary。

## 保持不变

赔率表（>15 张按 1.4 封顶）、保障额自选（上限最大底池）、拆分购买、平局领先不报、bot 领先不报、SNG 禁用、发两次互斥、15 秒超时放弃、离桌立即继续、旧服务端兼容面板。

## 回滚

换回 perf11 对应文件（server.mjs、web/table-ui.js、web/table.css、web/index.html、web/assets/index-6bJcRSRA.js）并重启。无数据格式变化（新增字段旧版忽略）；建议无牌局时部署。

## 实测清单

1. 翻牌买保险（如 5 张 outs 保费 133），转牌未被反超：弹「继续投保」，显示上街→本街 outs 对比，outs 增加时保费重算。
2. 转牌被反超：新领先方弹「被反超·领先方保险」；原购买者命中赔付在结算/牌谱可见。
3. 翻牌放弃，转牌照常报价。
4. 三人 allin 边池：最大底池领先者报价，面板显示多人全下人数；并列领先不弹。
5. 牌局记录打开该手：保险盈亏行与行动记录保险净额正确。
6. 后台 SQLite hands 表查该手 JSON：insuranceLog 含 offer/buy/decline/settle/summary 全过程。
7. 超时/离桌放弃原因在日志中分别为 timeout/leave。
