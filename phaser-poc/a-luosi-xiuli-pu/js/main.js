/**
 * main.js — 螺丝修理铺 第 1 关（Phaser 3 抖音小游戏概念验证）
 *
 * 玩法（与 v2 ~/workspace/mini-games-v3/a-luosi-xiuli-pu/index.html 第一关一致）：
 *   旧收音机，6 颗螺丝（红 3 蓝 3）。点螺丝 → 飞入 7 格工具盒；
 *   盒里凑够三颗同色就消除；拆光 6 颗赢关；盒满 7 颗没凑够三同色则卡住。
 *
 * 表现层：全部用 Phaser Graphics 画（木纹工作台、手绘收音机、金属螺丝高光十字槽），
 * 不加载任何外部图片/音频 —— 小游戏里图片加载（blob）与 AudioContext 都是坑，
 * 本验证把它们整个绕开；音效与图片资源是后续接入项，见验证报告。
 *
 * 双环境：浏览器测试壳（<script> 引入）与抖音小游戏（require）共用同一份代码。
 * 启动时只依赖两样东西：全局 Phaser（调用方传入）、全局 tt（适配器提供真 tt 或模拟 tt）
 * 与全局 __ttAdapter（适配器提供主画布与系统信息）。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LuosiGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 设计稿 420×800（与 v2 同尺寸）；真机按 tt.getSystemInfoSync 的屏宽高整体缩放居中。
  var DESIGN_W = 420, DESIGN_H = 800;

  var LEVEL1 = {
    name: '旧收音机',
    screws: [
      ['red', 18, 22], ['red', 50, 16], ['red', 82, 22],
      ['blue', 18, 72], ['blue', 50, 78], ['blue', 82, 72]
    ]
  };
  var COLOR_NAME = { red: '红', blue: '蓝', yellow: '黄', green: '绿', purple: '紫' };
  var COLOR_HEX = { red: 0xe74c3c, blue: 0x3498db, yellow: 0xf2c200, green: 0x27ae60, purple: 0x8e44ad };
  var SCREW_PAINT = {
    red: { base: 0xe74c3c, light: 0xff9d8a, dark: 0xa8231a, rim: 0x6e130c },
    blue: { base: 0x3498db, light: 0x9fd8ff, dark: 0x1a6aa8, rim: 0x0d4066 }
  };

  function boot(Phaser) {
    var G = (typeof globalThis !== 'undefined') ? globalThis : window;
    var adapter = G.__ttAdapter;
    if (!adapter) throw new Error('[LuosiGame] 找不到 __ttAdapter：请先加载 js/tt-adapter.js');
    var sys = adapter.getSystemInfo() || {};
    var W = sys.windowWidth || DESIGN_W;
    var H = sys.windowHeight || DESIGN_H;
    var canvas = adapter.getMainCanvas();

    var config = {
      type: Phaser.CANVAS, // 小游戏只保证 Canvas 2D；WebGL 在抖音/微信小游戏里是另一套路，概念验证不用
      canvas: canvas,
      width: W,
      height: H,
      backgroundColor: '#2b1d12',
      scale: { mode: Phaser.Scale.NONE, parent: null, width: W, height: H },
      input: { mouse: false, touch: true }, // 只开 touch：点击必须走 tt 触摸桥接
      audio: { noAudio: true }, // 概念验证不接音频（见验证报告“还缺什么”）
      banner: false,
      disableContextMenu: true,
      scene: [GameScene]
    };
    var game = new Phaser.Game(config);
    game._pocSize = { width: W, height: H };
    return game;
  }

  /* ------------------------------------------------------------------ */
  /* 场景                                                                */
  /* ------------------------------------------------------------------ */
  function GameScene() {
    Phaser.Scene.call(this, { key: 'GameScene' });
  }
  GameScene.prototype = Object.create(Phaser.Scene.prototype);
  GameScene.prototype.constructor = GameScene;

  // 布局换算：设计稿坐标 × u + 偏移，任意屏宽高都按比例居中。
  GameScene.prototype.layout = function () {
    var W = this.scale.width, H = this.scale.height;
    var u = Math.min(W / DESIGN_W, H / DESIGN_H);
    var ox = (W - DESIGN_W * u) / 2, oy = (H - DESIGN_H * u) / 2;
    return {
      W: W, H: H, u: u, ox: ox, oy: oy,
      X: function (dx) { return ox + dx * u; },
      Y: function (dy) { return oy + dy * u; },
      S: function (v) { return v * u; },
      FS: function (v) { return Math.max(10, Math.round(v * u)); }
    };
  };

  GameScene.prototype.create = function () {
    var L = this.layout();
    this.L = L;
    this.box = [];
    this.screwsLeft = LEVEL1.screws.length;
    this.status = 'playing';
    this.screwObjs = [];
    this.slotCenters = [];

    this.makeTextures();
    this.drawBackground();
    this.drawTitle();
    this.drawHud();
    this.drawPanel();
    this.drawRadio();
    this.drawToolbox();
    this.drawTip();
    this.spawnScrews();
    this.makeOverlays();
    this.exposeState();
  };

  /* ---- 纹理：金属螺丝（红/蓝）与粒子圆点，全部 Graphics 生成 ---- */
  GameScene.prototype.makeTextures = function () {
    var self = this;
    Object.keys(SCREW_PAINT).forEach(function (color) {
      var key = 'screw-' + color;
      if (self.textures.exists(key)) return;
      var p = SCREW_PAINT[color];
      var g = self.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(p.rim, 1); g.fillCircle(22, 22, 22);          // 外圈
      g.fillStyle(p.base, 1); g.fillCircle(22, 22, 20);         // 主色
      g.fillStyle(p.light, 0.9); g.fillCircle(16, 15, 11);      // 左上高光
      g.fillStyle(p.dark, 0.5); g.fillCircle(29, 31, 9);        // 右下阴影
      g.fillStyle(0x000000, 0.5);                              // 十字槽
      g.fillRect(19.5, 7, 5, 30);
      g.fillRect(7, 19.5, 30, 5);
      g.lineStyle(2, 0xffffff, 0.35);                           // 高光弧
      g.beginPath(); g.arc(22, 22, 18, Math.PI * 0.9, Math.PI * 1.6); g.strokePath();
      g.generateTexture(key, 44, 44);
      g.destroy();
    });
    if (!this.textures.exists('dot')) {
      var d = this.make.graphics({ x: 0, y: 0, add: false });
      d.fillStyle(0xffffff, 1); d.fillCircle(8, 8, 7);
      d.generateTexture('dot', 16, 16);
      d.destroy();
    }
  };

  /* ---- 背景：木纹工作台 ---- */
  GameScene.prototype.drawBackground = function () {
    var L = this.L, W = L.W, H = L.H;
    var g = this.add.graphics().setDepth(0);
    // 注意：Phaser 的 Canvas 渲染器不支持 fillGradientStyle（GraphicsCanvasRenderer.js
    // 里 GRADIENT_FILL_STYLE 直接跳过，渐变会静默丢失）；小游戏只能用 CANVAS 渲染器，
    // 所以全部用纯色 fillStyle，渐变感用半透明椭圆光晕补。
    g.fillStyle(0x3a2818, 1);
    g.fillRect(0, 0, W, H);
    g.fillStyle(0xffbe6e, 0.10);
    g.fillEllipse(W / 2, -40, 900 * L.u, 420 * L.u); // 顶部暖光
    g.lineStyle(2, 0x000000, 0.10); // 竖向木纹
    for (var x = 92 * L.u; x < W; x += 92 * L.u) g.lineBetween(x, 0, x, H);
    g.lineStyle(1, 0xffffff, 0.02); // 横向细纹
    for (var y = 26 * L.u; y < H; y += 26 * L.u) g.lineBetween(0, y, W, y);
  };

  GameScene.prototype.drawTitle = function () {
    var L = this.L;
    this.add.text(L.X(210), L.Y(30), '螺丝修理铺', {
      fontSize: L.FS(23) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#ffe9c4', fontStyle: 'bold'
    }).setOrigin(0.5, 0.5).setDepth(1).setShadow(0, 2, 'rgba(0,0,0,.45)', 0);
    this.add.text(L.X(210), L.Y(56), '点螺丝拧进工具盒，三颗同色就消除，拆光这台旧电器过关', {
      fontSize: L.FS(13) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#e3cfa8'
    }).setOrigin(0.5, 0.5).setDepth(1);
  };

  /* ---- HUD：关卡 pill + 剩余 pill + 重玩 ---- */
  GameScene.prototype.pill = function (x, y, w, h, text, color) {
    var L = this.L;
    var g = this.add.graphics().setDepth(1);
    g.fillStyle(0x5d3d22, 1); g.fillRoundedRect(x, y, w, h, h / 2);
    g.lineStyle(1, 0x8b5a2b, 1); g.strokeRoundedRect(x, y, w, h, h / 2);
    var t = this.add.text(x + w / 2, y + h / 2, text, {
      fontSize: L.FS(14) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: color || '#ffe9c4', fontStyle: 'bold'
    }).setOrigin(0.5, 0.5).setDepth(2);
    return { bg: g, text: t };
  };
  GameScene.prototype.drawHud = function () {
    var L = this.L;
    this.levelPill = this.pill(L.X(12), L.Y(74), L.S(190), L.S(30), '第 1 关 · 旧收音机');
    this.countPill = this.pill(L.X(210), L.Y(74), L.S(104), L.S(30), '剩余 6 颗');
    var rb = this.pill(L.X(322), L.Y(74), L.S(86), L.S(30), '重玩');
    var self = this;
    var zone = this.add.zone(L.X(322) + L.S(43), L.Y(74) + L.S(15), L.S(86), L.S(30))
      .setInteractive({ useHandCursor: true }).setDepth(3);
    zone.on('pointerdown', function () { self.scene.restart(); });
    void rb;
  };

  /* ---- 电器面板（木框） ---- */
  GameScene.prototype.drawPanel = function () {
    var L = this.L;
    var x = L.X(12), y = L.Y(118), w = L.S(396), h = L.S(300);
    this.panel = { x: x, y: y, w: w, h: h };
    var g = this.add.graphics().setDepth(1);
    g.fillStyle(0x6b4a2a, 1); // 纯色：Canvas 渲染器不支持 fillGradientStyle（见 drawBackground 注释）
    g.fillRoundedRect(x, y, w, h, L.S(18));
    g.lineStyle(3, 0xa06a35, 1);
    g.strokeRoundedRect(x, y, w, h, L.S(18));
    g.fillStyle(0xffdc96, 0.10);
    g.fillEllipse(x + w / 2, y + L.S(24), L.S(320), L.S(130));
    g.lineStyle(2, 0x000000, 0.06); // 面板内木纹
    for (var px = x + L.S(74); px < x + w; px += L.S(74)) g.lineBetween(px, y, px, y + h);
  };

  /* ---- 收音机：按 v2 SVG（viewBox 360×240）逐笔换算 ---- */
  GameScene.prototype.drawRadio = function () {
    var L = this.L, p = this.panel;
    var s = Math.min(p.w / 360, p.h / 240);
    var ox = p.x + (p.w - 360 * s) / 2, oy = p.y + (p.h - 240 * s) / 2;
    function px(vx) { return ox + vx * s; }
    function py(vy) { return oy + vy * s; }
    function lw(v) { return Math.max(1, v * s); }
    var g = this.add.graphics().setDepth(2);
    // 天线：M130 52 Q180 26 230 52（二次贝塞尔，拆成线段）
    g.lineStyle(lw(9), 0x5d3a1e, 1);
    var prev = null;
    for (var i = 0; i <= 12; i++) {
      var t = i / 12;
      var bx = (1 - t) * (1 - t) * 130 + 2 * (1 - t) * t * 180 + t * t * 230;
      var by = (1 - t) * (1 - t) * 52 + 2 * (1 - t) * t * 26 + t * t * 52;
      if (prev) g.lineBetween(px(prev.x), py(prev.y), px(bx), py(by));
      prev = { x: bx, y: by };
    }
    // 机身
    g.fillStyle(0x8a5a33, 1);
    g.fillRoundedRect(px(52), py(58), 256 * s, 150 * s, 18 * s);
    g.lineStyle(lw(4), 0x5d3a1e, 1);
    g.strokeRoundedRect(px(52), py(58), 256 * s, 150 * s, 18 * s);
    g.fillStyle(0xffffff, 0.12);
    g.fillRoundedRect(px(52), py(58), 256 * s, 60 * s, 18 * s);
    // 喇叭 + 网格点
    g.fillStyle(0x3a2a18, 1); g.fillCircle(px(118), py(133), 46 * s);
    g.lineStyle(lw(4), 0x2a1c0e, 1); g.strokeCircle(px(118), py(133), 46 * s);
    g.fillStyle(0xc9a06a, 1);
    [100, 118, 136].forEach(function (gx) {
      [118, 133, 148].forEach(function (gy) { g.fillCircle(px(gx), py(gy), 4 * s); });
    });
    // 调谐窗 + 指针
    g.fillStyle(0xf5e6c8, 1);
    g.fillRoundedRect(px(182), py(92), 104 * s, 36 * s, 7 * s);
    g.lineStyle(lw(3), 0x5d3a1e, 1);
    g.strokeRoundedRect(px(182), py(92), 104 * s, 36 * s, 7 * s);
    g.lineStyle(lw(2), 0xb8900a, 1);
    g.lineBetween(px(196), py(110), px(272), py(110));
    g.lineStyle(lw(3), 0xc0392b, 1);
    g.lineBetween(px(232), py(96), px(232), py(124));
    // 旋钮
    [[212, 162], [258, 162]].forEach(function (k) {
      g.fillStyle(0xe8dcc0, 1); g.fillCircle(px(k[0]), py(k[1]), 14 * s);
      g.lineStyle(lw(3), 0x5d3a1e, 1); g.strokeCircle(px(k[0]), py(k[1]), 14 * s);
    });
    g.fillStyle(0x5d3a1e, 1);
    g.fillRect(px(196), py(158), 32 * s, 6 * s);
    g.fillRect(px(242), py(158), 32 * s, 6 * s);
  };

  /* ---- 工具盒：7 格 ---- */
  GameScene.prototype.drawToolbox = function () {
    var L = this.L;
    this.add.text(L.X(210), L.Y(442), '工具盒（满 7 颗没凑够三同色就卡住了）', {
      fontSize: L.FS(14) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#e3cfa8'
    }).setOrigin(0.5, 0.5).setDepth(1);
    var bx = L.X(30), by = L.Y(458), bw = L.S(360), bh = L.S(60);
    this.boxArea = { x: bx, y: by, w: bw, h: bh };
    var g = this.add.graphics().setDepth(1);
    g.fillStyle(0x4a3018, 1); g.fillRoundedRect(bx, by, bw, bh, L.S(14));
    g.lineStyle(2, 0x8b5a2b, 1); g.strokeRoundedRect(bx, by, bw, bh, L.S(14));
    this.slotCenters = [];
    for (var i = 0; i < 7; i++) {
      var sx = bx + L.S(8) + i * (L.S(44) + L.S(6));
      var sy = by + L.S(8);
      g.fillStyle(0x1d140d, 1); g.fillRoundedRect(sx, sy, L.S(44), L.S(44), L.S(10));
      g.lineStyle(2, 0x5d3d22, 1); g.strokeRoundedRect(sx, sy, L.S(44), L.S(44), L.S(10));
      this.slotCenters.push({ x: sx + L.S(22), y: sy + L.S(22) });
    }
    this.boxGroup = this.add.group();
  };
  GameScene.prototype.drawBox = function () {
    var L = this.L;
    this.boxGroup.clear(true, true);
    for (var i = 0; i < this.box.length; i++) {
      var c = this.slotCenters[i];
      var m = this.add.image(c.x, c.y, 'screw-' + this.box[i])
        .setScale(L.u * 0.77).setRotation(Phaser.Math.DegToRad(24)).setDepth(2);
      this.boxGroup.add(m);
    }
  };

  GameScene.prototype.drawTip = function () {
    var L = this.L;
    this.tipText = this.add.text(L.X(210), L.Y(540), '点一颗螺丝，把它拧下来放进工具盒', {
      fontSize: L.FS(13) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#e3cfa8'
    }).setOrigin(0.5, 0.5).setDepth(1);
  };

  /* ---- 螺丝上板（位置与 v2 第一关数据一致：面板百分比） ---- */
  GameScene.prototype.spawnScrews = function () {
    var L = this.L, p = this.panel, self = this;
    LEVEL1.screws.forEach(function (s) {
      var color = s[0];
      var x = p.x + (s[1] / 100) * p.w;
      var y = p.y + (s[2] / 100) * p.h;
      var img = self.add.image(x, y, 'screw-' + color)
        .setScale(L.u).setRotation(Phaser.Math.DegToRad(24)).setDepth(5)
        .setInteractive({ useHandCursor: true });
      img.setData('color', color);
      img.on('pointerdown', function () { self.onScrew(img); });
      self.screwObjs.push(img);
    });
    this.exposeState();
  };

  GameScene.prototype.onScrew = function (img) {
    if (this.status !== 'playing') return;
    if (!img.active) return;
    var L = this.L;
    var color = img.getData('color');
    var fromX = img.x, fromY = img.y;
    var target = this.slotCenters[Math.min(this.box.length, 6)];
    img.destroy();
    this.screwObjs = this.screwObjs.filter(function (o) { return o !== img; });

    // 飞入动画（纯表现）：克隆一颗飞向目标格
    var fly = this.add.image(fromX, fromY, 'screw-' + color)
      .setScale(L.u).setRotation(Phaser.Math.DegToRad(24)).setDepth(50);
    this.tweens.add({
      targets: fly, x: target.x, y: target.y,
      scaleX: L.u * 0.77, scaleY: L.u * 0.77, angle: 300,
      duration: 220, ease: 'QuadIn',
      onComplete: function () { fly.destroy(); }
    });

    // 逻辑（与 v2 同口径）
    this.box.push(color);
    this.screwsLeft--;
    this.countPill.text.setText('剩余 ' + this.screwsLeft + ' 颗');
    var n = this.box.filter(function (c) { return c === color; }).length;
    if (n === 3) {
      this.box = this.box.filter(function (c) { return c !== color; });
      this.tipText.setText('三颗 ' + COLOR_NAME[color] + '螺丝消除！');
      var bx = this.boxArea.x + this.boxArea.w / 2, by = this.boxArea.y - L.S(30);
      this.burst(bx, by, COLOR_HEX[color]);
      this.floatScore(bx, by - L.S(15), '+30');
    } else {
      this.tipText.setText('已拧下 1 颗' + COLOR_NAME[color] + '螺丝');
    }
    this.drawBox();
    this.exposeState();

    if (this.screwsLeft === 0) {
      this.status = 'win';
      var self = this;
      this.time.delayedCall(250, function () { self.winOverlay.setVisible(true); self.exposeState(); });
      return;
    }
    if (this.box.length >= 7) {
      this.status = 'fail';
      var self2 = this;
      this.time.delayedCall(250, function () { self2.failOverlay.setVisible(true); self2.exposeState(); });
    }
  };

  GameScene.prototype.burst = function (x, y, tint) {
    var emitter = this.add.particles(x, y, 'dot', {
      speed: { min: 60, max: 220 }, angle: { min: 0, max: 360 },
      lifespan: 700, quantity: 14, scale: { start: 1, end: 0 },
      tint: tint, emitting: false
    }).setDepth(60);
    emitter.explode(14, x, y);
    var self = this;
    this.time.delayedCall(900, function () { emitter.destroy(); });
  };
  GameScene.prototype.floatScore = function (x, y, text) {
    var L = this.L;
    var t = this.add.text(x, y, text, {
      fontSize: L.FS(24) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#ffd94a', fontStyle: 'bold'
    }).setOrigin(0.5, 0.5).setDepth(61).setShadow(0, 2, 'rgba(0,0,0,.6)', 0);
    this.tweens.add({
      targets: t, y: y - L.S(46), alpha: 0, duration: 900, ease: 'CubicOut',
      onComplete: function () { t.destroy(); }
    });
  };

  /* ---- 胜利 / 失败弹层 ---- */
  GameScene.prototype.makeOverlay = function (title, body, btnLabel) {
    var L = this.L, W = L.W, H = L.H;
    var c = this.add.container(0, 0).setDepth(100).setVisible(false);
    var dim = this.add.rectangle(0, 0, W, H, 0x000000, 0.65).setOrigin(0).setInteractive();
    c.add(dim);
    var cw = L.S(300), ch = L.S(200);
    var cx = (W - cw) / 2, cy = (H - ch) / 2;
    var g = this.add.graphics();
    g.fillStyle(0xfff8ea, 1); // 纯色：Canvas 渲染器不支持 fillGradientStyle（见 drawBackground 注释）
    g.fillRoundedRect(cx, cy, cw, ch, L.S(18));
    g.fillStyle(0xf3e2bd, 1); // 底部浅色带，补一点层次
    g.fillRoundedRect(cx, cy + ch - L.S(46), cw, L.S(46), { tl: 0, tr: 0, bl: L.S(18), br: L.S(18) });
    g.lineStyle(2, 0xc98a3e, 1);
    g.strokeRoundedRect(cx, cy, cw, ch, L.S(18));
    c.add(g);
    c.add(this.add.text(W / 2, cy + L.S(42), title, {
      fontSize: L.FS(22) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#7a4a12', fontStyle: 'bold'
    }).setOrigin(0.5, 0.5));
    c.add(this.add.text(W / 2, cy + L.S(88), body, {
      fontSize: L.FS(14) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#666666'
    }).setOrigin(0.5, 0.5));
    var bw = L.S(140), bh = L.S(44);
    var bx = (W - bw) / 2, by = cy + ch - L.S(66);
    var bg = this.add.graphics();
    bg.fillStyle(0xf0a13e, 1); bg.fillRoundedRect(bx, by, bw, bh, L.S(10));
    bg.lineStyle(1, 0xa85c08, 1); bg.strokeRoundedRect(bx, by, bw, bh, L.S(10));
    c.add(bg);
    c.add(this.add.text(W / 2, by + bh / 2, btnLabel, {
      fontSize: L.FS(16) + 'px', fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
      color: '#ffffff', fontStyle: 'bold'
    }).setOrigin(0.5, 0.5));
    var zone = this.add.zone(W / 2, by + bh / 2, bw, bh)
      .setInteractive({ useHandCursor: true });
    var self = this;
    zone.on('pointerdown', function () { self.scene.restart(); });
    c.add(zone);
    return c;
  };
  GameScene.prototype.makeOverlays = function () {
    this.winOverlay = this.makeOverlay('拆光啦！', '这台旧收音机修好了', '再玩一次');
    this.failOverlay = this.makeOverlay('盒子满了', '工具盒塞满 7 颗也没凑出三同色，卡住了', '重新拆这关');
  };

  /* ---- 对外状态（Playwright 断言用；与 v2 的 window.__game 同口径） ---- */
  GameScene.prototype.exposeState = function () {
    var G = (typeof window !== 'undefined') ? window : globalThis;
    var self = this;
    var canvasRect = null;
    try {
      var c = this.game.canvas;
      if (c && c.getBoundingClientRect) {
        var r = c.getBoundingClientRect();
        canvasRect = { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    } catch (e) { canvasRect = null; }
    G.__game = G.__game || {};
    G.__game.state = {
      level: 1, screwsLeft: this.screwsLeft,
      box: this.box.slice(), status: this.status
    };
    G.__game.screws = this.screwObjs.filter(function (o) { return o.active; }).map(function (o) {
      return { color: o.getData('color'), x: o.x, y: o.y };
    });
    G.__game.canvasRect = canvasRect;
    G.__game.winVisible = !!(this.winOverlay && this.winOverlay.visible);
    G.__game.failVisible = !!(this.failOverlay && this.failOverlay.visible);
    G.__game.bridgeLog = (G.__ttAdapter && G.__ttAdapter.bridgeLog) || null;
  };

  return { boot: boot };
});
