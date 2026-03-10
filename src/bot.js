import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const DEFAULT_CONFIG_PATH = 'config.json';

function nowIso() {
  return new Date().toISOString();
}

function log(message) {
  console.log(`[${nowIso()}] ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function replaceTemplate(value, vars) {
  if (typeof value !== 'string') return value;
  return value.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => {
    if (!(key in vars)) {
      throw new Error(`Missing template variable: ${key}`);
    }
    return String(vars[key]);
  });
}

function resolveEnvString(value) {
  if (typeof value !== 'string') return value;
  if (!value.startsWith('$')) return value;

  const envName = value.slice(1);
  if (!envName) return value;
  const envValue = process.env[envName];
  if (envValue === undefined) {
    throw new Error(`Environment variable not found: ${envName}`);
  }
  return envValue;
}

function deepResolveEnv(input) {
  if (Array.isArray(input)) {
    return input.map(deepResolveEnv);
  }
  if (input && typeof input === 'object') {
    const output = {};
    for (const [k, v] of Object.entries(input)) {
      output[k] = deepResolveEnv(v);
    }
    return output;
  }
  return resolveEnvString(input);
}

function readConfig(configPath) {
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `Config file not found: ${configPath}. Copy config.example.json to config.json and edit it first.`
    );
  }

  const raw = fs.readFileSync(configPath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${configPath}: ${error.message}`);
  }

  const config = deepResolveEnv(parsed);

  if (!config.bookingUrl) {
    throw new Error('Missing required field: bookingUrl');
  }
  if (!Array.isArray(config.attemptSteps) || config.attemptSteps.length === 0) {
    throw new Error('Missing required field: attemptSteps (non-empty array)');
  }

  return config;
}

function buildVariables(config, attemptNo) {
  const dates =
    Array.isArray(config.targetDates) && config.targetDates.length > 0
      ? config.targetDates
      : [config.targetDate ?? ''];
  const times =
    Array.isArray(config.targetTimes) && config.targetTimes.length > 0
      ? config.targetTimes
      : [config.targetTime ?? ''];

  const safeAttempt = Math.max(1, Number(attemptNo || 1));
  const timeLen = Math.max(1, times.length);
  const comboIndex = safeAttempt - 1;
  const date = dates[Math.floor(comboIndex / timeLen) % Math.max(1, dates.length)] ?? '';
  const time = times[comboIndex % timeLen] ?? '';

  return {
    date,
    time,
    partySize: String(config.partySize ?? ''),
    attempt: String(safeAttempt),
    ...config.variables,
  };
}

async function isCloudflareChallenge(page, config) {
  const title = await page.title();
  const titleRules = config.cloudflare?.challengeTitleIncludes ?? ['Just a moment', '请稍候'];
  if (titleRules.some((text) => title.includes(text))) {
    return true;
  }

  const body = await page.locator('body').innerText().catch(() => '');
  const textRules = config.cloudflare?.challengeTextIncludes ?? [
    'security check',
    '执行安全验证',
    'verify you are human',
  ];
  return textRules.some((text) => body.includes(text));
}

async function handleCloudflareIfNeeded(page, config) {
  const blocked = await isCloudflareChallenge(page, config);
  if (!blocked) return;

  const manualSeconds = Number(config.cloudflare?.manualSolveSeconds ?? 45);
  if (!Number.isFinite(manualSeconds) || manualSeconds < 0) {
    throw new Error('cloudflare.manualSolveSeconds must be >= 0');
  }

  if (manualSeconds > 0) {
    log(
      `Cloudflare challenge detected. Please solve it manually in the opened browser within ${manualSeconds}s...`
    );
    await sleep(manualSeconds * 1000);
  }

  const stillBlocked = await isCloudflareChallenge(page, config);
  if (stillBlocked) {
    throw new Error(
      'Still blocked by Cloudflare challenge after manual wait. Increase cloudflare.manualSolveSeconds or pre-open the page manually.'
    );
  }
}

async function runStep(page, step, vars) {
  const type = step.type;

  if (!type) {
    throw new Error('Each step must have a type');
  }

  const timeoutMs = step.timeoutMs ?? 10_000;

  switch (type) {
    case 'goto': {
      const url = replaceTemplate(step.url, vars);
      if (!url) throw new Error('goto step requires url');
      await page.goto(url, { waitUntil: step.waitUntil ?? 'domcontentloaded', timeout: timeoutMs });
      return;
    }
    case 'click': {
      const selectorCandidates = Array.isArray(step.selectors)
        ? step.selectors.map((item) => replaceTemplate(item, vars)).filter(Boolean)
        : [];
      const singleSelector = replaceTemplate(step.selector, vars);
      if (singleSelector) selectorCandidates.unshift(singleSelector);

      if (selectorCandidates.length === 0) {
        throw new Error('click step requires selector or selectors');
      }

      let clicked = false;
      let lastError = null;
      for (const selector of selectorCandidates) {
        try {
          await page.locator(selector).first().click({ timeout: timeoutMs, force: Boolean(step.force) });
          clicked = true;
          break;
        } catch (error) {
          lastError = error;
        }
      }

      if (!clicked) {
        throw new Error(`click step failed for all selectors: ${selectorCandidates.join(' | ')}; last error: ${lastError?.message}`);
      }
      return;
    }
    case 'fill': {
      const selector = replaceTemplate(step.selector, vars);
      const value = replaceTemplate(step.value, vars);
      if (!selector) throw new Error('fill step requires selector');
      await page.locator(selector).first().fill(value ?? '', { timeout: timeoutMs });
      return;
    }
    case 'press': {
      const selector = replaceTemplate(step.selector, vars);
      const key = replaceTemplate(step.key, vars);
      if (!selector || !key) throw new Error('press step requires selector and key');
      await page.locator(selector).first().press(key, { timeout: timeoutMs });
      return;
    }
    case 'select': {
      const selector = replaceTemplate(step.selector, vars);
      const value = replaceTemplate(step.value, vars);
      if (!selector || value === undefined) throw new Error('select step requires selector and value');
      await page.locator(selector).first().selectOption({ value }, { timeout: timeoutMs });
      return;
    }
    case 'waitFor': {
      const selector = replaceTemplate(step.selector, vars);
      if (!selector) throw new Error('waitFor step requires selector');
      await page.locator(selector).first().waitFor({
        state: step.state ?? 'visible',
        timeout: timeoutMs,
      });
      return;
    }
    case 'wait': {
      const ms = Number(step.ms ?? 0);
      if (!Number.isFinite(ms) || ms < 0) throw new Error('wait step requires valid ms >= 0');
      await sleep(ms);
      return;
    }
    case 'screenshot': {
      const file = replaceTemplate(step.path, vars) ?? `attempt-${vars.attempt}.png`;
      await page.screenshot({ path: file, fullPage: Boolean(step.fullPage) });
      log(`Screenshot saved: ${file}`);
      return;
    }
    case 'evaluate': {
      if (!step.expression || typeof step.expression !== 'string') {
        throw new Error('evaluate step requires string expression');
      }
      // eslint-disable-next-line no-new-func
      const fn = new Function('page', 'vars', step.expression);
      await fn(page, vars);
      return;
    }
    default:
      throw new Error(`Unsupported step type: ${type}`);
  }
}

async function runSteps(page, steps, vars, stageName) {
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    log(`${stageName}: step ${i + 1}/${steps.length} (${step.type})`);
    await runStep(page, step, vars);
  }
}

async function matchAnySelector(page, selectors, timeoutMs = 1_500) {
  for (const selector of selectors ?? []) {
    try {
      await page.locator(selector).first().waitFor({ state: 'visible', timeout: timeoutMs });
      return selector;
    } catch {
      // continue
    }
  }
  return null;
}

async function detectSuccess(page, successConfig) {
  if (!successConfig) return false;

  if (successConfig.urlIncludes) {
    const value = Array.isArray(successConfig.urlIncludes)
      ? successConfig.urlIncludes
      : [successConfig.urlIncludes];
    if (value.some((item) => page.url().includes(item))) {
      return true;
    }
  }

  if (successConfig.anySelectors?.length) {
    const matched = await matchAnySelector(page, successConfig.anySelectors, successConfig.timeoutMs ?? 1_500);
    if (matched) {
      log(`Success selector matched: ${matched}`);
      return true;
    }
  }

  if (successConfig.anyTexts?.length) {
    for (const text of successConfig.anyTexts) {
      try {
        await page.getByText(text, { exact: false }).first().waitFor({
          state: 'visible',
          timeout: successConfig.timeoutMs ?? 1_500,
        });
        log(`Success text matched: ${text}`);
        return true;
      } catch {
        // continue
      }
    }
  }

  return false;
}

async function detectFailure(page, failureConfig) {
  if (!failureConfig) return false;

  if (failureConfig.anySelectors?.length) {
    const matched = await matchAnySelector(page, failureConfig.anySelectors, failureConfig.timeoutMs ?? 600);
    if (matched) {
      log(`Failure selector matched: ${matched}`);
      return true;
    }
  }

  if (failureConfig.anyTexts?.length) {
    for (const text of failureConfig.anyTexts) {
      try {
        await page.getByText(text, { exact: false }).first().waitFor({
          state: 'visible',
          timeout: failureConfig.timeoutMs ?? 600,
        });
        log(`Failure text matched: ${text}`);
        return true;
      } catch {
        // continue
      }
    }
  }

  return false;
}

async function sendWebhook(config, message, extra = {}) {
  const url = config?.notifications?.webhookUrl;
  if (!url) return;

  const payload = {
    text: message,
    message,
    timestamp: nowIso(),
    ...extra,
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      log(`Webhook notify failed: ${response.status} ${response.statusText}`);
    }
  } catch (error) {
    log(`Webhook notify error: ${error.message}`);
  }
}

async function maybeWaitForOpen(config) {
  if (!config.openAt) return;

  const openAtTs = Date.parse(config.openAt);
  if (Number.isNaN(openAtTs)) {
    throw new Error(`Invalid openAt datetime: ${config.openAt}`);
  }

  const warmupMs = config.warmupMs ?? 10_000;
  const wakeupTs = openAtTs - warmupMs;
  const nowTs = Date.now();

  if (nowTs < wakeupTs) {
    const waitMs = wakeupTs - nowTs;
    log(`Waiting ${Math.ceil(waitMs / 1000)}s until warmup window before openAt...`);
    await sleep(waitMs);
  }

  const nowTs2 = Date.now();
  if (nowTs2 < openAtTs) {
    const waitMs = openAtTs - nowTs2;
    log(`Warmup reached. Waiting ${Math.ceil(waitMs / 1000)}s until openAt ${config.openAt}`);
    await sleep(waitMs);
  }
}

async function runLogin(page, config) {
  const login = config.login;
  if (!login?.enabled) return;

  log('Running login steps...');
  const vars = buildVariables(config, 0);
  if (Array.isArray(login.steps) && login.steps.length > 0) {
    await runSteps(page, login.steps, vars, 'login');
  }

  if (login.success?.anySelectors?.length) {
    const ok = await detectSuccess(page, login.success);
    if (!ok) {
      throw new Error('Login finished, but login.success did not match');
    }
  }
}

async function runAttempt(page, config, attemptNo) {
  const vars = buildVariables(config, attemptNo);

  if (config.reloadEachAttempt !== false) {
    await page.goto(config.bookingUrl, {
      waitUntil: config.waitUntil ?? 'domcontentloaded',
      timeout: config.navigationTimeoutMs ?? 20_000,
    });
    await handleCloudflareIfNeeded(page, config);
  }

  if (Array.isArray(config.beforeAttemptSteps) && config.beforeAttemptSteps.length > 0) {
    await runSteps(page, config.beforeAttemptSteps, vars, 'beforeAttempt');
  }

  await runSteps(page, config.attemptSteps, vars, 'attempt');

  const ok = await detectSuccess(page, config.success);
  if (ok) {
    return { success: true, reason: 'success-detected' };
  }

  const failed = await detectFailure(page, config.failure);
  if (failed) {
    return { success: false, reason: 'failure-detected' };
  }

  return { success: false, reason: 'unknown' };
}

async function main() {
  const configPath = path.resolve(process.cwd(), process.env.BOT_CONFIG ?? DEFAULT_CONFIG_PATH);
  const config = readConfig(configPath);

  log(`Using config: ${configPath}`);
  const browser = await chromium.launch({
    headless: config.headless ?? false,
    slowMo: config.slowMoMs ?? 0,
  });

  const context = await browser.newContext({
    timezoneId: config.timezone || undefined,
    locale: config.locale || undefined,
    viewport: config.viewport || { width: 1400, height: 900 },
  });
  const page = await context.newPage();

  let successAttempt = null;

  try {
    await page.goto(config.bookingUrl, {
      waitUntil: config.waitUntil ?? 'domcontentloaded',
      timeout: config.navigationTimeoutMs ?? 20_000,
    });
    await handleCloudflareIfNeeded(page, config);

    if (Array.isArray(config.prepareSteps) && config.prepareSteps.length > 0) {
      await runSteps(page, config.prepareSteps, buildVariables(config, 0), 'prepare');
    }

    await runLogin(page, config);
    await maybeWaitForOpen(config);

    const maxAttempts = config.retry?.maxAttempts ?? 120;
    const intervalMs = config.retry?.intervalMs ?? 2_000;
    const jitterMs = config.retry?.jitterMs ?? 500;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      log(`Attempt ${attempt}/${maxAttempts}...`);
      await sendWebhook(config, `fuhuihua bot attempt ${attempt}/${maxAttempts}`);

      try {
        const result = await runAttempt(page, config, attempt);
        if (result.success) {
          successAttempt = attempt;
          log(`Reservation success on attempt ${attempt}`);
          const successShot = config.success?.screenshotPath ?? `success-${Date.now()}.png`;
          await page.screenshot({ path: replaceTemplate(successShot, buildVariables(config, attempt)), fullPage: true });
          await sendWebhook(config, `Reservation success on attempt ${attempt}`, {
            status: 'success',
            attempt,
            url: page.url(),
          });
          break;
        }

        log(`Attempt ${attempt} result: ${result.reason}`);
      } catch (error) {
        log(`Attempt ${attempt} error: ${error.message}`);
      }

      const wait = intervalMs + randomInt(0, Math.max(0, jitterMs));
      log(`Sleeping ${wait}ms before next attempt`);
      await sleep(wait);
    }

    if (!successAttempt) {
      await sendWebhook(config, 'Reservation bot finished without success', { status: 'not_booked' });
      throw new Error('All attempts finished without success');
    }

    log('Done. Reservation appears successful.');
  } finally {
    if (config.keepBrowserOpenAfterRun) {
      log('keepBrowserOpenAfterRun=true, browser left open. Press Ctrl+C to exit.');
      // keep process alive until manually stopped
      // eslint-disable-next-line no-constant-condition
      while (true) {
        await sleep(60_000);
      }
    }

    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(`[${nowIso()}] Fatal: ${error.message}`);
  process.exitCode = 1;
});
