/* ============================================================
 * 六个 H5 小游戏 v3 · 共享系统层 systems.js
 * 无依赖，<script src="../systems.js"></script> 引入即用，
 * 暴露 window.MG3Systems。游戏只需约 10 行胶水代码接入。
 *
 * 覆盖 6 项 P0：金币货币 / 商店 / 体力 / 签到 /
 *           排行榜+分享 / 广告位 / 合规（实名·防沉迷·隐私·未成年保护）
 * 数据只存本机 localStorage，不上传、不联网、无外部资源。
 * 抖音环境（typeof tt !== 'undefined'）走 tt 原生接口，
 * H5 预览环境走占位模拟 + navigator.share / 剪贴板兜底。
 * ============================================================ */
(function () {
'use strict';

/* ---------- 抖音广告位 ID 常量区（待填写真实广告位 ID） ----------
 * 注意：这里绝不编造看起来像真的 ID。拿到抖音开放平台的
 * 真实 adUnitId 后，把下面的空字符串换成真实值即可，
 * 其余代码不用改。H5 预览时 ID 为空，走占位模拟。 */
var AD_UNITS = {
  banner: '',    // 横幅广告位 ID（待填写真实广告位 ID）
  rewarded: ''   // 激励视频广告位 ID（待填写真实广告位 ID）
};

/* ---------- 常量 ---------- */
var COINS_KEY = 'mg3_common_coins';
var COINS_GIFT_FLAG = 'mg3_common_coins_gift';
var STAMINA_KEY = 'mg3_common_stamina';
var CHECKIN_KEY = 'mg3_common_checkin';
var CHECKIN_SHOWN_KEY = 'mg3_common_checkin_shown'; // 当日签到弹窗已自动展示过（未领也不重复弹）
var SHARE_DATE_KEY = 'mg3_common_share_date';
var COMPLIANCE_KEY = 'mg3_common_compliance_seen';

var GIFT_COINS = 100;          // 初始赠送金币（新人赠送，界面明示）
var WIN_COINS = 30;            // 赢一关 +30
var PERFECT_COINS = 20;        // 满星 / 完美通关 +20
var AD_COINS = 50;             // 看激励视频（占位模拟）+50
var SHARE_COINS = 10;          // 分享每日首次 +10（每日上限 1 次）
var STAMINA_MAX = 10;          // 体力上限 10（自娱自乐版放宽：5→10）
var STAMINA_REGEN_MS = 20 * 60 * 1000; // 每 20 分钟恢复 1 点
var STAMINA_AD_BONUS = 2;      // 体力不足时看广告 +2
var CHECKIN_REWARDS = [20, 30, 50, 60, 80, 100, 150]; // 7 天循环签到奖励
var GAME_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];
var GAME_NAMES = { a: '螺丝修理铺', b: '奶茶店分杯', c: '挪车大师', d: '汤圆合合乐', e: '收纳抽屉', f: '楼顶跳跳跳' };

var HEALTH_ADVICE = '健康游戏忠告：抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。';
var LICENSE_PLACEHOLDER = '版号：待填写（申请中）｜备案号：待填写（申请中）';

/* ---------- 小工具 ---------- */
function todayStr(d) {
  d = d || new Date();
  var m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}
function yesterdayStr() {
  return todayStr(new Date(Date.now() - 24 * 60 * 60 * 1000));
}
function lsGet(k, def) {
  try { var v = localStorage.getItem(k); return v === null ? def : v; } catch (e) { return def; }
}
function lsSet(k, v) {
  try { localStorage.setItem(k, v); } catch (e) {}
}
function lsGetJSON(k, def) {
  try { var v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (e) { return def; }
}
function lsSetJSON(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
}
function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtCountdown(ms) {
  if (ms <= 0) return '00:00';
  var s = Math.ceil(ms / 1000), m = Math.floor(s / 60);
  s = s % 60;
  return (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s);
}

/* ---------- 配置与状态 ---------- */
var cfg = {
  gameId: 'hub', gameName: '小游戏',
  theme: { primary: '#C97B3D', accent: '#A8662E', dark: '#16233A', card: '#16233A', cardText: '#DCE6F2' },
  shopItems: [], onEquip: null, onCoinsChange: null
};
var bound = { coinsEl: null, staminaEl: null };
var countdownTimer = null;

/* ============================================================
 * 1. 金币货币
 * ============================================================ */
var coins = {
  get: function () {
    var v = lsGet(COINS_KEY, null);
    if (v === null) {
      // 首次初始化：新人赠送 100 金币（界面明示是赠送）
      lsSet(COINS_KEY, String(GIFT_COINS));
      lsSet(COINS_GIFT_FLAG, '1');
      return GIFT_COINS;
    }
    var n = parseInt(v, 10);
    return isNaN(n) ? GIFT_COINS : n;
  },
  isGifted: function () { return lsGet(COINS_GIFT_FLAG, '') === '1'; },
  clearGiftFlag: function () { lsSet(COINS_GIFT_FLAG, ''); },
  add: function (n, reason) {
    var v = coins.get() + n;
    lsSet(COINS_KEY, String(v));
    refreshTopbar();
    if (cfg.onCoinsChange) cfg.onCoinsChange(v);
    return v;
  },
  spend: function (n) {
    if (coins.get() < n) return false;
    lsSet(COINS_KEY, String(coins.get() - n));
    refreshTopbar();
    if (cfg.onCoinsChange) cfg.onCoinsChange(coins.get());
    return true;
  }
};

/* ============================================================
 * 2. 商店
 * ============================================================ */
var shop = {
  ownedKey: function () { return 'mg3_' + cfg.gameId + '_owned'; },
  equippedKey: function () { return 'mg3_' + cfg.gameId + '_equipped'; },
  list: function () { return cfg.shopItems.slice(); },
  getOwned: function () { return lsGetJSON(shop.ownedKey(), []); },
  getEquipped: function () { return lsGet(shop.equippedKey(), ''); },
  isOwned: function (id) { return shop.getOwned().indexOf(id) !== -1; },
  isEquipped: function (id) { return shop.getEquipped() === id; },
  find: function (id) {
    for (var i = 0; i < cfg.shopItems.length; i++) if (cfg.shopItems[i].id === id) return cfg.shopItems[i];
    return null;
  },
  buy: function (id) {
    var item = shop.find(id);
    if (!item) return { ok: false, msg: '没有这件物品' };
    if (shop.isOwned(id)) return { ok: false, msg: '已经拥有这件物品' };
    if (!coins.spend(item.price)) return { ok: false, msg: '金币不足，还差 ' + (item.price - coins.get()) + ' 金币' };
    var owned = shop.getOwned(); owned.push(id); lsSetJSON(shop.ownedKey(), owned);
    return { ok: true, msg: '购买成功：' + item.name };
  },
  equip: function (id) {
    if (!shop.isOwned(id)) return { ok: false, msg: '还没拥有这件物品，先购买' };
    lsSet(shop.equippedKey(), id);
    if (cfg.onEquip) cfg.onEquip(id, shop.find(id));
    return { ok: true, msg: '已装备：' + (shop.find(id) || {}).name };
  }
};

/* ============================================================
 * 3. 体力
 * ============================================================ */
var stamina = {
  // 存 mg3_common_stamina 一条 JSON：{v: 剩余体力, ts: 上次结算时间戳}
  read: function () {
    var s = lsGetJSON(STAMINA_KEY, null);
    if (!s || typeof s.v !== 'number' || typeof s.ts !== 'number') {
      s = { v: STAMINA_MAX, ts: Date.now() };
      lsSetJSON(STAMINA_KEY, s);
      return s;
    }
    if (s.v < STAMINA_MAX) {
      var add = Math.floor((Date.now() - s.ts) / STAMINA_REGEN_MS);
      if (add > 0) {
        s.v = Math.min(STAMINA_MAX, s.v + add);
        s.ts = s.ts + add * STAMINA_REGEN_MS;
        lsSetJSON(STAMINA_KEY, s);
      }
    } else {
      s.ts = Date.now();
      lsSetJSON(STAMINA_KEY, s);
    }
    return s;
  },
  get: function () { return stamina.read().v; },
  // 下一点体力还要多久（毫秒）；满体力返回 0
  nextInMs: function () {
    var s = stamina.read();
    if (s.v >= STAMINA_MAX) return 0;
    return Math.max(0, s.ts + STAMINA_REGEN_MS - Date.now());
  },
  // 开一关扣 1（开局扣，不是胜利扣）。不够返回 false。
  consume: function () {
    var s = stamina.read();
    if (s.v < 1) return false;
    s.v -= 1;
    if (s.v === STAMINA_MAX - 1) s.ts = Date.now(); // 从满格开始扣，重新计时
    lsSetJSON(STAMINA_KEY, s);
    refreshTopbar();
    return true;
  },
  restore: function (n) {
    var s = stamina.read();
    s.v = Math.min(STAMINA_MAX, s.v + n);
    if (s.v >= STAMINA_MAX) s.ts = Date.now();
    lsSetJSON(STAMINA_KEY, s);
    refreshTopbar();
    return s.v;
  },
  // 恢复倒计时文案，如 “12:34 后恢复 1 点” / “体力已满”
  restoreText: function () {
    var s = stamina.read();
    if (s.v >= STAMINA_MAX) return '体力已满';
    return fmtCountdown(stamina.nextInMs()) + ' 后恢复 1 点';
  }
};

/* ============================================================
 * 4. 签到（7 天循环，断签回第 1 天）
 * ============================================================ */
var checkin = {
  read: function () { return lsGetJSON(CHECKIN_KEY, { last: '', streak: 0 }); },
  status: function () {
    var c = checkin.read(), today = todayStr();
    if (c.last === today) return { claimed: true, day: ((c.streak - 1) % 7) + 1, streak: c.streak, reward: CHECKIN_REWARDS[(c.streak - 1) % 7] };
    var nextStreak = (c.last === yesterdayStr()) ? c.streak + 1 : 1; // 断签回到第 1 天
    if (nextStreak > 7) nextStreak = 1; // 7 天一循环
    return { claimed: false, day: nextStreak, streak: nextStreak, reward: CHECKIN_REWARDS[nextStreak - 1] };
  },
  claim: function () {
    var st = checkin.status();
    if (st.claimed) return { ok: false, msg: '今天已经签到领过了，明天再来' };
    lsSetJSON(CHECKIN_KEY, { last: todayStr(), streak: st.streak });
    coins.add(st.reward, '签到奖励');
    return { ok: true, msg: '签到成功，第 ' + st.day + ' 天奖励 +' + st.reward + ' 金币', reward: st.reward, day: st.day };
  },
  maybeAutoShow: function () {
    // 每天最多自动弹一次：领过/点过“稍后再说”都不再弹
    if (lsGet(CHECKIN_SHOWN_KEY, '') === todayStr()) return;
    lsSet(CHECKIN_SHOWN_KEY, todayStr());
    if (!checkin.status().claimed) ui.showCheckin();
  }
};

/* ============================================================
 * 5. 排行榜 + 分享
 * ============================================================ */
var best = {
  key: function (gameId) { return 'mg3_' + (gameId || cfg.gameId) + '_best'; },
  get: function (gameId) { return lsGetJSON(best.key(gameId), null); },
  // record({level, score})：只保留更好成绩。level 越高越好，同关 score 越高越好。
  record: function (r) {
    var old = best.get();
    var isNew = !old || r.level > old.level || (r.level === old.level && (r.score || 0) > (old.score || 0));
    if (isNew) lsSetJSON(best.key(), { level: r.level, score: r.score || 0, date: todayStr() });
    return { isNew: isNew, best: best.get() };
  },
  allGames: function () {
    return GAME_IDS.map(function (id) {
      return { id: id, name: GAME_NAMES[id], best: best.get(id) };
    });
  }
};

var share = {
  // 分享：抖音调 tt.shareAppMessage；H5 调 navigator.share；再兜底剪贴板复制链接。
  // 分享成功（或复制成功）给金币：每日首次 +10，每日上限 1 次防刷。
  doShare: function (opts) {
    opts = opts || {};
    var title = opts.title || (cfg.gameName + ' · 六个小游戏');
    var text = opts.text || ('我在玩' + cfg.gameName + '，来一起玩！');
    var url = location.href;
    function reward() {
      if (lsGet(SHARE_DATE_KEY, '') === todayStr()) return { ok: true, rewarded: false, msg: '分享成功！今天的分享奖励已经领过了，明天再来' };
      lsSet(SHARE_DATE_KEY, todayStr());
      coins.add(SHARE_COINS, '分享奖励');
      return { ok: true, rewarded: true, msg: '分享成功！+' + SHARE_COINS + ' 金币（每日首次分享奖励）' };
    }
    // 抖音环境
    try {
      if (typeof tt !== 'undefined' && tt && tt.shareAppMessage) {
        tt.shareAppMessage({ title: title, desc: text, path: location.pathname });
        var r = reward();
        ui.toast(r.msg);
        return Promise.resolve(r);
      }
    } catch (e) {}
    // H5：系统分享面板
    if (navigator.share) {
      return navigator.share({ title: title, text: text, url: url }).then(function () {
        var r2 = reward(); ui.toast(r2.msg); return r2;
      }).catch(function () {
        return { ok: false, msg: '已取消分享' };
      });
    }
    // 兜底：复制链接到剪贴板，算一次分享
    return share.copyLink(url).then(function (copied) {
      if (!copied) { ui.toast('复制失败，请手动复制地址栏链接分享'); return { ok: false, msg: '复制失败' }; }
      var r3 = reward(); ui.toast(r3.msg); return r3;
    });
  },
  copyLink: function (text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return share.copyLinkFallback(text); });
    }
    return Promise.resolve(share.copyLinkFallback(text));
  },
  copyLinkFallback: function (text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
};

/* ============================================================
 * 6. 广告位
 * ============================================================ */
var ads = {
  units: AD_UNITS,
  hasRealIds: function () { return !!(AD_UNITS.banner && AD_UNITS.rewarded); },
  // 底部横幅广告槽：抖音调 tt.createBannerAd；H5 显示明确标注的预览占位卡片。
  renderBanner: function (el) {
    if (!el) return;
    // 自娱自乐版：没接真实广告位之前不在玩法区放占位卡；真实广告位接通后横幅只放结算页
    if (!ads.hasRealIds()) { el.style.display = 'none'; return; }
    try {
      if (typeof tt !== 'undefined' && tt && tt.createBannerAd && AD_UNITS.banner) {
        var banner = tt.createBannerAd({ adUnitId: AD_UNITS.banner });
        if (banner && banner.show) banner.show();
        el.innerHTML = '<div class="mg3-banner-real">横幅广告（抖音广告位已接入）</div>';
        return;
      }
    } catch (e) {}
    // 无真实广告位时上面已提前返回，这里不再放任何占位卡
  },
  // 激励视频：抖音调 tt.createRewardedVideoAd；H5 用 5 秒倒计时卡模拟。
  // 默认看完 +50 金币；opts.coins===false 时不送金币（用于体力广告：奖励是体力，不再送金币）。
  showRewarded: function (onReward, opts) {
    var giveCoins = !opts || opts.coins !== false;
    try {
      if (typeof tt !== 'undefined' && tt && tt.createRewardedVideoAd && AD_UNITS.rewarded) {
        var v = tt.createRewardedVideoAd({ adUnitId: AD_UNITS.rewarded });
        v.onClose(function (res) {
          if (res && res.isEnded) { if (giveCoins) { coins.add(AD_COINS, '激励视频奖励'); ui.toast('奖励到账：+' + AD_COINS + ' 金币'); } if (onReward) onReward(AD_COINS); }
          else ui.toast('看完视频才能领奖励');
        });
        if (v.show) v.show();
        return;
      }
    } catch (e) {}
    // H5 预览：5 秒倒计时模拟
    var remain = 5;
    var body = '<div class="mg3-advideo">'
      + '<div class="mg3-advideo-tag">激励视频 · 预览模拟（H5 环境无真实广告）</div>'
      + '<div class="mg3-advideo-count" id="mg3AdCount">' + remain + '</div>'
      + '<div class="mg3-advideo-tip">看完 5 秒可领 +50 金币</div></div>';
    var close = ui.showModal({
      title: '看视频领金币',
      bodyHTML: body,
      buttons: [{ text: '关闭', onClick: function () { clearInterval(timer); close(); } }]
    });
    var timer = setInterval(function () {
      remain -= 1;
      var n = $('mg3AdCount');
      if (n) n.textContent = remain > 0 ? remain : '✓';
      if (remain <= 0) {
        clearInterval(timer);
        close();
        if (giveCoins) { coins.add(AD_COINS, '激励视频奖励'); ui.toast('奖励到账：+' + AD_COINS + ' 金币'); }
        if (onReward) onReward(AD_COINS);
      }
    }, 1000);
  }
};

/* ============================================================
 * 7. 合规
 * ============================================================ */
var compliance = {
  seen: function () { return lsGet(COMPLIANCE_KEY, '') === '1'; },
  // 首屏合规横条（自娱自乐版：不再弹整页弹窗，只留一句话横条，可点 × 关闭）
  showIfNeeded: function (onDone) {
    if (!compliance.seen()) {
      lsSet(COMPLIANCE_KEY, '1');
      var bar = document.createElement('div');
      bar.className = 'mg3-compbar';
      bar.innerHTML = '<span>健康游戏：适度益脑，沉迷伤身 · 防沉迷 · 隐私只存本机</span><button type="button" aria-label="关闭">×</button>';
      bar.querySelector('button').addEventListener('click', function () { if (bar.parentNode) bar.parentNode.removeChild(bar); });
      if (document.body.firstChild) document.body.insertBefore(bar, document.body.firstChild);
      else document.body.appendChild(bar);
    }
    if (onDone) onDone();
  },
  // 每游戏页脚：健康游戏忠告 + 版号/备案占位
  renderFooter: function (el) {
    if (!el) return;
    // 自娱自乐版：只留健康游戏忠告；版号/备案号未拿到之前不展示
    el.innerHTML = '<div class="mg3-footer">' + HEALTH_ADVICE + '</div>';
  },
  healthAdvice: HEALTH_ADVICE,
  licensePlaceholder: LICENSE_PLACEHOLDER
};

/* ============================================================
 * UI：弹窗 / 顶栏 / 商店 / 签到 / 排行 / 体力
 * ============================================================ */
var ui = {};

function ensureStyle() {
  if ($('mg3Style')) return;
  var st = document.createElement('style');
  st.id = 'mg3Style';
  st.textContent = [
    ':root{--mg3-primary:' + cfg.theme.primary + ';--mg3-accent:' + cfg.theme.accent + ';--mg3-dark:' + cfg.theme.dark + ';--mg3-card:' + cfg.theme.card + ';--mg3-cardtext:' + cfg.theme.cardText + '}',
    '.mg3-topbar{display:flex;gap:6px;align-items:center;justify-content:center;flex-wrap:nowrap;width:100%;max-width:420px;margin:0 auto 10px}',
    '.mg3-topbar .mg3-pill{padding:5px 9px;font-size:13px}',
    '.mg3-topbar .mg3-btn{padding:6px 8px;font-size:12px;white-space:nowrap}',
    '.mg3-compbar{display:flex;gap:8px;align-items:flex-start;justify-content:space-between;width:100%;max-width:420px;margin:0 auto 8px;background:#16233A;border:1px solid #2A3A55;border-radius:10px;padding:7px 10px;font-size:12px;line-height:1.5;color:#DCE6F2;white-space:nowrap;overflow:hidden}',
    '.mg3-compbar span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.mg3-pill{background:linear-gradient(180deg,#2A3A55,#16233A);border:1px solid #3A4A63;border-radius:999px;padding:6px 12px;color:#DCE6F2;font-weight:700;font-size:14px;white-space:nowrap}',
    '.mg3-pill small{font-weight:400;opacity:.8;font-size:11px}',
    '.mg3-btn{background:linear-gradient(180deg,var(--mg3-primary),var(--mg3-accent));color:#fff;border:1px solid rgba(0,0,0,.25);border-radius:999px;padding:7px 13px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.35)}',
    '.mg3-btn:active{transform:scale(.94)}',
    '.mg3-btn.ghost{background:#1B2A44;color:#DCE6F2;border:1px solid #2A3A55}',
    '.mg3-banner-real{width:100%;max-width:420px;margin:10px auto 0;background:#eee;text-align:center;font-size:12px;color:#888;padding:8px;border-radius:8px}',
    '.mg3-footer{width:100%;max-width:420px;margin:16px auto 4px;text-align:center;font-size:11px;line-height:1.7;color:#7E93B0}',
    '.mg3-overlay{position:fixed;inset:0;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}',
    '.mg3-card{background:var(--mg3-card);color:var(--mg3-cardtext);border-radius:18px;padding:22px 20px;width:100%;max-width:330px;box-shadow:0 12px 32px rgba(0,0,0,.6);border:2px solid #C97B3D;max-height:82vh;overflow-y:auto}',
    '.mg3-card h2{font-size:19px;margin-bottom:10px;color:#C97B3D;text-align:center}',
    '.mg3-card p{font-size:14px;line-height:1.7;margin-bottom:8px}',
    '.mg3-card .mg3-btns{display:flex;gap:8px;justify-content:center;margin-top:14px;flex-wrap:wrap}',
    '.mg3-card .mg3-btn{padding:9px 16px;font-size:15px}',
    '.mg3-shop-item{display:flex;align-items:center;gap:10px;border:1px solid #2A3A55;border-radius:12px;padding:10px;margin-bottom:8px;background:#1B2A44}',
    '.mg3-shop-item .info{flex:1}.mg3-shop-item .nm{font-weight:700;font-size:15px}.mg3-shop-item .ds{font-size:12px;color:#888;line-height:1.5;margin-top:2px}',
    '.mg3-shop-item .pr{font-weight:700;color:#C97B3D;white-space:nowrap}',
    '.mg3-checkin-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin:10px 0}',
    '.mg3-checkin-day{background:#1B2A44;border-radius:10px;padding:8px 2px;text-align:center;font-size:12px;line-height:1.5}',
    '.mg3-checkin-day.today{outline:3px solid var(--mg3-accent);background:#2A3A55;font-weight:700}',
    '.mg3-checkin-day.done{background:#1F3A2E;color:#6FCF97}',
    '.mg3-comp p{margin-bottom:10px}.mg3-comp-health{color:#DCE6F2;background:#1B2A44;border-radius:8px;padding:8px}.mg3-comp-license{font-size:12px;color:#888;text-align:center}',
    '.mg3-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:rgba(0,0,0,.85);color:#fff;padding:10px 18px;border-radius:999px;font-size:14px;z-index:10000;white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis}',
    '.mg3-advideo{text-align:center;padding:10px 0}',
    '.mg3-advideo-tag{font-size:12px;color:#888;margin-bottom:14px}',
    '.mg3-advideo-count{font-size:56px;font-weight:900;color:#C97B3D}',
    '.mg3-advideo-tip{font-size:13px;color:#666;margin-top:10px}',
    '.mg3-best-row{display:flex;justify-content:space-between;font-size:14px;padding:8px 4px;border-bottom:1px solid #eee}',
    '.mg3-note{font-size:12px;color:#888;text-align:center;margin-top:10px;line-height:1.6}'
  ].join('\n');
  document.head.appendChild(st);
}

ui.showModal = function (opts) {
  ensureStyle();
  var old = $('mg3Overlay');
  if (old) old.remove();
  var ov = document.createElement('div');
  ov.className = 'mg3-overlay'; ov.id = 'mg3Overlay';
  var card = document.createElement('div');
  card.className = 'mg3-card';
  var h = document.createElement('h2'); h.textContent = opts.title || '';
  card.appendChild(h);
  var body = document.createElement('div');
  body.innerHTML = opts.bodyHTML || '';
  card.appendChild(body);
  var btns = document.createElement('div');
  btns.className = 'mg3-btns';
  var closed = false;
  function close() {
    if (closed) return; closed = true;
    if (ov.parentNode) ov.parentNode.removeChild(ov);
  }
  (opts.buttons || [{ text: '关闭' }]).forEach(function (b) {
    var btn = document.createElement('button');
    btn.className = 'mg3-btn' + (b.primary ? '' : ' ghost');
    btn.textContent = b.text;
    btn.addEventListener('click', function () {
      if (b.onClick) b.onClick(close);
      else close();
    });
    btns.appendChild(btn);
  });
  card.appendChild(btns);
  ov.appendChild(card);
  document.body.appendChild(ov);
  return close;
};

ui.toast = function (msg) {
  ensureStyle();
  var old = document.querySelector('.mg3-toast');
  if (old) old.remove();
  var t = document.createElement('div');
  t.className = 'mg3-toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2600);
};

// 顶栏绑定：传入显示金币/体力的元素（或 id），之后金币/体力变化自动刷新
ui.bindTopbar = function (coinsEl, staminaEl) {
  bound.coinsEl = typeof coinsEl === 'string' ? $(coinsEl) : coinsEl;
  bound.staminaEl = typeof staminaEl === 'string' ? $(staminaEl) : staminaEl;
  refreshTopbar();
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(refreshTopbar, 1000); // 体力倒计时每秒刷新
  return refreshTopbar;
};

function refreshTopbar() {
  if (bound.coinsEl) bound.coinsEl.innerHTML = '🪙 ' + coins.get();
  if (bound.staminaEl) {
    var s = stamina.get();
    bound.staminaEl.innerHTML = '⚡ ' + s + '/' + STAMINA_MAX;
    bound.staminaEl.title = s >= STAMINA_MAX ? '体力已满' : stamina.restoreText();
  }
}

ui.showShop = function () {
  var items = shop.list();
  if (!items.length) { ui.toast('本游戏暂无商店物品'); return; }
  var html = '<p style="text-align:center">我的金币：<b>🪙 ' + coins.get() + '</b>（新人赠送 100 金币）</p>';
  items.forEach(function (it) {
    var owned = shop.isOwned(it.id), equipped = shop.isEquipped(it.id);
    html += '<div class="mg3-shop-item"><div class="info"><div class="nm">' + esc(it.name) + (equipped ? ' ✅已装备' : '') + '</div>'
      + '<div class="ds">' + esc(it.desc || '') + '</div></div>'
      + '<div class="pr">' + (owned ? '已拥有' : '🪙 ' + it.price) + '</div>'
      + '<button class="mg3-btn" data-mg3-shop="' + esc(it.id) + '">' + (equipped ? '装备中' : owned ? '装备' : '购买') + '</button></div>';
  });
  html += '<p class="mg3-note">购买后永久拥有，可随时切换装备；换装不扣金币。</p>';
  ui.showModal({
    title: '商店 · ' + cfg.gameName,
    bodyHTML: html,
    buttons: [{ text: '关闭' }]
  });
  document.querySelectorAll('[data-mg3-shop]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-mg3-shop');
      var item = shop.find(id);
      if (!item) return;
      if (shop.isOwned(id)) {
        var r = shop.equip(id);
        ui.toast(r.msg);
        if (r.ok) ui.showShop(); // 刷新装备状态
      } else {
        var r2 = shop.buy(id);
        ui.toast(r2.msg);
        if (r2.ok) { shop.equip(id); ui.showShop(); }
      }
    });
  });
};

ui.showCheckin = function () {
  var st = checkin.status();
  var html = '<div class="mg3-checkin-grid">';
  for (var d = 1; d <= 7; d++) {
    var cls = 'mg3-checkin-day';
    if (d < st.day && st.claimed) cls += ' done';
    if (d === st.day && !st.claimed) cls += ' today';
    if (d === st.day && st.claimed) cls += ' done';
    if (d < st.day && !st.claimed) cls += ''; // 断签后前面不算已领
    html += '<div class="' + cls + '">第' + d + '天<br>+' + CHECKIN_REWARDS[d - 1] + '</div>';
  }
  html += '</div>';
  html += st.claimed
    ? '<p style="text-align:center">今天已签到，明天再来领第 ' + (((st.day) % 7) + 1) + ' 天奖励</p>'
    : '<p style="text-align:center">今天是第 ' + st.day + ' 天，领取 <b>+' + st.reward + ' 金币</b>；连续签到 7 天循环，断签回到第 1 天。</p>';
  ui.showModal({
    title: '每日签到',
    bodyHTML: html,
    buttons: st.claimed
      ? [{ text: '关闭' }]
      : [{ text: '领取 +' + st.reward + ' 金币', primary: true, onClick: function (close) {
          var r = checkin.claim();
          close();
          ui.toast(r.msg);
        } }, { text: '稍后再说' }]
  });
};

ui.showLeaderboard = function () {
  var rows = best.allGames().map(function (g) {
    var b = g.best;
    return '<div class="mg3-best-row"><span>' + esc(g.name) + '</span><span>'
      + (b ? '最高第 ' + b.level + ' 关 · ' + (b.score || 0) + ' 分 · ' + esc(b.date || '') : '暂无成绩') + '</span></div>';
  }).join('');
  var mine = best.get();
  ui.showModal({
    title: '排行榜 · 本地最佳',
    bodyHTML: '<p style="text-align:center">本游戏最佳：<b>' + (mine ? '第 ' + mine.level + ' 关 · ' + (mine.score || 0) + ' 分' : '暂无成绩，快去通关！') + '</b></p>'
      + rows
      + '<p class="mg3-note">本地排行榜（单机最佳成绩，只存本机）。<br>' + HEALTH_ADVICE + '</p>',
    buttons: [{ text: '关闭' }]
  });
};

ui.showStaminaModal = function (onReady) {
  var s = stamina.get();
  ui.showModal({
    title: '体力不足',
    bodyHTML: '<p style="text-align:center">体力 ' + s + '/' + STAMINA_MAX + '，开一关要 1 点体力。<br>' + stamina.restoreText() + '</p>',
    buttons: [
      { text: '看广告 +2 体力', primary: true, onClick: function (close) {
          close();
          // 体力广告的奖励就是体力，不再另送金币（{coins:false}）
          ads.showRewarded(function () {
            stamina.restore(STAMINA_AD_BONUS);
            if (onReady) onReady();
            ui.toast('体力已恢复，现在 ' + stamina.get() + '/' + STAMINA_MAX);
          }, { coins: false });
        } },
      { text: '等恢复' }
    ]
  });
};

/* ============================================================
 * 对外 API
 * ============================================================ */
function init(userCfg) {
  if (userCfg) {
    if (userCfg.gameId) cfg.gameId = userCfg.gameId;
    if (userCfg.gameName) cfg.gameName = userCfg.gameName;
    if (userCfg.theme) { for (var k in userCfg.theme) cfg.theme[k] = userCfg.theme[k]; }
    if (userCfg.shopItems) cfg.shopItems = userCfg.shopItems;
    if (userCfg.onEquip) cfg.onEquip = userCfg.onEquip;
    if (userCfg.onCoinsChange) cfg.onCoinsChange = userCfg.onCoinsChange;
  }
  ensureStyle();
  coins.get(); // 触发首次赠送初始化
  if (coins.isGifted()) {
    coins.clearGiftFlag();
    setTimeout(function () { ui.toast('新人赠送 100 金币，已放入钱包'); }, 600);
  }
  // 恢复已装备物品的外观
  var eq = shop.getEquipped();
  if (eq && cfg.onEquip) cfg.onEquip(eq, shop.find(eq));
  refreshTopbar();
  return window.MG3Systems;
}

/* ============ MG3 扩展玩法（2026-12-09 美术+玩法重做：连击/星级/每日挑战） ============
   纯新增：不改上面任何常量与逻辑。各游戏结算钩子调用这里的读写函数。
   三个总开关（默认开）：window.MG3_COMBO_ENABLED / MG3_STARS_ENABLED / MG3_DAILY_ENABLED，
   任一设为 false 即关闭对应玩法，关掉后老玩法一字不改。 */
function _lsGet(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
function _lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
var meta = {
  combo: function () { return window.MG3_COMBO_ENABLED !== false; },
  stars: function () { return window.MG3_STARS_ENABLED !== false; },
  daily: function () { return window.MG3_DAILY_ENABLED !== false; },
  /* 星级：mg3_<g>_stars = {"1":3,"2":2}，只保留更高星 */
  getStars: function (g) { try { return JSON.parse(_lsGet('mg3_' + g + '_stars', '{}')) || {}; } catch (e) { return {}; } },
  star: function (g, lvl) { return this.getStars(g)[String(lvl)] || 0; },
  setStars: function (g, lvl, n) {
    if (!this.stars()) return 0;
    var s = this.getStars(g), k = String(lvl), prev = s[k] || 0;
    if (n > prev) { s[k] = n; _lsSet('mg3_' + g + '_stars', JSON.stringify(s)); }
    return prev;
  },
  starsText: function (n) { return '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n)); },
  totalStars: function (g) { var s = this.getStars(g), t = 0; for (var k in s) t += s[k]; return t; },
  /* 段位（D/F）：0 无，1 铜，2 银，3 金，只保留更高 */
  getMedal: function (g) { return +(_lsGet('mg3_' + g + '_medal', '0')) || 0; },
  setMedal: function (g, m) {
    if (!this.stars()) return 0;
    var prev = this.getMedal(g);
    if (m > prev) _lsSet('mg3_' + g + '_medal', String(m));
    return prev;
  },
  medalName: function (m) { return ['', '铜', '银', '金'][m] || ''; },
  medalEmoji: function (m) { return ['', '🥉', '🥈', '🥇'][m] || '—'; },
  /* 持久进度：mg3_<g>_level（0 起），下一关时写 */
  getLevel: function (g) { return +(_lsGet('mg3_' + g + '_level', '0')) || 0; },
  setLevel: function (g, lvl) { _lsSet('mg3_' + g + '_level', String(lvl)); },
  /* 每日挑战：周一 A、周二 B、周三 C、周四 D、周五 E、周六 F、周日任选 */
  DAILY_GAME: ['any', 'a', 'b', 'c', 'd', 'e', 'f'],
  DAILY_TEXT: { a: '任意一关零失败通关', b: '任意一关步数 ≤ 最优解+2', c: '任意一关按 3 星步数通关', d: '单局 ≥1000 分', e: '任意一关不用提示通关', f: '单关内连续完美 ≥3 次' },
  DAILY_NAME: { a: '螺丝修理铺', b: '奶茶店分杯', c: '挪车大师', d: '汤圆合合乐', e: '收纳抽屉', f: '楼顶跳跳跳' },
  todayGame: function () { return this.DAILY_GAME[new Date().getDay()]; },
  dailyKey: function () { var d = new Date(); function p(n) { return (n < 10 ? '0' : '') + n; } return 'mg3_daily_done_' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); },
  dailyDone: function () { return _lsGet(this.dailyKey(), '') === '1'; },
  /* 结算时调：条件达成且今天未领，则标记完成并返回应发的 50 金币（不直接发，由调用方随结算一次发放，避免重复发币）；返回 0 表示没发 */
  dailyClaim: function (g, ok) {
    if (!this.daily() || !ok || this.dailyDone()) return 0;
    var t = this.todayGame();
    if (t !== 'any' && t !== g) return 0;
    _lsSet(this.dailyKey(), '1');
    return 50;
  }
};

window.MG3Systems = {
  version: '3.0.0',
  init: init,
  constants: {
    GIFT_COINS: GIFT_COINS, WIN_COINS: WIN_COINS, PERFECT_COINS: PERFECT_COINS,
    AD_COINS: AD_COINS, SHARE_COINS: SHARE_COINS,
    STAMINA_MAX: STAMINA_MAX, STAMINA_REGEN_MS: STAMINA_REGEN_MS, STAMINA_AD_BONUS: STAMINA_AD_BONUS,
    CHECKIN_REWARDS: CHECKIN_REWARDS.slice(),
    AD_UNITS: AD_UNITS,
    HEALTH_ADVICE: HEALTH_ADVICE, LICENSE_PLACEHOLDER: LICENSE_PLACEHOLDER
  },
  coins: coins,
  shop: shop,
  stamina: stamina,
  checkin: checkin,
  best: best,
  meta: meta,
  share: share,
  ads: ads,
  compliance: compliance,
  ui: ui,
  refreshTopbar: refreshTopbar,
  keys: {
    coins: COINS_KEY, stamina: STAMINA_KEY, checkin: CHECKIN_KEY,
    shareDate: SHARE_DATE_KEY, compliance: COMPLIANCE_KEY,
    owned: function (g) { return 'mg3_' + g + '_owned'; },
    equipped: function (g) { return 'mg3_' + g + '_equipped'; },
    best: function (g) { return 'mg3_' + g + '_best'; }
  }
};
})();
