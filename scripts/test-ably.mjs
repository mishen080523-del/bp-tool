#!/usr/bin/env node
/**
 * test-ably.mjs — Ably 双端联调（npm run test:ably）
 *
 * 打包 useAblyRoom 真实代码，派生 房主/客机 两个独立进程，走真实 Ably 服务
 * 验证：建房 → 加入 → 全量快照 → 双向动作同步 → undo 同步。
 * 需要 .env 中的 VITE_ABLY_KEY（未配置时跳过，不视为失败）。
 */
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ESBUILD = path.join(ROOT, 'node_modules', '.bin', 'esbuild');
const TMP = mkdtempSync(path.join(ROOT, '.ably-test-'));

/* 读取 .env 中的 Key */
function readKey() {
  try {
    const env = readFileSync(path.join(ROOT, '.env'), 'utf-8');
    const m = env.match(/^\s*VITE_ABLY_KEY="?([^"\n]+)"?\s*$/m);
    return m?.[1]?.trim() ?? '';
  } catch {
    return '';
  }
}

/** 派生一个 worker 进程，收集输出；onCode 在解析到房间码时触发 */
function spawnWorker(bundlePath, role, code, onCode) {
  const child = spawn('node', [bundlePath, role, code], { cwd: ROOT });
  let out = '';
  child.stdout.on('data', (d) => {
    const chunk = String(d);
    out += chunk;
    chunk.split('\n').filter(Boolean).forEach((line) => {
      process.stdout.write(`  ${role.padEnd(6)} | ${line}\n`);
      const m = line.match(/CODE=([A-Z2-9]{6})/);
      if (m && onCode) onCode(m[1]);
    });
  });
  child.stderr.on('data', (d) => process.stderr.write(`  ${role} err | ${d}`));
  const timer = setTimeout(() => {
    console.log(`  ${role} | 超时，强制结束`);
    child.kill('SIGKILL');
  }, 90000);
  return {
    child,
    done: new Promise((resolve) => child.on('exit', (codeNum) => {
      clearTimeout(timer);
      resolve({ code: codeNum, out });
    })),
  };
}

const key = readKey();
if (!key) {
  console.log('未检测到 .env 中的 VITE_ABLY_KEY，跳过 Ably 联调（不视为失败）。');
  rmSync(TMP, { recursive: true, force: true });
  process.exit(0);
}
console.log('检测到 VITE_ABLY_KEY ✓ 开始双端联调…\n');

const bundle = path.join(TMP, 'ably-itest.mjs');
execFileSync(
  ESBUILD,
  [
    'scripts/ably-itest.ts',
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--log-level=error',
    `--outfile=${bundle}`,
    '--external:@ably/pubsub-device',
    // 为 Node 环境注入 import.meta.env.VITE_ABLY_KEY
    `--define:import.meta.env=${JSON.stringify({ VITE_ABLY_KEY: key })}`,
  ],
  { cwd: ROOT, stdio: 'inherit' },
);

try {
  console.log('— 启动房主进程 —');
  let hostCode = '';
  const host = spawnWorker(bundle, 'host', '', (code) => {
    hostCode = code;
  });

  // 等待房主输出房间码（30s 超时）
  const t0 = Date.now();
  while (!hostCode && Date.now() - t0 < 30000) {
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!hostCode) {
    console.log('房主未在 30s 内生成房间码 ✗');
    host.child.kill('SIGKILL');
    process.exit(1);
  }

  console.log(`\n— 客机凭码 ${hostCode} 加入 —\n`);
  const client = spawnWorker(bundle, 'client', hostCode);

  const [hostRes, clientRes] = await Promise.all([host.done, client.done]);
  const hostOk = hostRes.out.includes('HOST_OK');
  const clientOk = clientRes.out.includes('CLIENT_OK');
  console.log(`\n房主: ${hostOk ? 'HOST_OK ✓' : '✗'} | 客机: ${clientOk ? 'CLIENT_OK ✓' : '✗'}`);
  process.exit(hostOk && clientOk ? 0 : 1);
} finally {
  rmSync(TMP, { recursive: true, force: true });
}
