#!/usr/bin/env node
// pre-generate.mjs — 上线前批量预生成 TTS 音频到缓存（只生成缺失项）
//
// 用法示例：
//   node scripts/pre-generate.mjs --dry-run
//   node scripts/pre-generate.mjs --lang zh --voice female --limit 20
//   node scripts/pre-generate.mjs --data-root ../../data --concurrency 2
//
// 说明：
// - 复用与 /speak 相同的 normalize/cacheKey/provider/缓存写入逻辑，保证运行时命中。
// - 已存在缓存文件（cache.has）默认跳过，不重复调用 TTS。
// - 需要在环境变量或 services/tts-cache/.env 中配置讯飞凭据（dry-run 不需要）。
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectSpeakTexts } from '../src/collect-texts.mjs';
import { cacheKey, createCacheFromEnv } from '../src/cache.mjs';
import { synthesize } from '../src/providers/xfyun.mjs';

function loadDotEnv() {
  try {
    const p = new URL('../.env', import.meta.url);
    if (!existsSync(p)) return;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] == null) process.env[m[1]] = v;
    }
  } catch { /* ignore */ }
}

function parseArgs(argv) {
  const args = {
    dataRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../../../data'),
    langs: ['zh', 'en'],
    voices: ['female', 'male'],
    dryRun: false,
    limit: Infinity,
    concurrency: 2,
    force: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--force') args.force = true;
    else if (a === '--data-root') args.dataRoot = resolve(next());
    else if (a === '--lang') {
      const v = next();
      args.langs = v === 'all' ? ['zh', 'en'] : [v];
    } else if (a === '--voice') {
      const v = next();
      args.voices = v === 'all' ? ['female', 'male'] : [v];
    } else if (a === '--limit') args.limit = Number(next());
    else if (a === '--concurrency') args.concurrency = Math.max(1, Number(next()) || 1);
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`未知参数: ${a}`);
  }
  return args;
}

function printHelp() {
  console.log(`用法: node scripts/pre-generate.mjs [选项]
  --data-root <dir>    项目 data 目录（默认 ../../data）
  --lang <zh|en|all>   语言（默认 all）
  --voice <female|male|all> 音色（默认 all）
  --dry-run            只统计不调用 TTS
  --limit <n>          最多处理 n 条（调试用）
  --concurrency <n>    并发数（默认 2）
  --force              忽略已有缓存，强制重新生成
`);
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function runPreGenerate(opts = {}) {
  const env = opts.env || process.env;
  const cache = opts.cache || createCacheFromEnv(env);
  const synth = opts.synthesize || synthesize;
  const log = opts.log || console.log;
  const dataRoot = opts.dataRoot;
  const langs = opts.langs || ['zh', 'en'];
  const voices = opts.voices || ['female', 'male'];
  const dryRun = !!opts.dryRun;
  const force = !!opts.force;
  const limit = Number.isFinite(opts.limit) ? opts.limit : Infinity;
  const concurrency = Math.max(1, opts.concurrency || 2);

  const texts = await collectSpeakTexts(dataRoot, { langs });
  const tasks = [];
  for (const item of texts) {
    for (const voice of voices) {
      tasks.push({ ...item, voice });
    }
  }
  const limited = tasks.slice(0, limit);

  const summary = {
    texts: texts.length,
    tasks: limited.length,
    skippedExisting: 0,
    generated: 0,
    failed: 0,
    failures: [],
  };

  log(`[pre-generate] dataRoot=${dataRoot}`);
  log(`[pre-generate] texts=${texts.length} tasks=${limited.length} voices=${voices.join(',')} langs=${langs.join(',')} dryRun=${dryRun} force=${force}`);

  await mapLimit(limited, concurrency, async (task) => {
    const key = cacheKey(task.lang, task.voice, task.spokenText);
    const exists = !force && await cache.has(key);
    if (exists) {
      summary.skippedExisting++;
      return;
    }
    if (dryRun) {
      summary.generated++; // 统计“需要生成”的数量
      return;
    }
    try {
      const buf = await synth(task.spokenText, {
        lang: task.lang,
        voice: task.voice,
        appId: env.XFYUN_APP_ID,
        apiPassword: env.XFYUN_API_PASSWORD,
        apiKey: env.XFYUN_API_KEY,
        apiSecret: env.XFYUN_API_SECRET,
        endpoint: env.XFYUN_ENDPOINT,
        speed: env.XFYUN_SPEED != null ? Number(env.XFYUN_SPEED) : undefined,
      });
      if (!buf || buf.length < 64) throw new Error('合成结果为空');
      await cache.put(key, buf);
      summary.generated++;
      log(`[ok] ${task.lang}/${task.voice} ${task.spokenText}`);
    } catch (e) {
      summary.failed++;
      const msg = e?.message || String(e);
      summary.failures.push({ ...task, error: msg });
      log(`[fail] ${task.lang}/${task.voice} ${task.spokenText} :: ${msg}`);
    }
  });

  log(`[pre-generate] done texts=${summary.texts} tasks=${summary.tasks} skippedExisting=${summary.skippedExisting} generated=${summary.generated} failed=${summary.failed}`);
  return summary;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) { printHelp(); return; }
  loadDotEnv();
  const summary = await runPreGenerate({
    env: process.env,
    dataRoot: args.dataRoot,
    langs: args.langs,
    voices: args.voices,
    dryRun: args.dryRun,
    force: args.force,
    limit: args.limit,
    concurrency: args.concurrency,
  });
  if (summary.failed > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error('[pre-generate] fatal:', e?.message || e);
    process.exit(1);
  });
}
