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
  /* ============ Part A: BP 状态机逻辑（BO3 大场规则） ============ */
  console.log('== Part A: BP 状态机逻辑（BO3 大场规则） ==');
  const bpBundle = path.join(TMP, 'bpLogic.mjs');
  bundle('src/store/bpLogic.ts', bpBundle);

  const logicTest = path.join(TMP, 'logic-test.mjs');
  writeFileSync(
    logicTest,
    `
import { deriveView, commitEntry, commitAltEntry, usedIdsFor, BAN_ORDER, PICK_ORDER, ALT_TOTAL, ALT_PER_SIDE, BAN_TOTAL, PICK_TOTAL } from ${JSON.stringify(bpBundle)};

const item = (kind, id) => ({ kind, id, name: id, sub: '', rank: kind === 'ninja' ? 'A' : null, rare: false, img: '/i.webp' });
const N = (id) => item('ninja', id);
const S = (id) => item('scroll', id);
const M = (id) => item('summon', id);
const E = (phase, side, it) => ({ phase, side, item: it });
const sideItems = (kind, blueIds, redIds) => ({ blue: blueIds.map((id) => item(kind, id)), red: redIds.map((id) => item(kind, id)) });
const UI0 = { isBlueReady: false, isRedReady: false, scrollsRevealed: false, summonsRevealed: false };

let pass = 0, fail = 0;
const eq = (got, want, label) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('  ✗', label, 'got=', got, 'want=', want));
};
const ok = (cond, label) => { cond ? pass++ : (fail++, console.log('  ✗', label)); };

// 完整打完第 1 局（ban→pick→scroll→summon），返回 journal 与 RoundRecord 快照
function playRound1() {
  let j = [];
  for (const [side, id] of [['blue','b1'],['red','b2'],['red','b3'],['blue','b4']]) j = commitEntry(j, [], 'ban', side, N(id));
  for (const [side, id] of [['blue','p1'],['red','p2'],['red','p3'],['blue','p4'],['blue','p5'],['red','p6']]) j = commitEntry(j, [], 'pick', side, N(id));
  for (const id of ['sb1','sb2','sb3']) j = commitAltEntry(j, [], 'scroll', 'blue', S(id));
  for (const id of ['sr1','sr2','sr3']) j = commitAltEntry(j, [], 'scroll', 'red', S(id));
  for (const id of ['mb1','mb2','mb3']) j = commitAltEntry(j, [], 'summon', 'blue', M(id));
  for (const id of ['mr1','mr2','mr3']) j = commitAltEntry(j, [], 'summon', 'red', M(id));
  const v = deriveView(j, []);
  return { j, round: { winner: 'blue', timestamp: 0, bans: v.bans, picks: v.picks, scrolls: v.scrolls, summons: v.summons } };
}

// 1. 初始状态（第 1 局，有 Ban）
let v = deriveView([], []);
eq(v.phase, 'ban', '初始 phase=ban');
eq(v.currentTurn, 'blue', '初始轮到蓝方');
eq(v.roundIndex, 0, '初始第 1 局');
ok(v.hasBan, '第 1 局有 Ban 阶段');

// 2. Ban 顺序：蓝→红→红→蓝（显式传入当前回合方 side）
let j = [];
for (const [i, id] of ['b1','b2','b3','b4'].entries()) {
  v = deriveView(j, []);
  eq(v.currentTurn, BAN_ORDER[i], 'ban 第' + (i+1) + '步=' + BAN_ORDER[i]);
  j = commitEntry(j, [], 'ban', BAN_ORDER[i], N(id));
}
v = deriveView(j, []);
eq(v.phase, 'pick', '4ban后进入pick');

// 3. Pick 顺序：蓝→红→红→蓝→蓝→红（显式传入当前回合方 side）
for (const [i, id] of ['p1','p2','p3','p4','p5','p6'].entries()) {
  v = deriveView(j, []);
  eq(v.currentTurn, PICK_ORDER[i], 'pick第' + (i+1) + '步=' + PICK_ORDER[i]);
  j = commitEntry(j, [], 'pick', PICK_ORDER[i], N(id));
}
v = deriveView(j, []);
eq(v.phase, 'scroll', '6pick后进入秘卷');

// 3b. 【绝对回合制回归】红方连选 2 个忍者：两步都必须进红方数组，
//     currentTurn 在红方选满该步规定数量前始终为 red，只有选满后才切 blue（绝不点一次切一次）
let jr = [];
for (const [side, id] of [['blue','b1'],['red','b2'],['red','b3'],['blue','b4']]) jr = commitEntry(jr, [], 'ban', side, N(id));
jr = commitEntry(jr, [], 'pick', 'blue', N('q1')); // 蓝方先选 1
eq(deriveView(jr, []).currentTurn, 'red', '回归：蓝选完 1 后 currentTurn=red');
jr = commitEntry(jr, [], 'pick', 'red', N('q2'));
eq(jr.filter((e) => e.phase === 'pick' && e.side === 'red').length, 1, '回归：红方第 1 个 pick 进红方');
eq(deriveView(jr, []).currentTurn, 'red', '回归：红方第 1 选后 currentTurn 仍=red（连选不切）');
jr = commitEntry(jr, [], 'pick', 'red', N('q3'));
eq(jr.filter((e) => e.phase === 'pick' && e.side === 'red').length, 2, '回归：红方第 2 个 pick 仍进红方（绝不串到蓝方）');
eq(deriveView(jr, []).currentTurn, 'blue', '回归：红方选满 2 个后 currentTurn 才切 blue');
ok(commitEntry(jr, [], 'pick', 'red', N('q4')) === null, '回归：红方已选满后不可再替红方 pick（当前已是蓝方回合）');

// 4-5. 秘卷/通灵盲选：双方各自独立选满 3 个，双方都 Ready 才公开并进入下一阶段
v = deriveView(j, [], UI0);
eq(v.phase, 'scroll', '6pick后进入秘卷');
eq(v.currentTurn, null, '盲选阶段无单一行动方');
for (const id of ['sb1','sb2','sb3']) j = commitAltEntry(j, [], 'scroll', 'blue', S(id));
for (const id of ['sr1','sr2','sr3']) j = commitAltEntry(j, [], 'scroll', 'red', S(id));
v = deriveView(j, [], UI0);
eq(v.phase, 'scroll', '双方各 3 秘卷但未就绪，仍停留秘卷阶段');
ok(!v.scrollsRevealed, '双方未就绪时 scrollsRevealed=false');
eq(deriveView(j, [], { ...UI0, isBlueReady: true }).phase, 'scroll', '蓝方单方就绪不进入下一阶段');
v = deriveView(j, [], { ...UI0, isBlueReady: true, isRedReady: true, scrollsRevealed: true });
eq(v.phase, 'summon', '双方秘卷就绪后进入通灵');
ok(v.scrollsRevealed, '双方就绪后 scrollsRevealed=true');

for (const id of ['mb1','mb2','mb3']) j = commitAltEntry(j, [], 'summon', 'blue', M(id));
for (const id of ['mr1','mr2','mr3']) j = commitAltEntry(j, [], 'summon', 'red', M(id));
v = deriveView(j, [], { ...UI0, scrollsRevealed: true });
eq(v.phase, 'summon', '双方各 3 通灵但未就绪，仍停留通灵阶段');
ok(!v.summonsRevealed, '双方未就绪时 summonsRevealed=false');
v = deriveView(j, [], { ...UI0, scrollsRevealed: true, isBlueReady: true, isRedReady: true, summonsRevealed: true });
eq(v.phase, 'done', '双方通灵就绪后 done');
ok(v.isDone, 'isDone=true');
ok(v.summonsRevealed, '双方就绪后 summonsRevealed=true');

// 6. 第 1 局去重 + 跨阶段 + 回合校验（逻辑A：非当前回合方不可操作）
ok(commitEntry([], [], 'ban', 'red', N('x')) === null, '蓝方回合红方不可 ban（回合校验，防串台）');
eq(commitEntry([], [], 'pick', 'blue', N('x')), null, 'ban阶段选忍者(pick)被拒绝');
let jb = commitEntry([], [], 'ban', 'blue', N('dup'));
ok(commitEntry(jb, [], 'ban', 'red', N('dup')) === null, '重复 ban 被拒绝');
ok(commitEntry(jb, [], 'pick', 'blue', N('dup')) === null, '已 ban 忍者不可 pick');

// 7. 打完第 1 局 → 第 2 局直接跳过 Ban，进入 Pick
const r1 = playRound1();
v = deriveView([], [r1.round]);
eq(v.roundIndex, 1, '第 2 局 roundIndex=1');
ok(!v.hasBan, '第 2 局无 Ban 阶段');
eq(v.phase, 'pick', '第 2 局直接进入 pick');
ok(commitEntry([], [r1.round], 'ban', 'blue', N('z')) === null, '第 2 局 ban 被拒绝');

// 8. 忍者池全局共用（跨小局）
ok(commitEntry([], [r1.round], 'pick', 'blue', N('b1')) === null, '第 2 局不可 pick 第 1 局已 ban 的 b1');
ok(commitEntry([], [r1.round], 'pick', 'blue', N('p1')) === null, '第 2 局不可 pick 第 1 局已选的 p1');
ok(commitEntry([], [r1.round], 'pick', 'blue', N('n1')) !== null, '第 2 局可 pick 全新忍者 n1');

// 9. 秘卷/通灵为个人独立池（自己不可复用，对方不受限）
let j2 = [];
for (const [side, id] of [['blue','n1'],['red','n2'],['red','n3'],['blue','n4'],['blue','n5'],['red','n6']]) j2 = commitEntry(j2, [r1.round], 'pick', side, N(id));
v = deriveView(j2, [r1.round], UI0);
eq(v.phase, 'scroll', '第 2 局 pick 完成后进入秘卷');
eq(v.currentTurn, null, '第 2 局秘卷无单一行动方');
ok(commitAltEntry(j2, [r1.round], 'scroll', 'blue', S('sb1')) === null, '蓝方不可复用自己第 1 局的 sb1');
ok(commitAltEntry(j2, [r1.round], 'scroll', 'blue', S('sr1')) !== null, '蓝方可用红方第 1 局选过的 sr1（独立池）');
j2 = commitAltEntry(j2, [r1.round], 'scroll', 'blue', S('sr1'));
ok(commitAltEntry(j2, [r1.round], 'scroll', 'red', S('sr1')) === null, '红方不可复用自己第 1 局的 sr1');
ok(commitAltEntry(j2, [r1.round], 'scroll', 'red', S('sb2')) !== null, '红方可用蓝方第 1 局选过的 sb2（独立池）');

// 10. 盲选：每方最多 3 个；公开条件 = 双方各 3 选完且双方都 Ready
let j2b = [];
for (const [side, id] of [['blue','b1'],['red','b2'],['red','b3'],['blue','b4']]) j2b = commitEntry(j2b, [], 'ban', side, N(id));
for (const [side, id] of [['blue','p1'],['red','p2'],['red','p3'],['blue','p4'],['blue','p5'],['red','p6']]) j2b = commitEntry(j2b, [], 'pick', side, N(id));
for (const id of ['s1','s2','s3']) j2b = commitAltEntry(j2b, [], 'scroll', 'blue', S(id));
ok(commitAltEntry(j2b, [], 'scroll', 'blue', S('s4')) === null, '蓝方秘卷最多选 3 个');
ok(deriveView(j2b, [], UI0).scrollsRevealed === false, '未就绪前 scrollsRevealed=false');
const vRevealed = deriveView(j2b, [], { ...UI0, isBlueReady: true, isRedReady: true, scrollsRevealed: true });
ok(vRevealed.scrollsRevealed, '双方就绪后 scrollsRevealed=true');

// 11. usedIdsFor：忍者走全局池，秘卷/通灵走各自池
const vv = deriveView([], [r1.round]);
ok(usedIdsFor(vv, 'pick', 'blue').has('b1'), 'pick 全局池含已 ban 忍者');
ok(!usedIdsFor(vv, 'scroll', 'blue').has('sr1'), '蓝方秘卷池不含红方已用 sr1');
ok(usedIdsFor(vv, 'scroll', 'red').has('sr1'), '红方秘卷池含自己已用 sr1');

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
