// 抖音小游戏入口文件（平台固定先执行 game.js）。
// 顺序不能换：先装适配器（抢主画布、补 window/document 全局），再启动游戏。
require('./js/tt-adapter.js');
require('./app.js');
