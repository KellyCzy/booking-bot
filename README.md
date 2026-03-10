# fuhuihua 预约 Bot（Playwright）

这是一个可配置步骤的预约 bot 模板，适合“固定时间开抢 + 页面结构可能变化”的场景。

## 1. 安装

```bash
npm install
```

## 2. 准备配置

```bash
cp config.example.json config.json
```

如果是福和慧（Tock）页面，可直接用专用模板：

```bash
cp config.tock.fuhuihua.example.json config.json
```

编辑 `config.json`：
- `bookingUrl`: 福和慧预约页
- `openAt`: 开抢时间（必须带时区，比如 `+08:00`）
- `targetDate` / `targetTime` / `partySize`
- 或者用 `targetDates` / `targetTimes`（数组）轮询多日期多时段
- `attemptSteps`: 你的实际点击/填写步骤
- `success` / `failure`: 成功或失败识别条件

## 3. 账号与密码（建议用环境变量）

`config.example.json` 里 `$FUHUIHUA_PHONE` 这种写法会自动读取环境变量。

```bash
export FUHUIHUA_PHONE='你的手机号'
export FUHUIHUA_PASSWORD='你的密码'
```

## 4. 启动

```bash
npm run start
```

可选：

```bash
BOT_CONFIG=./config.json npm run start
```

## Tock/福和慧专用说明

- 页面地址：`https://www.exploretock.com/fui-hui-hua-san-francisco`
- Tock 常有 Cloudflare 人机验证；本项目不会绕过验证，只支持你在浏览器里手动完成后继续。
- 配置项 `cloudflare.manualSolveSeconds` 用于给你留手动验证时间（默认示例是 90 秒）。
- 如果你已经提前在同一浏览器完成验证，可把 `cloudflare.manualSolveSeconds` 设小一些。

## 5. 如何抓选择器（最关键）

```bash
npm run codegen https://你的预约页面地址
```

在打开的浏览器里手动操作一次，把关键步骤对应的 Playwright selector 填到 `attemptSteps`。

建议优先：
- `button:has-text('立即预约')`
- `text=2026-03-20`
- `text=18:00`
- Tock 常用：`text=Book now`、`button:has-text('Continue')`、`button:has-text('Complete reservation')`

避免过于脆弱的 selector（例如很深的 `div:nth-child(...)`）。

## Step 类型

`attemptSteps` / `prepareSteps` / `login.steps` 支持：
- `goto`: 打开 URL
- `click`: 点击
- `fill`: 输入
- `press`: 按键
- `select`: 下拉选择
- `waitFor`: 等待元素（默认 visible）
- `wait`: 固定等待毫秒
- `screenshot`: 截图
- `evaluate`: 执行自定义 JS（高级用法）

模板变量：
- `{{date}}` -> `targetDate`
- `{{time}}` -> `targetTime`
- `{{partySize}}` -> `partySize`
- `{{attempt}}` -> 当前重试次数
- 以及 `variables` 中你自定义的字段

## 免责声明

- 请确认该网站允许自动化操作，遵守平台条款与当地法律。
- 如果页面有验证码/风控，本脚本不会自动绕过，建议人工介入。
