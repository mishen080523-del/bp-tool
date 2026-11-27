#!/usr/bin/env node
/**
 * scrape.js — 从 narutomobilehub.com 抓取火影手游数据（忍者/秘卷/通灵）并下载图片
 *
 * 目标站为 Astro SSR 静态渲染，所有数据直接内嵌在列表页 HTML 中，无需执行 JS。
 * 用法:
 *   node scripts/scrape.js                 # 抓数据 + 下载图片到 public/img/
 *   node scripts/scrape.js --no-images     # 只抓数据 JSON，不下载图片
 *   node scripts/scrape.js --limit 10      # 仅处理前 10 个忍者（调试用）
 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeNinjas } from './normalizeNinjas.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const IMG_DIR = path.join(ROOT, 'public', 'img');

const BASE = 'https://narutomobilehub.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
};

const args = process.argv.slice(2);
const NO_IMAGES = args.includes('--no-images');
const LIMIT = (() => {
  const i = args.indexOf('--limit');
  return i >= 0 ? parseInt(args[i + 1] ?? '0', 10) : 0;
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchHtml(url, tries = 3) {
  for (let t = 1; t <= tries; t++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (t === tries) throw new Error(`fetch ${url} failed: ${e.message}`);
      await sleep(1000 * t);
    }
  }
}

/* ---------------- 解析：忍者 ---------------- */
// 卡片结构:
//   <a class="ninja-card" href="/zh/ninja/{slug}/">
//     <span class="art"><img src="/img/{id}/headshot.webp"></span>
//     <span class="name">名称</span>
//     <span class="subtitle">形态名(可为空)</span>
//     稀有度: 普通形态 <img class="rank-badge" alt="评级 X">
//             稀有形态 <span class="rank-badge ... rare" aria-label="评级 X, 稀有">(内含 rank-x 字母图)
function parseNinjas(html) {
  const cardRe = /<a class="ninja-card[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs;
  const cards = [...html.matchAll(cardRe)];
  const ninjas = [];
  const seen = new Set();

  for (const [, href, inner] of cards) {
    const name = inner.match(/class="name"[^>]*>([^<]+)</)?.[1] ?? '';
    const outfit = inner.match(/class="subtitle"[^>]*>([^<]*)</)?.[1] ?? '';
    const avatarUrl = inner.match(/class="art"[^>]*>\s*<img[^>]*src="([^"]+)"/)?.[1] ?? '';
    const id = avatarUrl.match(/\/(\d+)\//)?.[1] ?? '';

    const alt = inner.match(/alt="评级 (\w)"/)?.[1];
    const aria = inner.match(/aria-label="评级 (\w)"/)?.[1];
    const letter = inner.match(/rank-([a-z])[^"]*\.webp/)?.[1];
    const rank = (alt ?? aria ?? letter?.toUpperCase() ?? null);

    const rare = /稀有/.test(inner);

    if (!name || !id || !rank || !avatarUrl) {
      console.warn(`[warn] 忍者卡片解析不完整，跳过: ${href} (name=${name}, id=${id}, rank=${rank})`);
      continue;
    }
    if (seen.has(id)) {
      console.warn(`[warn] 忍者图片 id 重复: ${id} (${name})`);
      continue;
    }
    seen.add(id);
    ninjas.push({
      id,
      name,
      outfit,
      rank,
      rare,
      avatar: `/img/ninjas/${id}.webp`, // 本地路径
      sourceUrl: BASE + avatarUrl,
    });
  }
  return ninjas;
}

/* ---------------- 解析：秘卷 / 通灵 ---------------- */
//   <a class="catalog-tile ..." href="/zh/scrolls/{n}/"> <img src="/img/spells/{id}.webp"> <span class="name">名</span>
//   <a class="catalog-tile ..." href="/zh/summons/{n}/">  <img src="/img/beasts/{id}/art.webp"> <span class="name">名</span>
function parseCatalog(html, kind) {
  const cardRe = /<a class="catalog-tile[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs;
  const imgRe = kind === 'scrolls' ? /\/img\/spells\/(\d+)\.webp/ : /\/img\/beasts\/(\d+)\/art\.webp/;
  const items = [];
  const seen = new Set();
  for (const [, href, inner] of [...html.matchAll(cardRe)]) {
    const imgMatch = inner.match(/<img[^>]*src="([^"]+)"/);
    const name = inner.match(/class="name"[^>]*>([^<]+)</)?.[1] ?? '';
    const id = imgMatch?.[1].match(imgRe)?.[1] ?? '';
    if (!name || !id) {
      console.warn(`[warn] ${kind} 卡片解析不完整，跳过: ${href}`);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({
      id,
      name,
      [kind === 'scrolls' ? 'icon' : 'art']: `/img/${kind}/${id}.webp`,
      sourceUrl: BASE + imgMatch[1],
    });
  }
  return items;
}

/* ---------------- 下载图片 ---------------- */
async function downloadImage(url, dest, retries = 3) {
  for (let t = 1; t <= retries; t++) {
    try {
      const res = await fetch(url, {
        headers: { ...HEADERS, Referer: `${BASE}/zh/ninja/` }, // 带 Referer 防防盗链
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
      return true;
    } catch (e) {
      if (t === retries) {
        console.warn(`[warn] 图片下载失败 ${url}: ${e.message}`);
        return false;
      }
      await sleep(1000 * t);
    }
  }
  return false;
}

async function downloadImages(items, dir) {
  mkdirSync(dir, { recursive: true });
  const target = items.map((it) => ({
    ...it,
    file: path.join(dir, `${it.id}.webp`),
  }));
  let done = 0, failed = 0;
  const CONCURRENCY = 8;
  const queue = [...target];
  async function worker() {
    while (queue.length) {
      const it = queue.shift();
      if (existsSync(it.file)) { done++; continue; }
      if (await downloadImage(it.sourceUrl, it.file)) done++;
      else failed++;
      if (done % 50 === 0) console.log(`  ...已下载 ${done}/${target.length}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length || 1) }, worker));
  console.log(`[img] ${path.basename(dir)}: 成功 ${done}, 失败 ${failed} / 共 ${target.length}`);
}

/* ---------------- 主流程 ---------------- */
function writeJson(name, payload) {
  mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, name);
  writeFileSync(file, JSON.stringify(payload, null, 2), 'utf-8');
  console.log(`[json] ${path.relative(ROOT, file)} (${payload.ninjas?.length ?? payload.scrolls?.length ?? payload.summons?.length ?? 0} 条)`);
}

async function main() {
  const scrapedAt = new Date().toISOString();

  console.log('[1/3] 抓取忍者列表 /zh/ninja/ ...');
  const ninjaHtml = await fetchHtml(`${BASE}/zh/ninja/`);
  let ninjas = parseNinjas(ninjaHtml);
  if (LIMIT) ninjas = ninjas.slice(0, LIMIT);
  console.log(`  解析到 ${ninjas.length} 个忍者`);

  // 应用唯一规则：精准删除黑名单皮肤名字眼，其余全部原样保留（不隐藏、不合并）
  const normalized = normalizeNinjas(ninjas);
  const s = normalized.stats;
  console.log(`  [BP规则] 保留 ${s.totalOut} | 删除黑名单皮肤 ${s.hiddenCount}`);
  ninjas = normalized.ninjas;

  console.log('[2/3] 抓取秘卷列表 /zh/scrolls/ ...');
  const scrollHtml = await fetchHtml(`${BASE}/zh/scrolls/`);
  const scrolls = parseCatalog(scrollHtml, 'scrolls');
  console.log(`  解析到 ${scrolls.length} 个秘卷`);

  console.log('[3/3] 抓取通灵列表 /zh/summons/ ...');
  const summonHtml = await fetchHtml(`${BASE}/zh/summons/`);
  const summons = parseCatalog(summonHtml, 'summons');
  console.log(`  解析到 ${summons.length} 个通灵`);

  writeJson('ninjas.json', { meta: { scrapedAt, source: `${BASE}/zh/ninja/` }, ninjas });
  writeJson('scrolls.json', { meta: { scrapedAt, source: `${BASE}/zh/scrolls/` }, scrolls });
  writeJson('summons.json', { meta: { scrapedAt, source: `${BASE}/zh/summons/` }, summons });

  if (!NO_IMAGES) {
    console.log('[img] 开始下载图片...');
    await downloadImages(ninjas, path.join(IMG_DIR, 'ninjas'));
    await downloadImages(scrolls, path.join(IMG_DIR, 'scrolls'));
    await downloadImages(summons, path.join(IMG_DIR, 'summons'));
  } else {
    console.log('[img] 跳过图片下载 (--no-images)');
  }
  console.log('完成 ✓');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
