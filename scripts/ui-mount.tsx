/**
 * UI 挂载回归测试入口（由 scripts/verify.mjs 打包后执行）。
 *
 * 在 jsdom 中真实挂载 <App/>（react-dom/client createRoot），
 * 复现并防止两类问题：
 *   1. useSyncExternalStore 无限循环（getSnapshot 返回新引用 → Maximum update depth exceeded 白屏）
 *   2. 挂载 / 交互过程中的运行时崩溃
 *
 * 另含 BP 规则回归：不同战斗形态（如 甲·秽土转生）必须是可独立 Ban/Pick 的
 * 独立卡片，候选池不得按名字折叠/隐藏。
 *
 * ⚠️ jsdom 全局必须在本文件「动态 import App」之前就绪，
 *    因为 historyStore 的 persist 中间件在模块初始化时会访问 localStorage。
 */
import { JSDOM } from 'jsdom';

/* ---------- 1. 准备 jsdom 环境 ---------- */
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.localStorage = dom.window.localStorage;
g.HTMLElement = dom.window.HTMLElement;
g.Node = dom.window.Node;
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16);
g.cancelAnimationFrame = (id: number) => clearTimeout(id);
g.IS_REACT_ACT_ENVIRONMENT = false;

/* 模拟数据接口（甲有两个独立形态：原皮 + 秽土转生） */
const MOCK_NINJAS = [
  { id: 'n1', name: '测试忍者甲', outfit: '', rank: 'S', rare: false, avatar: '/img/ninjas/n1.webp' },
  { id: 'n5', name: '测试忍者甲', outfit: '秽土转生', rank: 'S', rare: false, avatar: '/img/ninjas/n5.webp' },
  { id: 'n2', name: '测试忍者乙', outfit: '', rank: 'A', rare: false, avatar: '/img/ninjas/n2.webp' },
  { id: 'n3', name: '测试忍者丙', outfit: '', rank: 'B', rare: false, avatar: '/img/ninjas/n3.webp' },
  { id: 'n4', name: '测试忍者丁', outfit: '', rank: 'C', rare: false, avatar: '/img/ninjas/n4.webp' },
];
g.fetch = async () => ({
  ok: true,
  json: async () => ({ ninjas: MOCK_NINJAS, scrolls: [], summons: [] }),
});

/* ---------- 2. 动态导入（此时全局已就绪） ---------- */
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { default: App } = await import('../src/App');
const { useBpStore } = await import('../src/store/bpStore');

/* ---------- 3. 挂载并断言 ---------- */
const errors: string[] = [];
const origError = console.error;
console.error = (...args: unknown[]) => {
  errors.push(args.map(String).join(' '));
  origError(...args);
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bodyText = () => dom.window.document.body.textContent ?? '';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, label: string) => {
  if (cond) {
    pass++;
    console.log('  ✓', label);
  } else {
    fail++;
    console.log('  ✗', label);
  }
};

const rootEl = dom.window.document.getElementById('root')!;
try {
  createRoot(rootEl).render(React.createElement(App));
  await sleep(200); // 等待数据加载与重渲染（无限循环会在此抛错）

  ok(bodyText().includes('武斗赛 BP 助手'), '顶栏标题渲染');
  ok(bodyText().includes('禁用 Ban') && bodyText().includes('选择 Pick'), '蓝/红方面板渲染');
  ok(bodyText().includes('蓝方 禁用第 1/4 个忍者'), '初始轮到蓝方 Ban 第 1 步');
  ok(bodyText().includes('秽土转生'), '形态变体独立显示在候选池（不被折叠）');

  // 交互：蓝方 ban 一个忍者 → 横幅应切到红方
  useBpStore.getState().ban('blue', MOCK_NINJAS[0] as never);
  await sleep(100);
  ok(bodyText().includes('红方 禁用第 2/4 个忍者'), 'ban 后轮次推进到红方');
  ok(bodyText().includes('测试忍者甲'), '蓝方面板出现已 ban 忍者');

  // ⭐ BP 规则回归：同一角色的另一形态是独立单位，可被单独 Ban
  useBpStore.getState().ban('red', MOCK_NINJAS[1] as never);
  await sleep(100);
  ok(useBpStore.getState().journal.length === 2, '甲·秽土转生 作为独立单位可再 Ban（流水=2）');
  ok(bodyText().includes('红方 禁用第 3/4 个忍者'), '轮次推进到第 3 步');

  // 重复 ban 同一 id → 拒绝
  const len = useBpStore.getState().journal.length;
  useBpStore.getState().ban('red', MOCK_NINJAS[0] as never);
  await sleep(50);
  ok(useBpStore.getState().journal.length === len, '重复 ban 被拒绝（流水不变）');

  // undo ×2 → 回到蓝方第 1 步
  useBpStore.getState().undo();
  useBpStore.getState().undo();
  await sleep(100);
  ok(bodyText().includes('蓝方 禁用第 1/4 个忍者'), 'undo 后回到蓝方第 1 步');

  // 全程不应出现无限循环错误
  ok(!errors.some((e) => /Maximum update depth|getSnapshot should be cached/.test(e)), '无 useSyncExternalStore 无限循环');
} catch (e) {
  fail++;
  console.log('  ✗ 挂载/交互抛错:', (e as Error).message);
}

console.log(`\n[ui-mount] ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
