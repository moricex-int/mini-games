/**
 * tt-adapter.js — Phaser 3 + 抖音小游戏适配层（概念验证）
 *
 * 作用：让同一份 Phaser 游戏代码在两种环境跑起来
 *   1) 抖音小游戏运行时：全局有 tt（tt.createCanvas / tt.onTouchStart / tt.getSystemInfoSync …），
 *      没有 window / document / navigator / requestAnimationFrame。本文件在 globalThis 上补齐
 *      Phaser 3.90 启动必需的最小全局（按 Phaser 3.90 源码逐项核对，见文件末尾“核对清单”）。
 *   2) 普通浏览器（测试壳 index.html）：全局没有 tt，本文件造一个“模拟 tt”，
 *      createCanvas 返回包着真实 DOM canvas 的 CanvasProxy，并把 DOM 鼠标/触摸事件
 *      翻译成 tt 触摸事件、再派发给 Proxy——于是 Playwright 的鼠标点击走的
 *      和真机上 tt.onTouchStart 完全同一条桥接路径。
 *
 * 设计要点（都是踩过源码才定的）：
 *  - 上屏画布只能有一个：抖音里第一次 tt.createCanvas() 得到的是上屏画布，之后是离屏画布。
 *    所以适配器在安装时就先调一次 tt.createCanvas() 抢下主画布；Phaser 启动时做特性探测
 *    再调 document.createElement('canvas') 拿到的都是离屏画布，不会抢错。
 *  - Phaser 不直接碰真实画布，只碰 CanvasProxy。Proxy 实现 addEventListener /
 *    getContext / getBoundingClientRect / width / height / style，Phaser 的
 *    TouchManager / ScaleManager / CanvasRenderer 只用这几个口子（3.90 源码已核对）。
 *  - 触摸只走 touch 通道：游戏配置里 mouse:false, touch:true。TouchManager 把
 *    touchstart/move/end/cancel 监听器挂在画布上；window 上的 touchstart/end/cancel
 *    只处理“起点不在画布上”的触摸（event.target !== canvas），所以桥接只往画布派发，
 *    不往 window 派发——否则同一触摸会被处理两次。
 *  - 浏览器模拟态的双重派发坑：真实触摸事件会从真实画布冒泡到 window，Phaser 的
 *    window 监听器会拿真实事件再处理一次（event.target 是真实画布 ≠ Proxy）。
 *    所以模拟态里 DOM 监听器用 capture + stopPropagation() 截住真实事件，
 *    再由桥接派发合成事件；鼠标则没有这个问题（Phaser 没开 mouse 通道）。
 *  - onTouchMove 里 Phaser 调 document.elementFromPoint() 并和 game.canvas 比对
 *    （element === this.canvas 才算“在画布上”）。模拟态里把 document.elementFromPoint
 *    包一层：命中真实画布时返回 Proxy；真机态的 document 垫片自己实现 elementFromPoint。
 *
 * 不做的事（概念验证边界，见验证报告）：
 *  - 音频：游戏以 audio.noAudio=true 启动，不碰 AudioContext / tt.createInnerAudioContext。
 *  - 图片加载：本游戏全部用 Phaser Graphics 生成纹理，不加载任何外部图片，
 *    绕开了小游戏里 Image / blob 加载的坑。
 *  - BitmapText（要 DOMParser）、DOMElement、视频、文件系统均不在本验证范围内。
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.__ttAdapter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (G) {
  'use strict';

  var isRealTT = (typeof G.tt !== 'undefined' && G.tt && typeof G.tt.createCanvas === 'function');
  var isBrowser = (typeof G.window !== 'undefined' && typeof G.document !== 'undefined');

  // 桥接计数：Playwright 断言用，证明点击确实走了 tt 桥
  var bridgeLog = { domMouse: 0, domTouch: 0, ttTouchStart: 0, ttTouchMove: 0, ttTouchEnd: 0, ttTouchCancel: 0 };

  /* ------------------------------------------------------------------ */
  /* CanvasProxy：Phaser 看到的“画布”。真实画布只通过它被访问。        */
  /* ------------------------------------------------------------------ */
  function CanvasProxy(real) {
    this._real = real;
    this._listeners = {};
    this._style = (real && real.style) ? real.style : {};
    this.tagName = 'CANVAS';
    this.nodeName = 'CANVAS';
  }
  CanvasProxy.prototype.getContext = function (type, opts) {
    return this._real.getContext(type, opts);
  };
  CanvasProxy.prototype.addEventListener = function (type, fn) {
    var list = this._listeners[type] || (this._listeners[type] = []);
    if (list.indexOf(fn) === -1) list.push(fn);
  };
  CanvasProxy.prototype.removeEventListener = function (type, fn) {
    var list = this._listeners[type];
    if (!list) return;
    var i = list.indexOf(fn);
    if (i !== -1) list.splice(i, 1);
  };
  CanvasProxy.prototype.dispatch = function (ev) {
    var list = this._listeners[ev.type];
    if (!list) return;
    // 复制一份再调：回调里 removeEventListener 不会搅乱遍历
    list = list.slice();
    for (var i = 0; i < list.length; i++) list[i].call(this, ev);
  };
  CanvasProxy.prototype.getBoundingClientRect = function () {
    if (this._real.getBoundingClientRect) return this._real.getBoundingClientRect();
    var w = this._real.width || 0, h = this._real.height || 0;
    return { left: 0, top: 0, x: 0, y: 0, width: w, height: h, right: w, bottom: h };
  };
  Object.defineProperties(CanvasProxy.prototype, {
    width: {
      get: function () { return this._real.width; },
      set: function (v) { this._real.width = v; }
    },
    height: {
      get: function () { return this._real.height; },
      set: function (v) { this._real.height = v; }
    },
    style: {
      get: function () { return this._style; }
    },
    parentNode: {
      get: function () { return (this._real && this._real.parentNode) || null; }
    }
  });

  /* ------------------------------------------------------------------ */
  /* 合成触摸事件：形状按 Phaser 3.90 InputManager 的读取口径拼。        */
  /*  - changedTouches / touches：每点带 identifier / clientX / clientY /  */
  /*    pageX / pageY（transformPointer 用 pageX/pageY；onTouchMove 用     */
  /*    clientX/clientY 调 elementFromPoint）。                             */
  /*  - target 必须是 Proxy 本体：TouchManager 的 preventDefault 分支       */
  /*    判断 event.target === canvas。                                      */
  /* ------------------------------------------------------------------ */
  var mainProxy = null;
  function makeTouchPoint(x, y, identifier) {
    return {
      identifier: identifier, clientX: x, clientY: y,
      pageX: x, pageY: y, screenX: x, screenY: y, target: mainProxy
    };
  }
  function makeTouchEvent(type, points) {
    var ev = {
      type: type, touches: points, changedTouches: points,
      target: mainProxy, currentTarget: mainProxy,
      cancelable: true, defaultPrevented: false,
      preventDefault: function () { this.defaultPrevented = true; },
      stopPropagation: function () {},
      _fromBridge: true
    };
    return ev;
  }
  // 桥接总入口：tt 触摸回调与浏览器 DOM 回调都汇到这里。
  function emitTouch(type, points) {
    if (!mainProxy) return;
    if (type === 'touchstart') bridgeLog.ttTouchStart++;
    else if (type === 'touchmove') bridgeLog.ttTouchMove++;
    else if (type === 'touchend') bridgeLog.ttTouchEnd++;
    else if (type === 'touchcancel') bridgeLog.ttTouchCancel++;
    mainProxy.dispatch(makeTouchEvent(type, points));
  }
  // tt.onTouch* 回调收到的原生事件长这样：{ touches, changedTouches, timeStamp }
  function ttTouchHandler(type) {
    return function (ev) {
      var raw = (ev && ev.changedTouches && ev.changedTouches.length) ? ev.changedTouches : (ev ? ev.touches : null);
      if (!raw || !raw.length) return;
      var points = [];
      for (var i = 0; i < raw.length; i++) {
        var t = raw[i];
        var x = (typeof t.clientX === 'number') ? t.clientX : t.pageX;
        var y = (typeof t.clientY === 'number') ? t.clientY : t.pageY;
        points.push(makeTouchPoint(x, y, t.identifier));
      }
      emitTouch(type, points);
    };
  }

  /* ------------------------------------------------------------------ */
  /* window 事件注册表（真机态：globalThis 本来没有 addEventListener）。  */
  /* Phaser 的 TouchManager 会在 window 上挂 touchstart/end/cancel。     */
  /* ------------------------------------------------------------------ */
  function installWindowEvents(target) {
    var registry = {};
    target.addEventListener = function (type, fn) {
      var list = registry[type] || (registry[type] = []);
      if (list.indexOf(fn) === -1) list.push(fn);
    };
    target.removeEventListener = function (type, fn) {
      var list = registry[type];
      if (!list) return;
      var i = list.indexOf(fn);
      if (i !== -1) list.splice(i, 1);
    };
    target.dispatchEvent = function (ev) {
      var list = registry[ev.type] || [];
      list = list.slice();
      for (var i = 0; i < list.length; i++) list[i].call(target, ev);
      return true;
    };
    target._eventRegistry = registry;
  }

  /* ------------------------------------------------------------------ */
  /* 真机态：补齐 Phaser 3.90 启动要用的全局。                           */
  /* ------------------------------------------------------------------ */
  var sysInfo = null;
  function installRealTT() {
    var tt = G.tt;
    try { sysInfo = tt.getSystemInfoSync() || {}; } catch (e) { sysInfo = {}; }

    // 1) 先抢主画布（第一次 createCanvas = 上屏画布）
    var realCanvas = tt.createCanvas();
    mainProxy = new CanvasProxy(realCanvas);

    // 2) window / self 指向全局本身（weapp-adapter 同款做法）
    G.window = G;
    G.self = G;

    // 3) 尺寸与滚动偏移（ScaleManager.updateBounds 用 pageXOffset / clientLeft）
    var W = sysInfo.windowWidth || 390, H = sysInfo.windowHeight || 844;
    G.innerWidth = W;
    G.innerHeight = H;
    G.pageXOffset = 0;
    G.pageYOffset = 0;
    G.devicePixelRatio = sysInfo.pixelRatio || 1;

    // 4) window 事件（TouchManager 的 window 监听器、ScaleManager 的 resize）
    installWindowEvents(G);
    if (tt.onWindowResize) {
      tt.onWindowResize(function (res) {
        G.innerWidth = res.windowWidth; G.innerHeight = res.windowHeight;
        G.dispatchEvent({ type: 'resize' });
      });
    }

    // 5) navigator（Phaser Device 探测读 userAgent / maxTouchPoints）
    G.navigator = {
      userAgent: 'Mozilla/5.0 (DouyinMiniGame) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      platform: sysInfo.platform || '',
      vendor: '',
      maxTouchPoints: 5,
      language: sysInfo.language || 'zh-CN'
    };
    G.ontouchstart = null; // 让 'ontouchstart' in window 为真

    // 6) 计时（Phaser TimeStep 用 requestAnimationFrame）
    if (!G.performance) G.performance = { now: function () { return Date.now(); } };
    if (!G.requestAnimationFrame) {
      G.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(Date.now()); }, 16); };
    }
    if (!G.cancelAnimationFrame) G.cancelAnimationFrame = function (id) { clearTimeout(id); };

    // 7) localStorage（tt 存储 API）
    G.localStorage = {
      getItem: function (k) { try { var v = tt.getStorageSync(k); return (v === undefined || v === null) ? null : String(v); } catch (e) { return null; } },
      setItem: function (k, v) { try { tt.setStorageSync(k, String(v)); } catch (e) {} },
      removeItem: function (k) { try { tt.removeStorageSync(k); } catch (e) {} },
      clear: function () { try { tt.clearStorageSync(); } catch (e) {} }
    };

    // 8) document 垫片：Phaser 启动与运行只用下面这几个口子
    var docListeners = {};
    var docHidden = false;
    function fireDocEvent(type) {
      var list = (docListeners[type] || []).slice();
      for (var i = 0; i < list.length; i++) list[i].call(doc, { type: type, target: doc });
    }
    var doc = {
      createElement: function (tag) {
        if (tag === 'canvas') return tt.createCanvas(); // 主画布已抢，后续全是离屏画布
        return { style: {}, addEventListener: function () {}, removeEventListener: function () {}, appendChild: function () {}, setAttribute: function () {}, getContext: function () { return null; } };
      },
      documentElement: { clientLeft: 0, clientTop: 0, style: {} },
      body: { style: {}, appendChild: function () {}, clientWidth: W, clientHeight: H },
      addEventListener: function (type, fn) {
        var list = docListeners[type] || (docListeners[type] = []);
        if (list.indexOf(fn) === -1) list.push(fn);
      },
      removeEventListener: function (type, fn) {
        var list = docListeners[type];
        if (!list) return;
        var i = list.indexOf(fn);
        if (i !== -1) list.splice(i, 1);
      },
      // onTouchMove 判定“手指在不在画布上”用：画布就是全屏，界内返回主画布
      elementFromPoint: function (x, y) {
        return (x >= 0 && y >= 0 && x < W && y < H) ? mainProxy : null;
      },
      getElementById: function () { return null; },
      getElementsByTagName: function () { return []; }
    };
    Object.defineProperty(doc, 'hidden', { get: function () { return docHidden; } });
    Object.defineProperty(doc, 'visibilityState', { get: function () { return docHidden ? 'hidden' : 'visible'; } });
    G.document = doc;

    // 前后台切换 → visibilitychange（Phaser VisibilityHandler 监听它）
    if (tt.onShow) tt.onShow(function () { docHidden = false; fireDocEvent('visibilitychange'); });
    if (tt.onHide) tt.onHide(function () { docHidden = true; fireDocEvent('visibilitychange'); });

    // 9) Image 占位（本游戏不加载图片；留着防 Phaser 内部偶发 new Image()）
    G.Image = function () {
      this.width = 0; this.height = 0;
      this._src = '';
      this.onload = null; this.onerror = null;
    };
    Object.defineProperty(G.Image.prototype, 'src', {
      get: function () { return this._src; },
      set: function (v) {
        this._src = v;
        var self = this;
        setTimeout(function () { if (self.onload) self.onload(); }, 0);
      }
    });

    // 10) location 占位（个别工具函数会读）
    G.location = { href: '', protocol: 'https:', host: '', pathname: '/' };

    // 11) 触摸桥接：tt 事件 → 合成事件 → 主画布
    if (tt.onTouchStart) tt.onTouchStart(ttTouchHandler('touchstart'));
    if (tt.onTouchMove) tt.onTouchMove(ttTouchHandler('touchmove'));
    if (tt.onTouchEnd) tt.onTouchEnd(ttTouchHandler('touchend'));
    if (tt.onTouchCancel) tt.onTouchCancel(ttTouchHandler('touchcancel'));
  }

  /* ------------------------------------------------------------------ */
  /* 浏览器模拟态：造一个行为与真 tt 一致的 tt，供测试壳用。             */
  /* ------------------------------------------------------------------ */
  var simTT = null;
  var simTouchHandlers = { touchstart: [], touchmove: [], touchend: [], touchcancel: [] };
  function installBrowserSim() {
    var SHELL_W = 420, SHELL_H = 800;
    simTT = {
      _isSim: true,
      getSystemInfoSync: function () {
        return {
          windowWidth: SHELL_W, windowHeight: SHELL_H,
          pixelRatio: (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
          platform: 'browser-sim', brand: 'sim', model: 'browser', language: 'zh-CN'
        };
      },
      createCanvas: function () {
        // 测试壳里 main.js 不直接调它（走 adapter.getMainCanvas），
        // 但保留它以便与真 tt 的调用口径一致；多次调用返回离屏画布。
        var c = document.createElement('canvas');
        return new CanvasProxy(c);
      },
      onTouchStart: function (cb) { simTouchHandlers.touchstart.push(cb); },
      onTouchMove: function (cb) { simTouchHandlers.touchmove.push(cb); },
      onTouchEnd: function (cb) { simTouchHandlers.touchend.push(cb); },
      onTouchCancel: function (cb) { simTouchHandlers.touchcancel.push(cb); },
      showToast: function (opts) {
        var t = document.getElementById('tt-toast');
        if (!t) {
          t = document.createElement('div');
          t.id = 'tt-toast';
          t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:rgba(0,0,0,.75);color:#fff;padding:8px 16px;border-radius:20px;font-size:14px;z-index:9999;pointer-events:none;display:none;';
          document.body.appendChild(t);
        }
        t.textContent = (opts && opts.title) || '';
        t.style.display = 'block';
        clearTimeout(t._timer);
        t._timer = setTimeout(function () { t.style.display = 'none'; }, (opts && opts.duration) || 1500);
      },
      getStorageSync: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
      setStorageSync: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} },
      removeStorageSync: function (k) { try { window.localStorage.removeItem(k); } catch (e) {} },
      clearStorageSync: function () { try { window.localStorage.clear(); } catch (e) {} },
      onShow: function () {}, onHide: function () {}, onWindowResize: function () {}
    };
    G.tt = simTT;

    // elementFromPoint 包一层：命中真实画布时返回 Proxy，
    // 否则 Phaser 的 onTouchMove 会把手指判成“在画布外”。
    if (typeof document !== 'undefined' && document.elementFromPoint) {
      var rawEFP = document.elementFromPoint.bind(document);
      document.elementFromPoint = function (x, y) {
        var el = rawEFP(x, y);
        if (mainProxy && el && el === mainProxy._real) return mainProxy;
        return el;
      };
    }
  }
  // 模拟态里 DOM 事件先经过“tt 层”再进桥接，与真机同一条路。
  function simFireTouch(type, points) {
    var handlers = simTouchHandlers[type] || [];
    var ev = { type: type, touches: points, changedTouches: points, timeStamp: Date.now() };
    for (var i = 0; i < handlers.length; i++) handlers[i](ev);
  }
  var MOUSE_TOUCH_ID = 999001;
  var mouseDown = false;
  function wireDomBridge(realCanvas) {
    function pageXY(e) {
      var x = (typeof e.pageX === 'number') ? e.pageX : e.clientX + (window.pageXOffset || 0);
      var y = (typeof e.pageY === 'number') ? e.pageY : e.clientY + (window.pageYOffset || 0);
      return { x: x, y: y };
    }
    // 鼠标 → 合成触摸（Playwright 走这条路；Phaser 没开 mouse 通道，不会重复处理）
    realCanvas.addEventListener('mousedown', function (e) {
      bridgeLog.domMouse++;
      mouseDown = true;
      var p = pageXY(e);
      simFireTouch('touchstart', [makeTouchPoint(p.x, p.y, MOUSE_TOUCH_ID)]);
    });
    realCanvas.addEventListener('mousemove', function (e) {
      if (!mouseDown) return;
      var p = pageXY(e);
      simFireTouch('touchmove', [makeTouchPoint(p.x, p.y, MOUSE_TOUCH_ID)]);
    });
    function mouseUp(e) {
      if (!mouseDown) return;
      mouseDown = false;
      var p = pageXY(e);
      simFireTouch('touchend', [makeTouchPoint(p.x, p.y, MOUSE_TOUCH_ID)]);
    }
    realCanvas.addEventListener('mouseup', mouseUp);
    realCanvas.addEventListener('mouseleave', mouseUp);
    // 真实触摸 → 先截住（capture + stopPropagation），不让它冒泡到 window
    // 被 Phaser 的 window 监听器再处理一次；再由桥接派发合成事件。
    function domTouch(type, stop) {
      return function (e) {
        bridgeLog.domTouch++;
        if (stop) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }
        var points = [];
        var list = e.changedTouches || [];
        for (var i = 0; i < list.length; i++) {
          var t = list[i];
          var p = pageXY(t);
          points.push(makeTouchPoint(p.x, p.y, t.identifier));
        }
        if (points.length) simFireTouch(type, points);
      };
    }
    realCanvas.addEventListener('touchstart', domTouch('touchstart', true), true);
    realCanvas.addEventListener('touchmove', domTouch('touchmove', true), true);
    realCanvas.addEventListener('touchend', domTouch('touchend', true), true);
    realCanvas.addEventListener('touchcancel', domTouch('touchcancel', true), true);
    // 触摸也要禁掉浏览器的手势滚动/缩放干扰
    realCanvas.style.touchAction = 'none';
  }

  /* ------------------------------------------------------------------ */
  /* 主画布获取（main.js 只调这一个口子）。                              */
  /* ------------------------------------------------------------------ */
  function getMainCanvas() {
    if (mainProxy) return mainProxy;
    if (isRealTT) {
      // 理论上到不了：真机态安装时已抢好主画布
      mainProxy = new CanvasProxy(G.tt.createCanvas());
      return mainProxy;
    }
    // 浏览器模拟态：造真实 DOM 画布并挂进测试壳
    var c = document.createElement('canvas');
    c.width = 420; c.height = 800;
    var host = document.getElementById('game') || document.body;
    host.appendChild(c);
    mainProxy = new CanvasProxy(c);
    wireDomBridge(c);
    return mainProxy;
  }

  /* ------------------------------------------------------------------ */
  /* 安装。                                                                */
  /* ------------------------------------------------------------------ */
  if (isRealTT) {
    installRealTT();
  } else if (isBrowser) {
    installBrowserSim();
  }

  // main.js 用同一份代码拿画布与系统信息
  function getSystemInfo() {
    if (isRealTT) {
      try { return G.tt.getSystemInfoSync() || {}; } catch (e) { return {}; }
    }
    return simTT.getSystemInfoSync();
  }

  // 把桥接的 tt 触摸处理器挂上（两种环境同一段代码）
  if (isRealTT) {
    // 已在 installRealTT 里挂过
  } else if (isBrowser) {
    simTT.onTouchStart(ttTouchHandler('touchstart'));
    simTT.onTouchMove(ttTouchHandler('touchmove'));
    simTT.onTouchEnd(ttTouchHandler('touchend'));
    simTT.onTouchCancel(ttTouchHandler('touchcancel'));
  }

  var api = {
    isRealTT: isRealTT,
    isBrowserSim: !isRealTT && isBrowser,
    getMainCanvas: getMainCanvas,
    getSystemInfo: getSystemInfo,
    bridgeLog: bridgeLog,
    CanvasProxy: CanvasProxy
  };
  if (typeof G !== 'undefined') G.__ttAdapter = api;
  return api;
});

/**
 * 核对清单（Phaser 3.90.0 源码，node_modules/phaser/src）：
 *  - input/touch/TouchManager.js: 监听器挂在 game.canvas（= Proxy）上 touchstart/move/end/cancel，
 *    另在 window 上挂 touchstart/end/cancel（只处理 target !== canvas 的事件）；读
 *    event.changedTouches[].identifier/pageX/pageY；capture 时调 event.preventDefault()。
 *  - input/InputManager.js onTouchStart/onTouchEnd：只读 changedTouches，不调 elementFromPoint；
 *    onTouchMove 调 document.elementFromPoint(clientX, clientY) 并与 this.canvas 比对。
 *  - input/InputManager.js transformPointer：调 scaleManager.transformX/Y(pageX/pageY)。
 *  - scale/ScaleManager.js updateBounds：canvas.getBoundingClientRect() + window.pageXOffset +
 *    document.documentElement.clientLeft/clientTop；refresh() 里 displayScale = baseSize/canvasBounds。
 *  - scale/ScaleManager.js getParent：scale.parent=null 时直接返回，不碰 document.body。
 *  - renderer/canvas/CanvasRenderer.js：只调 gameCanvas.getContext('2d')，不碰 style。
 *  - core/VisibilityHandler.js：document.addEventListener('visibilitychange')。
 *  - core/Game.js：写 window.PHASER_GAME（window 须存在）。
 */
