/**
 * 可选模块懒加载边界。
 * 首屏只需要核心状态机；皮肤、对话与数学在空闲或真正进入对应玩法时才拉取，
 * Vite 会为每个 import() 生成独立 chunk。模块仍通过 App.register 自注册，
 * 因此旧运行时 App.get('math') / App.get('dialogue') 契约保持不变。
 */
type LazyPromise = Promise<void> | undefined;

export interface LazyModules {
  ensureSkins(): Promise<void>;
  ensureMath(): Promise<void>;
  ensureDialogue(): Promise<void>;
  preloadIdle(): void;
}

export function createLazyModules(): LazyModules {
  let skins: LazyPromise;
  let math: LazyPromise;
  let dialogue: LazyPromise;

  const ensureSkins = () => (skins ||= import('../../js/skin-packages.js')
    .then(mod => (mod.loadSkinPackages ? mod.loadSkinPackages() : undefined))
    .then(() => {}));

  // 这些模块是 IIFE 自注册：import() 只把 factory 放进 App.register，
  // 必须再 App.get(name) 触发一次实例化，工厂末尾的反向注册（如
  // registerDialogueResolver）才会执行。仅 import 不实例化会导致
  // 「进入对话后解析不到 resolver、talk-panel 不渲染」。
  // 用字面量模块名调用（而非 App.get(variable)），便于 check-deps 的 AST 静态分析。
  const instantiateMath = () => {
    const App = (globalThis as any).App;
    if (App && typeof App.get === 'function') App.get('math');
  };
  const instantiateDialogue = () => {
    const App = (globalThis as any).App;
    if (App && typeof App.get === 'function') App.get('dialogue');
  };

  const ensureMath = () => (math ||= import('../../js/math-gen.js')
    .then(() => import('../../js/math.js'))
    .then(instantiateMath));

  const ensureDialogue = () => (dialogue ||= import('../../js/dialogue.js')
    .then(instantiateDialogue));

  const preloadIdle = () => {
    const run = () => {
      void ensureSkins();
      void ensureMath();
      void ensureDialogue();
    };
    const w = globalThis as any;
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(run, { timeout: 1500 });
    else setTimeout(run, 0);
  };

  return { ensureSkins, ensureMath, ensureDialogue, preloadIdle };
}
