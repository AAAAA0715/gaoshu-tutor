'use strict';

// 题库种子数据：对应《高等数学（上）（第二版）》余胜春、陈贵词 主编，科学出版社 2021。
// 上册范围：函数极限、导数微分、微分中值定理、不定积分、定积分、定积分的应用。
// kind: choice（answer 为正确选项下标） / fill（accept 为可接受答案列表，answer 为展示用标准答案）

const DEF = require('./seed-defa.json');

// 备考科目：题库、进度、错题本、统计全部按科目分开，互不影响
const SUBJECTS = [
  {
    id: 'math', name: '高等数学', label: '备考高数', short: '高数',
    desc: '按老师发的《2026 高数1 复习题》整理：极限（含变上限积分）、导数与微分、中值定理与导数应用、不定积分、定积分。复习题优先（高频），其余保留题做巩固；定积分应用已从突击范围删去。',
  },
  {
    id: 'defa', name: '思想道德与法治', label: '备考德法', short: '德法',
    desc: '《思想道德与法治》2023 版习题集：绪论 + 第一章～第六章，单选、多选、判断共 ' + DEF.questions.length + ' 题。',
  },
];

const TOPICS = [
  { id: 'lim', name: '函数与极限' },
  { id: 'der', name: '导数与微分' },
  { id: 'mvt', name: '微分中值定理与导数的应用' },
  { id: 'int', name: '不定积分' },
  { id: 'def', name: '定积分' },
  { id: 'app', name: '定积分的应用' },
];

const QUESTIONS = [
  // ── 1. 函数、极限与连续 ─────────────────────────────
  {
    id: 'lim-01', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: 'lim(x→0) sin(3x)/(2x) = ?',
    options: ['0', '2/3', '3/2', '1'], answer: 2,
    explanation: '利用重要极限 lim(t→0) sin t / t = 1：sin(3x)/(2x) = (3/2)·sin(3x)/(3x)，所以极限是 3/2。'
  },
  {
    id: 'lim-02', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: 'lim(x→0) (1 − cos x)/x² = ?',
    options: ['0', '1/2', '1', '2'], answer: 1,
    explanation: '等价无穷小 1 − cos x ~ x²/2，所以极限为 1/2（也可以用洛必达法则）。'
  },
  {
    id: 'lim-03', topic: 'lim', kind: 'choice', difficulty: 2,
    stem: '当 x→0 时，下列无穷小中阶数最高的是？',
    options: ['x²', 'sin(x²)', '1 − cos x', 'x − sin x'], answer: 3,
    explanation: 'x² 与 sin(x²) 是二阶，1 − cos x ~ x²/2 也是二阶；x − sin x ~ x³/6 是三阶，阶数最高。'
  },
  {
    id: 'lim-04', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: 'x = 0 是函数 f(x) = sin x / x（x ≠ 0）的哪类间断点？',
    options: ['可去间断点', '跳跃间断点', '无穷间断点', '振荡间断点'], answer: 0,
    explanation: 'lim(x→0) sin x/x = 1 存在；补充定义 f(0) = 1 后函数连续，所以是可去间断点。'
  },
  {
    id: 'lim-05', topic: 'lim', kind: 'fill', difficulty: 2,
    stem: 'lim(x→∞) (1 + 2/x)^x = ______（填结果）',
    accept: ['e^2', 'e²', 'e2', 'exp(2)'], answer: 'e²',
    explanation: '重要极限 lim(1 + a/x)^x = e^a，这里 a = 2，所以结果是 e²。'
  },
  {
    id: 'lim-06', topic: 'lim', kind: 'choice', difficulty: 3,
    stem: '设 f(x) = x²·sin(1/x)（x ≠ 0），f(0) = 0，则 f 在 x = 0 处？',
    options: ['不连续', '连续但不可导', '可导，且 f′(0) = 0', '可导，且 f′(0) = 1'], answer: 2,
    explanation: 'f′(0) = lim(x→0) [x²sin(1/x) − 0]/x = lim(x→0) x·sin(1/x) = 0（有界函数乘无穷小），所以可导且导数为 0。'
  },
  {
    id: 'lim-07', topic: 'lim', kind: 'choice', difficulty: 2,
    stem: 'lim(x→0) (e^x − 1 − x)/x² = ?',
    options: ['0', '1/2', '1', '不存在'], answer: 1,
    explanation: '泰勒展开 e^x = 1 + x + x²/2 + o(x²)，代入得极限 1/2。'
  },
  {
    id: 'lim-08', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: '“函数 f 在 x₀ 处连续”是“f 在 x₀ 处极限存在”的什么条件？',
    options: ['充分不必要条件', '必要不充分条件', '充要条件', '既不充分也不必要条件'], answer: 0,
    explanation: '连续 ⇒ 极限存在；但极限存在时函数在该点可以无定义，或函数值不等于极限值，所以不是必要条件。'
  },
  {
    id: 'lim-09', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: '若 f 在闭区间 [a, b] 上连续，则下列结论正确的是？',
    options: ['f 在 [a, b] 上必有最大值和最小值', 'f 在 [a, b] 上必可导', '必存在 ξ∈(a, b) 使 f′(ξ) = 0', 'f 在 [a, b] 上必单调'], answer: 0,
    explanation: '闭区间上连续函数的性质：必有最大值和最小值（最值定理）。可导、导数为零、单调性都不能保证。'
  },

  // ── 2. 导数与微分 ───────────────────────────────────
  {
    id: 'der-01', topic: 'der', kind: 'choice', difficulty: 2,
    stem: 'd/dx ∫₀^(x²) sin t dt = ?',
    options: ['sin(x²)', '2x·sin(x²)', '2x·sin x', 'cos(x²)'], answer: 1,
    explanation: '变上限积分求导再复合：sin(x²)·(x²)′ = 2x·sin(x²)。'
  },
  {
    id: 'der-02', topic: 'der', kind: 'choice', difficulty: 2,
    stem: 'y = x^x（x > 0），则 y′ = ?',
    options: ['x^x·ln x', 'x^x(ln x + 1)', 'x^(x−1)', 'ln x + 1'], answer: 1,
    explanation: '两边取对数：ln y = x·ln x，求导得 y′/y = ln x + 1，所以 y′ = x^x(ln x + 1)。'
  },
  {
    id: 'der-03', topic: 'der', kind: 'choice', difficulty: 1,
    stem: '曲线 y = x³ − 3x + 1 在点 (2, 3) 处切线的斜率为？',
    options: ['3', '6', '9', '12'], answer: 2,
    explanation: 'y′ = 3x² − 3，x = 2 时 y′ = 12 − 3 = 9。'
  },
  {
    id: 'der-04', topic: 'der', kind: 'fill', difficulty: 1,
    stem: '设 y = ln(cos x)，则 y′ = ______（填结果）',
    accept: ['-tanx', '-tan x', '−tanx', '−tan x', '-tan(x)', '−tan(x)'], answer: '−tan x',
    explanation: 'y′ = (1/cos x)·(cos x)′ = (1/cos x)·(−sin x) = −tan x。'
  },
  {
    id: 'der-05', topic: 'der', kind: 'choice', difficulty: 2,
    stem: '参数方程 x = t − sin t，y = 1 − cos t，则 dy/dx = ?',
    options: ['sin t/(1 − cos t)', '(1 − cos t)/sin t', 'cos t/sin t', '−sin t/(1 − cos t)'], answer: 0,
    explanation: 'dy/dx = (dy/dt)/(dx/dt) = sin t/(1 − cos t)。'
  },
  {
    id: 'der-06', topic: 'der', kind: 'choice', difficulty: 2,
    stem: '由 x² + y² = 1 确定隐函数，则在点 (1/2, √3/2) 处 dy/dx = ?',
    options: ['−√3/3', '√3/3', '−√3', '−1/2'], answer: 0,
    explanation: '两边对 x 求导：2x + 2y·y′ = 0 → y′ = −x/y = −(1/2)/(√3/2) = −√3/3。'
  },
  {
    id: 'der-07', topic: 'der', kind: 'choice', difficulty: 2,
    stem: '(x·e^x)″ = ?',
    options: ['e^x(x + 2)', 'e^x(x + 1)', '2e^x', 'x·e^x'], answer: 0,
    explanation: '一阶导数为 e^x(x + 1)，再求导：e^x(x + 1) + e^x = e^x(x + 2)。'
  },
  {
    id: 'der-08', topic: 'der', kind: 'choice', difficulty: 1,
    stem: '设 y = sin(2x)，则 dy = ?',
    options: ['cos(2x) dx', '2cos(2x) dx', '−2cos(2x) dx', '2sin(2x) dx'], answer: 1,
    explanation: 'y′ = 2cos(2x)，所以 dy = y′dx = 2cos(2x) dx。'
  },
  {
    id: 'der-09', topic: 'der', kind: 'choice', difficulty: 1,
    stem: '函数 f(x) = |x| 在 x = 0 处？',
    options: ['连续且可导', '连续但不可导', '不连续', '无定义'], answer: 1,
    explanation: '|x| 在 x = 0 处连续；左导数为 −1，右导数为 1，不相等，所以不可导。'
  },

  // ── 3. 中值定理与导数应用 ───────────────────────────
  {
    id: 'mvt-01', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '函数 f(x) = x³ − 3x 的单调递增区间是？',
    options: ['(−1, 1)', '(−∞, −1) ∪ (1, +∞)', '(−∞, −1)', '(1, +∞)'], answer: 1,
    explanation: 'f′(x) = 3x² − 3 = 3(x − 1)(x + 1)，f′ > 0 得 x < −1 或 x > 1。'
  },
  {
    id: 'mvt-02', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '函数 f(x) = x³ − 3x 的极大值为？',
    options: ['−2', '0', '2', '1'], answer: 2,
    explanation: '驻点 x = ±1；f″(x) = 6x，x = −1 处 f″ < 0，是极大值点，f(−1) = 2。'
  },
  {
    id: 'mvt-03', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '曲线 y = x³ 的拐点是？',
    options: ['(0, 0)', '(1, 1)', '无拐点', '(−1, −1)'], answer: 0,
    explanation: 'y″ = 6x，在 x = 0 左右变号，所以 (0, 0) 是拐点。'
  },
  {
    id: 'mvt-04', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: 'lim(x→0) (x − sin x)/x³ = ?',
    options: ['0', '1/6', '1/3', '1'], answer: 1,
    explanation: 'x − sin x ~ x³/6（或连续用洛必达法则），所以极限为 1/6。'
  },
  {
    id: 'mvt-05', topic: 'mvt', kind: 'fill', difficulty: 1,
    stem: '函数 f(x) = x² − 4x + 3 在 [0, 3] 上的最小值为 ______',
    accept: ['-1', '−1'], answer: '−1',
    explanation: 'f′(x) = 2x − 4，驻点 x = 2，f(2) = −1；端点 f(0) = 3，f(3) = 0，所以最小值为 −1。'
  },
  {
    id: 'mvt-06', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: '函数 f(x) = x⁴ − 4x³ 的凹区间（f″ > 0）是？',
    options: ['(0, 2)', '(−∞, 0) ∪ (2, +∞)', '(2, +∞)', '(0, +∞)'], answer: 1,
    explanation: 'f″(x) = 12x² − 24x = 12x(x − 2)，f″ > 0 得 x < 0 或 x > 2。'
  },
  {
    id: 'mvt-07', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '函数 f(x) = x² − 2x 在 [0, 2] 上满足罗尔定理，则定理中的 ξ = ?',
    options: ['0', '1/2', '1', '2'], answer: 2,
    explanation: 'f(0) = f(2) = 0；f′(x) = 2x − 2 = 0 得 ξ = 1 ∈ (0, 2)。'
  },
  {
    id: 'mvt-08', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: '用长 8 米的篱笆围一个矩形花园，最大面积是？',
    options: ['2 m²', '4 m²', '8 m²', '16 m²'], answer: 1,
    explanation: '一边长 x，另一边长 4 − x，面积 S = x(4 − x) = −(x − 2)² + 4，x = 2 时取最大值 4 m²。'
  },
  {
    id: 'mvt-09', topic: 'mvt', kind: 'fill', difficulty: 1,
    stem: '函数 f(x) = x² 在区间 [1, 3] 上满足拉格朗日中值定理的 ξ = ______',
    accept: ['2'], answer: '2',
    explanation: 'f(3) − f(1) = 8，f′(ξ) = 2ξ，由 2ξ·(3 − 1) = 8 得 ξ = 2。'
  },

  // ── 4. 不定积分 ─────────────────────────────────────
  {
    id: 'int-01', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '∫ x·e^(x²) dx = ?',
    options: ['e^(x²) + C', '(1/2)e^(x²) + C', '2e^(x²) + C', 'x·e^(x²) + C'], answer: 1,
    explanation: '令 u = x²，du = 2x dx，原式 = (1/2)∫e^u du = (1/2)e^(x²) + C。'
  },
  {
    id: 'int-02', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '∫ 1/(1 + x²) dx = ?',
    options: ['arctan x + C', 'arcsin x + C', 'ln(1 + x²) + C', '1/(1 + x²) + C'], answer: 0,
    explanation: '基本积分公式：∫ 1/(1 + x²) dx = arctan x + C。'
  },
  {
    id: 'int-03', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '∫ ln x dx = ?',
    options: ['x·ln x − x + C', 'x·ln x + x + C', '(ln x)²/2 + C', '1/x + C'], answer: 0,
    explanation: '分部积分：u = ln x，dv = dx，得 x·ln x − ∫x·(1/x) dx = x·ln x − x + C。'
  },
  {
    id: 'int-04', topic: 'int', kind: 'choice', difficulty: 2,
    stem: '∫ sin²x dx = ?',
    options: ['x/2 − sin(2x)/4 + C', 'x/2 + sin(2x)/4 + C', '−cos²x + C', 'x/2 − cos(2x)/4 + C'], answer: 0,
    explanation: '用降幂公式 sin²x = (1 − cos 2x)/2，积分得 x/2 − sin(2x)/4 + C。'
  },
  {
    id: 'int-05', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '∫ 2x/(1 + x²) dx = ?',
    options: ['ln(1 + x²) + C', '2ln(1 + x²) + C', 'arctan x + C', '(1/2)ln(1 + x²) + C'], answer: 0,
    explanation: '令 u = 1 + x²，du = 2x dx，原式 = ∫du/u = ln(1 + x²) + C（1 + x² > 0）。'
  },
  {
    id: 'int-06', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '∫ e^(−x) dx = ?',
    options: ['e^(−x) + C', '−e^(−x) + C', '(1/2)e^(−x) + C', '−x·e^(−x) + C'], answer: 1,
    explanation: '令 u = −x，du = −dx，∫e^(−x) dx = −∫e^u du = −e^(−x) + C。'
  },
  {
    id: 'int-07', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '若 ∫ f(x) dx = x² + C，则 f(x) = ?',
    options: ['x²', '2x', 'x²/2', '2'], answer: 1,
    explanation: '不定积分与求导互为逆运算，两边求导得 f(x) = 2x。'
  },
  {
    id: 'int-08', topic: 'int', kind: 'choice', difficulty: 2,
    stem: '∫ x·√(1 + x²) dx = ?',
    options: ['(1/3)(1 + x²)^(3/2) + C', '(2/3)(1 + x²)^(3/2) + C', '(1/2)(1 + x²)^(3/2) + C', '√(1 + x²) + C'], answer: 0,
    explanation: '令 u = 1 + x²，du = 2x dx，原式 = (1/2)∫u^(1/2)du = (1/3)u^(3/2) + C。'
  },
  {
    id: 'int-09', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '∫ cos(3x) dx = ?',
    options: ['sin(3x) + C', '(1/3)sin(3x) + C', '−(1/3)sin(3x) + C', '3sin(3x) + C'], answer: 1,
    explanation: '令 u = 3x，du = 3dx，原式 = (1/3)sin(3x) + C。'
  },

  // ── 5. 定积分 ───────────────────────────────────────
  {
    id: 'def-01', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '∫₀¹ x² dx = ?',
    options: ['1/4', '1/3', '1/2', '1'], answer: 1,
    explanation: '原函数 x³/3，代入上下限得 1/3 − 0 = 1/3。'
  },
  {
    id: 'def-02', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '∫₋₁¹ x³ dx = ?',
    options: ['0', '1/2', '1', '2'], answer: 0,
    explanation: 'x³ 是奇函数，积分区间关于原点对称，所以积分为 0。'
  },
  {
    id: 'def-03', topic: 'def', kind: 'choice', difficulty: 2,
    stem: 'lim(x→0) (∫₀ˣ sin t dt)/x² = ?',
    options: ['0', '1/2', '1', '2'], answer: 1,
    explanation: '0/0 型用洛必达：sin x/(2x) → 1/2。也可以直接用 ∫₀ˣ sin t dt ~ x²/2。'
  },
  {
    id: 'def-04', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '∫₀^π sin x dx = ?',
    options: ['0', '1', '2', 'π'], answer: 2,
    explanation: '[−cos x]₀^π = (−cos π) − (−cos 0) = 1 + 1 = 2。'
  },
  {
    id: 'def-05', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '由曲线 y = x² 与直线 y = 2x 围成的平面图形面积为？',
    options: ['2/3', '4/3', '2', '8/3'], answer: 1,
    explanation: '交点 x = 0、2；面积 ∫₀²(2x − x²)dx = [x² − x³/3]₀² = 4 − 8/3 = 4/3。'
  },
  {
    id: 'def-06', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '曲线 y = √x（0 ≤ x ≤ 1）绕 x 轴旋转所得旋转体的体积为？',
    options: ['π/2', 'π/3', 'π', '2π/3'], answer: 0,
    explanation: 'V = π∫₀¹(√x)²dx = π∫₀¹ x dx = π/2。'
  },
  {
    id: 'def-07', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '∫₀¹ 1/(1 + x²) dx = ?',
    options: ['π/2', 'π/4', 'π/6', '1'], answer: 1,
    explanation: '[arctan x]₀¹ = arctan 1 − arctan 0 = π/4。'
  },
  {
    id: 'def-08', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '若 ∫₀^a x dx = 2（a > 0），则 a = ?',
    options: ['1', '2', '4', '8'], answer: 1,
    explanation: '∫₀^a x dx = a²/2 = 2 → a² = 4，a > 0，所以 a = 2。'
  },
  {
    id: 'def-09', topic: 'def', kind: 'choice', difficulty: 2,
    stem: '∫₀¹ √(1 − x²) dx = ?',
    options: ['π/4', 'π/2', '1', 'π/8'], answer: 0,
    explanation: '被积函数图像是单位圆在第一象限的部分，面积为四分之一圆：π/4。'
  },
  {
    id: 'def-10', topic: 'def', kind: 'choice', difficulty: 2,
    stem: '∫₀¹ x·e^x dx = ?',
    options: ['1', 'e', 'e − 1', 'e − 2'], answer: 0,
    explanation: '分部积分：∫x·e^x dx = (x − 1)e^x + C，代入上下限得 0 − (−1) = 1。'
  },
  {
    id: 'def-11', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '∫₀^(π/2) sin x·cos x dx = ?',
    options: ['1/4', '1/2', '1', 'π/4'], answer: 1,
    explanation: 'sin x·cos x = (1/2)sin 2x，原式 = (1/2)·[−cos(2x)/2]₀^(π/2) = 1/2。'
  },
  {
    id: 'def-12', topic: 'def', kind: 'choice', difficulty: 1,
    stem: '∫₀^π sin²x dx = ?',
    options: ['0', 'π/4', 'π/2', 'π'], answer: 2,
    explanation: '降幂：sin²x = (1 − cos 2x)/2，原式 = [x/2 − sin(2x)/4]₀^π = π/2。'
  },
  {
    id: 'def-13', topic: 'def', kind: 'choice', difficulty: 2,
    stem: '∫₀¹ e^(√x)/√x dx = ?',
    options: ['e − 1', '2(e − 1)', '2e', 'e'], answer: 1,
    explanation: '令 u = √x，则 dx/√x = 2du，原式 = 2∫₀¹ e^u du = 2(e − 1)。'
  },

  // ── 6. 定积分的应用 ─────────────────────────────────
  {
    id: 'app-01', topic: 'app', kind: 'choice', difficulty: 1,
    stem: '曲线 y = √x 与直线 y = x 围成的平面图形面积为？',
    options: ['1/6', '1/3', '1/2', '2/3'], answer: 0,
    explanation: '交点 x = 0、1；面积 ∫₀¹(√x − x)dx = [2/3·x^(3/2) − x²/2]₀¹ = 2/3 − 1/2 = 1/6。'
  },
  {
    id: 'app-02', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '曲线 y = 1/x 与直线 y = x、x = 2 围成的平面图形面积为？',
    options: ['3/2 − ln 2', '1/2 − ln 2', '3/2 + ln 2', 'ln 2'], answer: 0,
    explanation: 'y = x 与 y = 1/x 在 x = 1 处相交；面积 ∫₁²(x − 1/x)dx = [x²/2 − ln x]₁² = 3/2 − ln 2。'
  },
  {
    id: 'app-03', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '由曲线 y = x² 与 y = 2 − x² 围成的平面图形面积为？',
    options: ['4/3', '8/3', '2', '16/3'], answer: 1,
    explanation: '交点 x = ±1，y = 2 − x² 在上；面积 ∫₋₁¹(2 − 2x²)dx = 8/3。'
  },
  {
    id: 'app-04', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '曲线 y = x²（0 ≤ x ≤ 1）绕 y 轴旋转所得旋转体的体积为？',
    options: ['π/4', 'π/2', 'π', '2π/3'], answer: 1,
    explanation: '绕 y 轴用圆截面法：x = √y，V = π∫₀¹ x² dy = π∫₀¹ y dy = π/2。'
  },
  {
    id: 'app-05', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '曲线 y = 1 − x² 与 x 轴围成的图形绕 x 轴旋转所得旋转体的体积为？',
    options: ['8π/15', '16π/15', '4π/3', '2π'], answer: 1,
    explanation: 'V = π∫₋₁¹(1 − x²)²dx = π∫₋₁¹(1 − 2x² + x⁴)dx = π(2 − 4/3 + 2/5) = 16π/15。'
  },
  {
    id: 'app-06', topic: 'app', kind: 'choice', difficulty: 2,
    stem: '把弹簧拉伸 0.02 m 需用力 4 N，则把弹簧从自然长度拉长 0.1 m 所做的功为？（胡克定律 F = kx）',
    options: ['0.5 J', '1 J', '2 J', '4 J'], answer: 1,
    explanation: 'k = F/x = 4/0.02 = 200 N/m；W = ∫₀^(0.1)kx dx = 200 × 0.1²/2 = 1 J。'
  },
  {
    id: 'app-07', topic: 'app', kind: 'choice', difficulty: 1,
    stem: '函数 f(x) = x² 在区间 [0, 3] 上的平均值为？',
    options: ['2', '3', '4.5', '9'], answer: 1,
    explanation: '平均值 = 1/(3 − 0)·∫₀³x²dx = (1/3)·9 = 3。'
  },
  {
    id: 'app-08', topic: 'app', kind: 'choice', difficulty: 1,
    stem: '由曲线 y = x² 与直线 y = 4 围成的平面图形面积为？',
    options: ['16/3', '8', '32/3', '16'], answer: 2,
    explanation: '交点 x = ±2，y = 4 在上；面积 ∫₋₂²(4 − x²)dx = [4x − x³/3]₋₂² = 32/3。'
  },
];

// 老师《2026 高数1 复习题》对应题库（考试指标，优先练）
const REVIEW = require('./seed-math-review');

// 突击范围对齐：删掉与复习题不搭边的“定积分的应用”（app 主题下 10 题）
// 老题里与复习题直接对应的（lim-06 即复习题第 3 题）改成复习题版本
const MATH_BASE = QUESTIONS.filter((q) => q.topic !== 'app');
MATH_BASE.forEach((q) => {
  const p = REVIEW.patch[q.id];
  if (p) Object.assign(q, p);
});

const MATH_QUESTIONS = [...MATH_BASE, ...REVIEW.questions];
const REVIEW_IDS = new Set(REVIEW.reviewIds);
MATH_QUESTIONS.forEach((q) => {
  // 复习题 freq=1（高频保底优先）；其余保留题 freq=2（巩固）
  q.freq = REVIEW_IDS.has(q.id) ? 1 : 2;
  q.subject = 'math';
  q.explanation = q.explanation || '';
});

const MATH_TOPICS = TOPICS.filter((t) => t.id !== 'app').map((t) => ({ ...t, subject: 'math' }));
const ALL_TOPICS = [...MATH_TOPICS, ...DEF.topics];
const ALL_QUESTIONS = [...MATH_QUESTIONS, ...DEF.questions];

module.exports = { SUBJECTS, TOPICS: ALL_TOPICS, QUESTIONS: ALL_QUESTIONS };
