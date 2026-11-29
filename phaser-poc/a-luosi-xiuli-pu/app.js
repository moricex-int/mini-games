// 抖音小游戏启动逻辑：加载 Phaser 3 引擎，再启动螺丝修理铺第 1 关。
// 注意：抖音小游戏的入口约定是 game.js（本文件由 game.js 引入）。
var Phaser = require('./js/phaser.min.js');
var LuosiGame = require('./js/main.js');
LuosiGame.boot(Phaser);
