#!/usr/bin/env node
/**
 * verify.mjs — 一键回归验证（npm run verify）
 *
 * Part A: BP 状态机逻辑断言（打包 bpStore 后在 Node 中运行）
 * Part B: UI 挂载测试（jsdom + createRoot 真实渲染 App，防无限循环/白屏回归）
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ESBUILD = path.join(ROOT, 'node_modules', '.bin', 'esbuild');
// 临时目录放在项目内：node 需从项目 node_modules 解析 external 的 react/jsdom
const TMP = mkdtempSync(path.join(ROOT, '.verify-'));

function bundle(entry, outfile, extra = []) {
  execFileSync(
    ESBUILD,
    [entry, '--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${outfile}`, ...extra],
    { cwd: ROOT, stdio: 'inherit' },
  );
}

try {
  /* ============ Part A: 状态机逻辑 ============ */
  console.log('== Part A: BP 状态机逻辑 ==');
  const bpBundle = path.join(TMP, 'bpStore.mjs');
  bundle('src/store/bpStore.ts', bpBundle);

  const logicTest = path.join(TMP, 'logic-test.mjs');
  writeFileSync(
    logicTest,
    `
import { useBpStore, deriveView } from ${JSON.stringify(bpBundle)};

const N = (id) => ({ id, name: '忍者' + id, outfit: '', rank: 'A', rare: false, avatar: '/img/ninjas/' + id + '.webp' });
const S = (id) => ({ id, name: '秘卷' + id, icon: '/img/scrolls/' + id + '.webp' });
const M = (id) => ({ id, name: '通灵' + id, art: '/img/summons/' + id + '.webp' });

let pass = 0, fail = 0;
const eq = (got, want, label) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('  ✗', label, 'got=', got, 'want=', want));
};
const ok = (cond, label) => { cond ? pass++ : (fail++, console.log('  ✗', label)); };
const st = () => useBpStore.getState();
st().reset();

// 1. 初始状态
let v = deriveView(st().journal);
eq(v.phase, 'ban', '初始 phase=ban');
eq(v.currentSide, 'blue', '初始轮到蓝方');

// 2. Ban 顺序：蓝→红→红→蓝
st().ban(N('b1')); v = deriveView(st().journal); eq(v.currentSide, 'red', '第1ban后红方');
st().ban(N('b2')); v = deriveView(st().journal); eq(v.currentSide, 'red', '第2ban后红方');
st().ban(N('b3')); v = deriveView(st().journal); eq(v.currentSide, 'blue', '第3ban后蓝方');
st().ban(N('b4')); v = deriveView(st().journal); eq(v.phase, 'pick', '4ban后进入pick');

// 3. Pick 顺序：蓝→红→红→蓝→蓝→红
const expectPick = ['blue','red','red','blue','blue','red'];
for (let i = 0; i < 6; i++) {
  eq(v.currentSide, expectPick[i], 'pick第' + (i+1) + '步= ' + expectPick[i]);
  st().pick(N('p'+(i+1))); v = deriveView(st().journal);
}
eq(v.phase, 'scroll', '6pick后进入秘卷');

// 4-5. 秘卷/通灵蓝红交替各3 → done
const expectAlt = ['blue','red','blue','red','blue','red'];
for (let i = 0; i < 6; i++) { eq(v.currentSide, expectAlt[i], '秘卷第'+(i+1)+'步'); st().selectScroll(S('s'+(i+1))); v = deriveView(st().journal); }
eq(v.phase, 'summon', '6秘卷后进入通灵');
for (let i = 0; i < 6; i++) st().selectSummon(M('m'+(i+1)));
v = deriveView(st().journal); eq(v.phase, 'done', '通灵选完后 done'); ok(v.isDone, 'isDone=true');

// 6. 去重
st().reset(); st().ban(N('dup1'));
const len1 = st().journal.length;
st().ban(N('dup1')); eq(st().journal.length, len1, '重复ban被拒绝');
st().pick(N('dup1')); eq(st().journal.length, len1, '已ban忍者不可pick');

// 7. 跨阶段
st().reset(); st().selectScroll(S('early'));
eq(st().journal.length, 0, 'ban阶段选秘卷被拒绝');

// 8. undo
st().reset();
for (let i = 0; i < 4; i++) st().ban(N('x'+(i+1)));
st().pick(N('y1')); st().undo();
v = deriveView(st().journal);
eq(v.phase, 'pick', 'undo回到pick'); eq(v.currentSide, 'blue', 'undo后蓝方第1步');

// 9. 蓝红分配
st().reset();
for (let i = 0; i < 4; i++) st().ban(N('c'+(i+1)));
v = deriveView(st().journal);
eq([v.bans.blue.length, v.bans.red.length], [2, 2], 'ban 蓝2红2');

// 10. ⭐ getSnapshot 引用稳定性（useSyncExternalStore 防无限循环的核心）
const j = st().journal;
ok(deriveView(j) === deriveView(j), '同 journal 引用 → deriveView 返回同一引用');
const before = deriveView(j);
st().pick(N('z1')); // 当前处于 pick 阶段，此动作会真实改变流水
ok(deriveView(st().journal) !== before, 'journal 变化后 → 新引用');
st().undo();
ok(deriveView(st().journal) === deriveView(st().journal), 'undo 后再次稳定');

console.log('  [logic] ' + pass + ' 通过, ' + fail + ' 失败');
process.exitCode = fail ? 1 : 0;
`,
  );
  execFileSync('node', [logicTest], { stdio: 'inherit' });

  /* ============ Part A2: 忍者数据规则（唯一规则：黑名单皮肤名精准删除，其余全部保留） ============ */
  console.log('\\n== Part A2: 忍者数据规则（黑名单精准删除，禁止合并/隐藏） ==');
  const normBundle = path.join(TMP, 'normalize.mjs');
  bundle('scripts/normalizeNinjas.mjs', normBundle);

  const dataTest = path.join(TMP, 'data-test.mjs');
  writeFileSync(
    dataTest,
    `
import { readFileSync } from 'node:fs';
import { normalizeNinjas, isBlacklisted, SKIN_BLACKLIST } from ${JSON.stringify(normBundle)};
const ninjas = JSON.parse(readFileSync(${JSON.stringify(path.join(ROOT, 'public', 'data', 'ninjas.json'))}, 'utf-8')).ninjas;
let pass = 0, fail = 0;
const ok = (cond, label) => { cond ? pass++ : (fail++, console.log('  ✗', label)); };
const has = (name, outfit) => ninjas.some((n) => n.name === name && n.outfit === outfit);

/* --- 黑名单皮肤名：全部精准删除（name 或 outfit 含字眼即删） --- */
for (const b of SKIN_BLACKLIST) {
  ok(!ninjas.some((n) => n.name.includes(b) || n.outfit.includes(b)), '黑名单字眼已删除: ' + b);
}

/* --- 除黑名单外全部原样恢复：不准隐藏、不准合并 --- */
const RESTORED = [
  ['宇智波鼬', '新春限定'], ['黑土', '新春限定'], ['漩涡鸣人', '新春限定'],
  ['宇智波带土', '漂泊浪客'], ['佩恩·六道', '漂泊浪客'],
  ['帕库拉', '元气夏日'], ['旗木卡卡西', '元气夏日'],
  ['千手柱间', '侠隐江湖'], ['波风水门', '侠隐江湖'], ['大野木', '侠隐江湖'], ['纲手', '侠隐江湖'],
  ['佩恩', '百战'], ['宇智波鼬', '百战'], ['神秘面具男', '百战'], ['波风水门', '百战'], ['大蛇丸', '百战'],
  ['自来也', '蜀面豪杰'], ['猿飞阿斯玛', '桀骜之刃'], ['迈特凯', '钢铁之躯'], ['干柿鬼鲛', '狂野鲛鲨'],
  ['漩涡鸣人 宇智波佐助', '宿命连结'],
  ['黑土', '四代目土影'], ['佩恩', '天道'], ['自来也', '舞之豪杰'], ['春野樱', '百豪'],
  ['日向花火', '武当宗师'], ['小南', '神驹佑将'], ['日向雏田', '八极宗师'],
];
for (const [name, outfit] of RESTORED) ok(has(name, outfit), '原样保留: ' + name + '「' + outfit + '」');
ok(has('千手柱间', '秽土转生'), '原样保留: 千手柱间【秽土转生】');
ok(has('漩涡鸣人', '仙人模式'), '原样保留: 漩涡鸣人【仙人模式】');
ok(has('长门', '青年') || has('长门', '秽土转生'), '原样保留: 长门形态');
ok(!ninjas.some((n) => Array.isArray(n.skins)), '无任何合并（不存在 skins 数组）');

/* --- 结构完整性 --- */
ok(ninjas.length === 473, '归一化后忍者总数 473（497 − 24 张黑名单皮肤）');
ok(new Set(ninjas.map((n) => n.id)).size === 473, '473 个 id 全部唯一（独立 BP 单位）');

/* --- 归一化幂等：再跑一遍不应产生任何变化 --- */
const again = normalizeNinjas(ninjas);
ok(again.stats.hiddenCount === 0, 'normalize 幂等（二次运行无删除）');
ok(again.ninjas.length === ninjas.length, 'normalize 幂等（条目数不变）');

/* --- 归一化器逻辑（合成数据） --- */
const FIX = [
  { id: 'a', name: '旗木卡卡西', outfit: '炽浪逸影', rank: 'A', rare: false, avatar: '/a.webp' },
  { id: 'b', name: '日向雏田', outfit: '新春限定', rank: 'B', rare: false, avatar: '/b.webp' },
  { id: 'c', name: '千手柱间', outfit: '侠隐江湖', rank: 'A', rare: false, avatar: '/c.webp' },
  { id: 'd', name: '佩恩', outfit: '百战', rank: 'S', rare: false, avatar: '/d.webp' },
  { id: 'e', name: '宇智波鼬', outfit: '', rank: 'A', rare: false, avatar: '/e.webp' },
];
const r = normalizeNinjas(FIX);
ok(r.ninjas.length === 4, '合成: 仅炽浪逸影被删，其余 4 张原样保留');
ok(r.ninjas.every((n) => n.id !== 'a'), '合成: 黑名单皮肤卡被删除');
ok(r.ninjas.map((n) => n.id).join(',') === 'b,c,d,e', '合成: 保留条目顺序不变');
ok(isBlacklisted({ name: '旗木卡卡西', outfit: '炽浪逸影' }) && !isBlacklisted({ name: '千手柱间', outfit: '侠隐江湖' }) && !isBlacklisted({ name: '日向雏田', outfit: '新春限定' }), '合成: isBlacklisted 判定正确（新春/侠隐不在黑名单）');
ok(SKIN_BLACKLIST.length === 43, '黑名单共 43 个皮肤名字眼');

console.log('  [data] ' + pass + ' 通过, ' + fail + ' 失败');
process.exitCode = fail ? 1 : 0;
`,
  );
  execFileSync('node', [dataTest], { stdio: 'inherit' });

  /* ============ Part B: UI 挂载 ============ */
  console.log('\\n== Part B: UI 挂载（jsdom） ==');
  const uiBundle = path.join(TMP, 'ui-mount.mjs');
  bundle(
    'scripts/ui-mount.tsx',
    uiBundle,
    ['--jsx=automatic', '--external:jsdom', '--external:react', '--external:react-dom', '--external:react-dom/client', '--external:@ably/pubsub-device'],
  );
  execFileSync('node', [uiBundle], { stdio: 'inherit' });

  /* ============ Part C: Ably 房间纯函数 ============ */
  console.log('\\n== Part C: 线上房间纯函数 ==');
  const ablyBundle = path.join(TMP, 'ablyRoom.mjs');
  bundle('src/hooks/useAblyRoom.ts', ablyBundle, ['--external:@ably/pubsub-device']);

  const ablyTest = path.join(TMP, 'ably-test.mjs');
  writeFileSync(
    ablyTest,
    `
import { generateRoomCode, normalizeRoomCode, diffJournal } from ${JSON.stringify(ablyBundle)};

let pass = 0, fail = 0;
const ok = (cond, label) => { cond ? pass++ : (fail++, console.log('  ✗', label)); };

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
for (let i = 0; i < 200; i++) {
  const code = generateRoomCode();
  if (code.length !== 6 || [...code].some((c) => !ALPHABET.includes(c))) { fail++; console.log('  ✗ 非法房间码:', code); break; }
}
ok(true, 'generateRoomCode 生成 200 个合法 6 位码');

ok(normalizeRoomCode('ab12cd') === 'AB2CD', 'normalizeRoomCode 过滤非法字符（1 被剔除）');
ok(normalizeRoomCode(' a b 3 4 5 6 7 8 ') === 'AB3456', 'normalizeRoomCode 去空格+截断 6 位');
ok(normalizeRoomCode('  kk  ') === 'KK', 'normalizeRoomCode 输出纯大写');

const E = (id) => ({ phase: 'ban', side: 'blue', item: { kind: 'ninja', id, name: id, sub: '', rank: 'A', rare: false, img: '/i.webp' } });
const j = [E('a'), E('b')];
ok(diffJournal(j, [...j, E('c')])?.type === 'entry', 'diffJournal +1 → entry');
ok(diffJournal([...j, E('c')], j)?.type === 'undo', 'diffJournal -1 → undo');
ok(diffJournal(j, [])?.type === 'reset', 'diffJournal 清空 → reset');
ok(diffJournal(j, j) === null, 'diffJournal 无变化 → null');

console.log('  [ably] ' + pass + ' 通过, ' + fail + ' 失败');
process.exitCode = fail ? 1 : 0;
`,
  );
  execFileSync('node', [ablyTest], { stdio: 'inherit' });

  console.log('\\n全部验证通过 ✓');
} catch (e) {
  console.error('\\n验证失败:', e.message ?? e);
  process.exit(1);
} finally {
  rmSync(TMP, { recursive: true, force: true });
}
