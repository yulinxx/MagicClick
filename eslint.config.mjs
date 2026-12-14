// 基础 ESLint 配置：先跑通、不拦构建，渐进式收紧。
// JS 用 CommonJS、ESM 脚本分开配；TS 由 tsc --noEmit 检查。
import globals from 'globals';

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

export default [
    {
        files: ['js/**/*.js', 'scripts/**/*.cjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                ...globals.node
            }
        },
        rules: baseRules
    },
    {
        files: ['scripts/**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.node
            }
        },
        rules: baseRules
    },
    {
        ignores: [
            'dist/**',
            'node_modules/**',
            'services/**',
            'tests/**',
            'assets/**',
            'scripts/lib/**',   // 历史工具脚本，暂不纳入 lint 范围
            'js/skin-packages.js'  // 用 ESM import 但 .js 扩展名，只被 TS 编译引用
        ]
    }
];
