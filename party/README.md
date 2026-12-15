# Agora 派对游戏开发

打开「添加空间 → 上传游戏」，选择 [counter.html](counter.html)，填写名称和人数，上传后创建房间。让另一位玩家在同一 Host 的「Agora 派对 → 公开房间」加入。任意一方按下 ＋1，两个窗口都会显示同一计数。打开 [类型声明](agora-party.d.ts) 查看完整接口。

## 单个 HTML 文件

使用 UTF-8，文件上限 5 MiB。将样式、脚本和图片放进文件，图片可以用 data URL。普通 HTML 可独立运行。每局共享的逻辑写在唯一的 `<script type="application/agora-server">` 中，按示例写法放在独立标签内，不要添加其他属性或在注释和字符串里重复标签。服务端代码上限 256 KiB。所有玩家都能查看源文件，请勿放置密钥。

## 客户端

- 使用 `const client = AgoraParty.client`。先注册消息监听器，再等待 `client.ready()` 完成后发消息。使用 `client.self`、`client.players`、`client.room` 读取本局信息。玩家只有临时 ID 和显示名称，用 ID 区分同名玩家。
- `client.isHost` 表示当前玩家是房主。房主退出后，由最早加入且仍在场的玩家接任。游戏逻辑始终在 Agora Host 运行。
- `client.send('input', data)` 发送 JSON 操作。事件名最多 48 个 UTF-8 字节，保留 join 和 leave。请求含封装字段最多 2048 字节。间隔小于 10 毫秒的输入可能被忽略，建议每秒 20 至 30 次发送完整按键状态。
- `client.on('state', render)` 接收数据，返回取消监听的函数。也能调用 `client.off('state', render)`。join 和 leave 的回调接收玩家对象。首次就绪时已有玩家也会触发 join。
- `client.now()` 根据最近一帧估计 Host 时间（毫秒），未补偿网络延迟。切换空间保留游戏实例，页面隐藏时浏览器可能暂停绘制，应在失焦时清空按键。

## 服务端

- `server.on('join', player => {})` 和 `server.on('leave', player => {})` 处理成员变化。`server.on('input', (player, data) => {})` 处理自定义操作。每种事件仅保留最后注册的回调。Host 绑定玩家身份，游戏自行检查数据类型、取值和规则。
- `server.tick(30, dt => {})` 注册一个循环，dt 为秒数。Host 每秒最多处理 30 批输入。使用 `server.broadcast('state', state)` 广播公开数据，或 `server.send(player.id, 'hint', hint)` 定向发送。每批最多 32 条消息，序列化后总计最多 24000 字节。队列拥堵时会丢弃旧帧，请周期性发送完整状态，避免依赖一次性事件。
- 使用同步 JavaScript。没有 DOM、Node.js、宿主文件或网络接口。QuickJS 堆限制 12 MiB，单局 WASM 线性内存上限 32 MiB，初始化预算 200 毫秒，每次执行预算 25 毫秒。未处理异常、超时或超出输出限制会关闭该局。最后一位玩家离开即销毁状态。

## 分享与信任

游戏库只存在于当前 Host 内存。下架后不再接受新玩家，已经加入的玩家可继续。聊天邀请指向公开的房间，房间关闭后失效。游戏在独立 iframe 中运行，代码仍可能占用浏览器资源。请核实上传者和文件摘要，只运行可信游戏，切勿输入口令。

## 语言

等待 `client.ready()` 后读取 `client.language`，取值为 `zh-CN`、`zh-HK`、`en`、`de` 或 `ccXH`。玩家可用游戏上方的地球按钮切换。每位玩家的语言只在当前客户端生效，切换时保留游戏实例，更新 HTML 的 lang 属性，并触发保留事件 `languagechange`。Cglish 字体以 `Cglish` 字体名提供。

```js
const client = AgoraParty.client;
const messages = {
  'zh-CN': { level: '第 {n} 关' },
  en: { level: 'Stage {n}' }
};
function render() {
  document.title = client.t(messages, 'level', { n: 3 });
}
client.ready().then(render);
const unsubscribe = client.on('languagechange', render);
```

游戏自备翻译。每个键依次查找当前语言、英文、简体中文，全部缺失时返回键名。参数用花括号标记。用 textContent 呈现插值结果。服务端可发送事件和数字，各客户端独立显示译文。
