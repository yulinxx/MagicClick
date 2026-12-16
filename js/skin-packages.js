// ====== skin-packages.js — 皮肤包懒加载入口 ======
// 每个皮肤在 js/skins/<id>.js 中自注册到 App.skins。
// 使用 Vite 的 import.meta.glob 生成独立 chunk；组合根在空闲时调用 loadSkinPackages()。
const loaders = import.meta.glob('./skins/*.js');

let _loading = null;

export function loadSkinPackages() {
    if (_loading) return _loading;
    _loading = Promise.all(Object.values(loaders).map(load => load()))
        .then(() => { _loading = null; })
        .catch(err => { _loading = null; throw err; });
    return _loading;
}
