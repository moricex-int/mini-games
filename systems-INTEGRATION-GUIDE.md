# 六个 H5 小游戏 v3 · 系统层集成指南

共享系统模块：`systems.js`（无依赖，单文件，暴露 `window.MG3Systems`）。
A 螺丝修理铺已按本指南接完当示范（见 `a-luosi-xiuli-pu/index.html` 末尾胶水代码）。
B–F 照着抄，不用重新设计。玩法规则、关卡数据一律不动，只加系统层。

> 约束（用户令）：只改本地 v3 目录，不动 `~/workspace/mini-games/`（v2 线上源），
> 不部署、不发链接。界面一律简体中文，无外部资源、无外部网络调用。

---

## 1. 三步接入（每游戏约 10 行胶水代码）

### 第 1 步：引入模块

游戏页（在 `</body>` 前、主 `<script>` 之后）：

```html
<script src="../systems.js"></script>
```

入口页（根目录）：`<script src="systems.js"></script>`。

### 第 2 步：加 HTML 容器（复制 A 的写法）

放在关卡 HUD 之后：

```html
<div id="mg3Bar" class="mg3-topbar">
  <span class="mg3-pill" id="mg3Coins">🪙 100 <small>金币</small></span>
  <span class="mg3-pill" id="mg3Stamina">⚡ 5/5 <small>已满</small></span>
  <button class="mg3-btn" id="mg3ShopBtn">🛒 商店</button>
  <button class="mg3-btn" id="mg3CheckinBtn">📅 签到</button>
  <button class="mg3-btn" id="mg3RankBtn">🏆 排行</button>
  <button class="mg3-btn" id="mg3ShareBtn">↗ 分享</button>
  <button class="mg3-btn" id="mg3AdBtn">▶ 看广告+50</button>
</div>
```

放在玩法区之后、结算弹窗之前：

```html
<div id="mg3Banner"></div>
<div id="mg3Footer"></div>
```

### 第 3 步：胶水代码（照抄 A，改 4 处）

```html
<script>
(function(){
var SYS=window.MG3Systems;
if(!SYS){console.error('MG3Systems 未加载');return;}
SYS.init({
  gameId:'b',                 // 改 ①：b / c / d / e / f
  gameName:'奶茶店分杯',      // 改 ②：游戏中文名
  theme:{primary:'#f0a13e',accent:'#d97d16',dark:'#4a3220',card:'#fff8ea',cardText:'#333'}, // 改 ③：主题配色（见第 4 节）
  shopItems:[                 // 改 ④：本游戏 3 件物品（见第 5 节）
    {id:'xxx',name:'xxx',desc:'xxx',price:80},
    {id:'yyy',name:'yyy',desc:'yyy',price:150},
    {id:'zzz',name:'zzz',desc:'zzz',price:200}
  ],
  onEquip:applySkin           // 有皮肤/主题类物品才需要，否则可省
});
SYS.ui.bindTopbar('mg3Coins','mg3Stamina');
SYS.ads.renderBanner(document.getElementById('mg3Banner'));
SYS.compliance.renderFooter(document.getElementById('mg3Footer'));
document.getElementById('mg3ShopBtn').addEventListener('click',function(){SYS.ui.showShop();});
document.getElementById('mg3CheckinBtn').addEventListener('click',function(){SYS.ui.showCheckin();});
document.getElementById('mg3RankBtn').addEventListener('click',function(){SYS.ui.showLeaderboard();});
document.getElementById('mg3ShareBtn').addEventListener('click',function(){SYS.share.doShare({title:'奶茶店分杯 · 六个小游戏'});});
document.getElementById('mg3AdBtn').addEventListener('click',function(){SYS.ads.showRewarded();});
/* 体力 + 胜利钩子：见第 6 节，按游戏类型二选一 */
SYS.compliance.showIfNeeded(function(){SYS.checkin.maybeAutoShow();});
window.__mg3={sys:SYS};
})();
</script>
```

---

## 2. 模块 API（`window.MG3Systems`）

| 调用 | 说明 |
|---|---|
| `init({gameId, gameName, theme, shopItems, onEquip, onCoinsChange})` | 初始化；首次调用触发新人赠送 100 金币 + 恢复已装备外观 |
| `coins.get()` / `coins.add(n, reason)` / `coins.spend(n)` | 读 / 加 / 扣金币（扣不够返回 `false`）；`coins.get()` 首次调用即完成赠送初始化 |
| `shop.list()` / `shop.buy(id)` / `shop.equip(id)` / `shop.isOwned(id)` / `shop.isEquipped(id)` | 商店：列表 / 购买（返回 `{ok, msg}`）/ 装备 / 是否拥有 / 是否装备 |
| `stamina.get()` / `stamina.consume()` / `stamina.restore(n)` / `stamina.restoreText()` | 体力：剩余 / 开一关扣 1（不够返回 `false`）/ 恢复 / 倒计时文案 |
| `checkin.status()` / `checkin.claim()` / `checkin.maybeAutoShow()` | 签到：当日状态 / 领取 / 未领时自动弹窗 |
| `best.record({level, score})` / `best.get()` / `best.allGames()` | 最佳成绩：只保留更好成绩（关高者胜，同关分高者胜）/ 本游戏最佳 / 六个游戏一览 |
| `share.doShare({title, text})` | 分享：抖音 `tt.shareAppMessage` → `navigator.share` → 剪贴板复制兜底；成功且当日首次 +10 金币，返回 Promise |
| `ads.renderBanner(el)` / `ads.showRewarded(onReward, opts)` | 横幅槽 / 激励视频（H5 为 5 秒倒计时模拟，看完 +50 金币；`opts={coins:false}` 时不送金币，体力广告专用） |
| `compliance.showIfNeeded(onDone)` / `compliance.renderFooter(el)` | 首次启动四项弹窗 / 页脚健康忠告 + 版号备案占位 |
| `ui.showShop()` / `ui.showCheckin()` / `ui.showLeaderboard()` / `ui.showStaminaModal(onReady)` / `ui.toast(msg)` / `ui.bindTopbar(coinsEl, staminaEl)` | 各弹窗与顶栏绑定（`bindTopbar` 后金币/体力变化自动刷新，倒计时每秒刷新） |
| `constants` | `WIN_COINS 30` / `PERFECT_COINS 20` / `AD_COINS 50` / `SHARE_COINS 10` / `STAMINA_MAX 5` / `STAMINA_REGEN_MS 20 分钟` / `STAMINA_AD_BONUS 2` / `CHECKIN_REWARDS [20,30,50,60,80,100,150]` / `AD_UNITS` / `HEALTH_ADVICE` / `LICENSE_PLACEHOLDER` |
| `keys` | localStorage 键名 helper（见第 3 节） |

数值口径（六个游戏统一，不许各改各的）：
赢关 +30、满星/完美 +20、看激励视频 +50、分享每日首次 +10（每日上限 1 次防刷）、
初始赠送 100 金币、体力上限 5（开一关扣 1，每 20 分钟恢复 1）、签到 7 天循环 20/30/50/60/80/100/150。

---

## 3. localStorage 键表

| 键 | 内容 | 说明 |
|---|---|---|
| `mg3_common_coins` | 数字字符串 | 总金币（六游戏共用）；首次缺失时初始化为 100（新人赠送） |
| `mg3_common_coins_gift` | `'1'` / `''` | 赠送提示是否已弹过（弹一次即清） |
| `mg3_common_stamina` | JSON `{v, ts}` | 体力余量 + 上次结算时间戳；读时按 20 分钟/点自动恢复，上限 5 |
| `mg3_common_checkin` | JSON `{last, streak}` | 签到：上次签到日期 `YYYY-MM-DD` + 连续天数；断签回到第 1 天，7 天一循环 |
| `mg3_common_share_date` | `YYYY-MM-DD` | 当日已领分享奖励的日期（防刷） |
| `mg3_common_compliance_seen` | `'1'` | 合规弹窗已同意过 |
| `mg3_<game>_owned` | JSON 数组，如 `["gold-screw"]` | 本游戏已购物品 id；`<game>` = a/b/c/d/e/f |
| `mg3_<game>_equipped` | 物品 id 字符串 | 本游戏当前装备的物品 id |
| `mg3_<game>_best` | JSON `{level, score, date}` | 本游戏最佳成绩 |

数据只存本机，不上传、不联网。调试时可在控制台 `localStorage.clear()` 后刷新重跑全流程。

---

## 4. 主题配色怎么传

`init` 的 `theme` 覆盖弹窗/按钮主色（顶栏药丸沿用各游戏原 HUD 样式，不强制统一）：

| 字段 | 含义 | A 已用值（木纹棕+橙） |
|---|---|---|
| `primary` | 按钮渐变上色 | `#f0a13e` |
| `accent` | 按钮渐变下色 / 选中描边 | `#d97d16` |
| `dark` | 预留深色 | `#4a3220` |
| `card` | 弹窗底色 | `#fff8ea` |
| `cardText` | 弹窗文字色 | `#333` |

建议各游戏沿用自己 v2 的主色，只传 `primary`/`accent` 两个字段即可，其余用默认。
皮肤/主题类物品：`onEquip(id, item)` 回调里切 `document.body.dataset.skin` / `dataset.theme`，
并在游戏 `<style>` 里写对应的覆盖规则（A 的写法：`body[data-skin="gold"] .screw{...}`，
`body[data-theme="cherry"] #appliance{...}`）。`init` 时会自动把上次装备过的物品重新应用。

---

## 5. 商店物品（每游戏至少 3 件，价格 80–300 金币）

A 已定（示范）：

| id | 名称 | 价格 | 类型 |
|---|---|---|---|
| `gold-screw` | 金螺丝皮肤 | 80 | 皮肤（`body[data-skin="gold"]`，螺丝变金色） |
| `cherry-box` | 樱桃木工具盒 | 150 | 主题（`body[data-theme="cherry"]`，台面+工具盒换红棕） |
| `lucky-wrench` | 幸运扳手 | 200 | 道具（装备后每赢一关多 +10 金币，`window.__mg3WinBonus`） |

给 B–F 的建议（照此思路定，不用报批；道具类一律做成被动加成，别动玩法逻辑）：
B 奶茶店分杯：珍珠杯皮肤 / 樱花店主题 / 金吸管（赢关 +10）；C 挪车大师：鎏金车漆 / 夜色停车场主题 / 幸运车钥匙（赢关 +10）；
D 汤圆合合乐：金汤圆皮肤 / 暖夜灯笼主题 / 福气勺子（赢关 +10，D 按结算分折算：分数 ≥ 当日最佳时才算赢关）；
E 收纳抽屉：胡桃木抽屉主题 / 刺绣收纳垫皮肤 / 幸运挂件（赢关 +10）；F 楼顶跳跳跳：霓虹楼顶主题 / 月夜皮肤 / 幸运运动鞋（赢关 +10）。
价格档：80 / 150 / 200（都在 80–300 区间内）。

---

## 6. 体力与胜利钩子（按游戏类型二选一，A 的写法照抄）

### 关卡制（B、C、E：有 `render()` + `level` + `winOv`，与 A 同构）

```js
var chargedLevel=window.__game.state.level, failedThisAttempt=false;
function unblockPlay(){var b=document.getElementById('mg3StaminaBlock');if(b)b.remove();}
function blockPlay(){
  if(document.getElementById('mg3StaminaBlock'))return;
  var b=document.createElement('div');b.id='mg3StaminaBlock';
  b.style.cssText='position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(0,0,0,.6);border-radius:18px;color:#ffe9c4;text-align:center;padding:16px';
  b.innerHTML='<div style="font-size:17px;font-weight:700;margin-bottom:8px">体力不足</div><div style="font-size:13px;line-height:1.6;margin-bottom:12px">开一关要 1 点体力<br>'+SYS.stamina.restoreText()+'</div>';
  var btn=document.createElement('button');btn.className='mg3-btn';btn.textContent='看广告 +2 体力';
  btn.addEventListener('click',function(){SYS.ads.showRewarded(function(){SYS.stamina.restore(SYS.constants.STAMINA_AD_BONUS);staminaReady();},{coins:false});});
  b.appendChild(btn);document.getElementById('appliance').appendChild(b); // #appliance 换成本游戏棋盘容器的 id（须 position:relative）
}
/* 扣费成功才放行当前关；体力为 0 时先挡住棋盘，看广告恢复后再扣费放行。 */
function staminaReady(){
  if(SYS.stamina.consume()){chargedLevel=window.__game.state.level;unblockPlay();return true;}
  return false;
}
if(!staminaReady()){SYS.ui.showStaminaModal(staminaReady);blockPlay();}
var _render=window.render;
window.render=function(){
  var lvl=window.__game.state.level;
  if(lvl!==chargedLevel){
    if(SYS.stamina.consume()){chargedLevel=lvl;failedThisAttempt=false;}
    else{SYS.ui.showStaminaModal(function(){if(staminaReady())_render();});return;} /* 体力不足：看广告恢复后自动开新关 */
  }
  _render();
};
function onWin(){
  var st=window.__game.state, bonus=window.__mg3WinBonus||0, gain=SYS.constants.WIN_COINS;
  if(!failedThisAttempt)gain+=SYS.constants.PERFECT_COINS;
  gain+=bonus;
  SYS.coins.add(gain,'通关奖励');
  SYS.best.record({level:st.level,score:st.level*100});
  SYS.ui.toast('通关！+'+gain+' 金币'+(!failedThisAttempt?'（含完美 +20）':'')+(bonus?'（幸运扳手 +'+bonus+'）':''));
}
new MutationObserver(function(){
  if(document.getElementById('winOv').classList.contains('show'))onWin();
}).observe(document.getElementById('winOv'),{attributes:true,attributeFilter:['class']});
```

口径：体力按关卡首次开局扣（重玩/重试同一关不重复扣）；“完美”= 本关一次失败都没出过（失败弹窗出现即记 `failedThisAttempt=true`；只有 A、E 有 `failOv` 失败弹窗，B、C 没有失败弹窗、卡住可撤销或重玩，不记失败，默认完美；F 的失败弹窗是 `overOv`）。

### F 楼顶跳跳跳（有关卡但无 `render()`，用 `loadLevel` + `winOv`/`overOv`）

体力钩子改成包 `loadLevel`：

```js
var _loadLevel=window.loadLevel, chargedLevel=window.__game.state.level;
if(!SYS.stamina.consume()){SYS.ui.showStaminaModal(function(){if(SYS.stamina.consume()){chargedLevel=window.__game.state.level;}});}
window.loadLevel=function(lvl){
  if(lvl!==chargedLevel){
    if(SYS.stamina.consume()){chargedLevel=lvl;}
    else{SYS.ui.showStaminaModal(function(){if(SYS.stamina.consume()){chargedLevel=lvl;_loadLevel(lvl);}});return;}
  }
  _loadLevel(lvl);
};
```

胜利钩子同上（`winOv` 监听）；失败记在 `overOv` 监听里（`failedThisAttempt=true`）。
F 也要照抄上面的 `blockPlay`（盖在 canvas 容器上，容器须 `position:relative`），否则体力为 0 时首次进页面会白嫖一局；D 同理，盖在汤圆容器上。

### D 汤圆合合乐（分数制，无关卡：`restart()` 开局 + `overOv` 结算）

```js
var _restart=window.restart;
if(!SYS.stamina.consume()){SYS.ui.showStaminaModal();}
window.restart=function(){
  if(!SYS.stamina.consume()){SYS.ui.showStaminaModal();return;}
  _restart();
};
new MutationObserver(function(){
  if(!document.getElementById('overOv').classList.contains('show'))return;
  var st=window.__game.state, r=SYS.best.record({level:1,score:st.score});
  var gain=SYS.constants.WIN_COINS+(r.isNew?SYS.constants.PERFECT_COINS:0)+(window.__mg3WinBonus||0);
  SYS.coins.add(gain,'结算奖励');
  SYS.ui.toast('结算！+'+gain+' 金币'+(r.isNew?'（新纪录 +20）':''));
}).observe(document.getElementById('overOv'),{attributes:true,attributeFilter:['class']});
```

口径：D 每开一局扣 1 体力；结算都给 +30，破当日最佳（新纪录）再 +20（相当于 D 的“完美”）。

---

## 7. 抖音钩子常量在哪填

`systems.js` 文件顶部 `AD_UNITS`：

```js
var AD_UNITS = {
  banner: '',    // 横幅广告位 ID（待填写真实广告位 ID）
  rewarded: ''   // 激励视频广告位 ID（待填写真实广告位 ID）
};
```

拿到抖音开放平台的真实 `adUnitId` 后，把空字符串换成真实值即可，其余代码不用改。
**绝不编造看起来像真的 ID**；ID 为空时 H5 走占位模拟、抖音环境也不调用（`tt.createBannerAd / tt.createRewardedVideoAd` 只在 ID 非空且 `tt` 存在时才调）。
分享同理：抖音环境调 `tt.shareAppMessage`（`typeof tt !== 'undefined'` 时才调），H5 走 `navigator.share` → 剪贴板复制兜底。
版号与备案信息在 `systems.js` 顶部 `LICENSE_PLACEHOLDER`：`版号：待填写（申请中）｜备案号：待填写（申请中）`，拿到真实号之后再换，同样绝不编造。

---

## 8. 验货清单（每游戏接入后照此跑一遍，参考 A 的验货脚本 `/tmp/verify_v3_a.py`）

1. 新开浏览器（清空 localStorage）进游戏：合规弹窗四项齐全 → 同意 → 签到弹窗 → 领取 +20。
2. 顶栏金币 120、体力 4/5 + 倒计时；底部横幅“广告位 · 预览占位”；页脚健康忠告 + 版号备案占位。
3. 真实玩通第 1 关：胜利弹窗 + 金币 +30（完美再 +20），最佳成绩已记。
4. 商店买一件 80 的物品并装备：金币扣对数、外观生效、刷新页面后装备仍在。
5. 分享按钮：剪贴板兜底成功，+10（当日第二次分享不再加）。
6. 看广告按钮：5 秒倒计时 → +50。
7. 体力：进下一关再扣 1；重玩同一关不重复扣；体力为 0 时点下一关弹体力不足（可看广告 +2）。
8. 全程零页面报错（`pageerror` / `console.error`）。
9. 每系统截一张图自己看画面，截图存 `~/workspace/mini-games-shots-v3/<游戏目录>/`。
10. 写合规清单（`合规清单.md`，6 项 P0 各写 done/not-done + 证据），全绿才算完。

---

## 附：A 接入改动点（示范对照）

`a-luosi-xiuli-pu/index.html`：`<style>` 末尾加皮肤/主题覆盖规则 3 条；
HUD 后加 `#mg3Bar` 顶栏（金币/体力/5 个按钮）；`#tip` 后加 `#mg3Banner` + `#mg3Footer`；
文末加 `<script src="../systems.js">` + 一段胶水脚本（init + 按钮接线 + 体力包 `render` + 胜利 `MutationObserver` + 合规→签到链）。
玩法逻辑、关卡数据（`LEVELS`、`DEV_SVG`、`onScrew`、`render` 本体）逐字未动。
入口 `index.html`：header 加金币 pill + 签到/排行按钮，页脚加 `#mg3Footer`，文末接 `systems.js`（`gameId:'hub'`，无商店）。
