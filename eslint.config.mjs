// ESLint 配置：质量规则渐进收紧 + 架构边界硬门禁。
// - 既有代码风格类规则保持 warn，避免一次引入数百个阻断；
// - 架构边界（存储直连、领域核心后门）一律 error，由 npm run verify 拦截。
import globals from 'globals';
import tseslint from 'typescript-eslint';

const baseRules = {
    'no-undef': 'warn',
    'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    'no-redeclare': 'warn',
    'no-empty': 'warn',
    'no-console': 'off',
    'no-var': 'warn',
    'prefer-const': 'warn',
    'no-prototype-builtins': 'warn',
    'no-constant-binary-expression': 'warn',
    'no-unreachable': 'warn'
};

/** 架构边界：错误级别，不允许渐进放宽。 */
const boundaryRules = {
    // 持久化只能经 js/utils.js 的 storageGet/Set/Remove 或后续 StoragePort。
    'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: '禁止业务模块直连 localStorage：请使用 App.get("utils").storage* 或 StoragePort。' },
        { name: 'sessionStorage', message: '禁止业务模块直连 sessionStorage：请使用 StoragePort。' }
    ],
    // 领域核心只能经 legacy 桥接层访问，禁止在业务模块里扩散 window.__gameplayCore。
    'no-restricted-syntax': [
        'error',
        {
            selector: "MemberExpression[object.name='window'][property.name='__gameplayCore']",
            message: '禁止直连 window.__gameplayCore：只允许 src/app/legacy/gameplay-facade.ts 与 js/modes*.js 适配层访问。'
        },
        {
            selector: "MemberExpression[object.name='globalThis'][property.name='__gameplayCore']",
            message: '禁止直连 globalThis.__gameplayCore：只允许 src/app/legacy/gameplay-facade.ts 与 js/modes*.js 适配层访问。'
        },
        {
            selector: "MemberExpression[object.name='window'][property.name='gameState']",
            message: '禁止使用 window.gameState 后门：请使用 state.get/set。'
        }
    ]
};

const tsRules = {
    ...baseRules,
    'no-undef': 'off',
    'no-unused-vars': 'off',
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }]
};

export default [
    {
        files: ['js/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                ...globals.node,
                App: 'readonly'
            }
        },
        rules: { ...baseRules, ...boundaryRules }
    },
    {
        // 唯一允许封装 localStorage 的运行时文件。
        files: ['js/utils.js'],
        rules: {
            'no-restricted-globals': 'off'
        }
    },
    {
        // 领域核心桥接适配层：Phase 1 收敛为依赖注入后移除该例外。
        files: ['js/modes.js', 'js/modes-static.js'],
        rules: {
            'no-restricted-syntax': 'off'
        }
    },
    {
        files: ['src/**/*.ts'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            parser: tseslint.parser,
            parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
            globals: {
                ...globals.browser,
                ...globals.node
            }
        },
        plugins: { '@typescript-eslint': tseslint.plugin },
        rules: {
            ...tsRules,
            ...boundaryRules
        }
    },
    {
        // 领域层必须保持平台无关：禁止浏览器/DOM/存储/网络 API。
        files: ['src/domain/**/*.ts', 'src/ports/**/*.ts'],
        rules: {
            'no-restricted-globals': [
                'error',
                { name: 'window', message: '领域层不得访问 window。' },
                { name: 'document', message: '领域层不得访问 document。' },
                { name: 'localStorage', message: '领域层不得访问 localStorage。' },
                { name: 'sessionStorage', message: '领域层不得访问 sessionStorage。' },
                { name: 'navigator', message: '领域层不得访问 navigator。' },
                { name: 'fetch', message: '领域层不得发起网络请求。' }
            ]
        }
    },
    {
        // legacy 桥接层是领域核心与平台 API 的唯一接缝。
        files: ['src/app/legacy/gameplay-facade.ts'],
        rules: {
            'no-restricted-syntax': 'off'
        }
    },
    {
        files: ['scripts/**/*.cjs', 'scripts/**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: { ...globals.node }
        },
        rules: baseRules
    },
    {
        files: ['scripts/**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: { ...globals.node }
        },
        rules: baseRules
    },
    {
        files: ['tests/**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: { ...globals.node }
        },
        rules: { ...baseRules, 'no-undef': 'off' }
    },
    {
        files: ['services/tts-cache/src/**/*.mjs', 'services/tts-cache/scripts/**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: { ...globals.node }
        },
        rules: baseRules
    },
    {
        ignores: [
            'dist/**',
            'node_modules/**',
            'assets/**',
            'data/**',
            'art/**',
            'public/**',
            'scripts/lib/**',      // 历史工具脚本，暂不纳入 lint 范围
            'js/skin-packages.js'  // 用 ESM import 但 .js 扩展名，只被 TS 编译引用
        ]
    }
];
