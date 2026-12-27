'use strict';

// 老师发的《2026 高数1 复习题》对应题库（考试指标）。
// 复习题优先（freq=1），其余老题保留作巩固（freq=2）；难度 1 易 → 3 难。
// kind: choice 单选 / fill 填空 / essay 解答题（先看步骤再自评“我会做/没做出来”）

const questions = [
  // ── 复习题 1：计算 (1)~(8) 极限 ──────────────────
  {
    id: 'rvw-lim-01', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: '【复习题1(1)】计算：lim(n→∞) (1 + 2/n − 1/n²)^n = ?',
    options: ["e","e²","2e","e²/2"], answer: 1,
    explanation: '令 uₙ = 2/n − 1/n² → 0，则 n·uₙ = 2 − 1/n → 2。利用 (1 + uₙ)^(1/uₙ) → e，原式 = e^(lim n·uₙ) = e²。',
  },
  {
    id: 'rvw-lim-02', topic: 'lim', kind: 'choice', difficulty: 1,
    stem: '【复习题1(2)】计算：lim(n→∞) [3^n + (−2)^n] / [3^(n+1) + (−2)^(n+1)] = ?',
    options: ["1","1/3","3","1/2"], answer: 1,
    explanation: '分子分母同时除以 3^n：原式 = lim [1 + (−2/3)^n] / [3 + 3·(−2/3)^n] = (1 + 0)/(3 + 0) = 1/3。',
  },
  {
    id: 'rvw-lim-03', topic: 'lim', kind: 'choice', difficulty: 2,
    stem: '【复习题1(3)】计算：lim(x→0) [tan x·cos(1/x) + (1 − cos x)/(x·sin x)] = ?',
    options: ["0","1/2","1","不存在"], answer: 1,
    explanation: 'tan x·cos(1/x) 是“无穷小 × 有界函数”，极限为 0；后一项 (1 − cos x)/(x·sin x) ~ (x²/2)/x² = 1/2。两部分相加得 1/2。',
  },
  {
    id: 'rvw-lim-04', topic: 'lim', kind: 'choice', difficulty: 2,
    stem: '【复习题1(4)】计算：lim(x→1) x^(x/(1−x)) = ?',
    options: ["1","e","1/e","0"], answer: 2,
    explanation: '取对数：x^(x/(1−x)) = e^(x·ln x/(1−x))；x→1 时 ln x ~ x − 1，所以指数 → x(x−1)/(1−x) = −x → −1，原式 = e^(−1) = 1/e。',
  },
  {
    id: 'rvw-lim-05', topic: 'lim', kind: 'choice', difficulty: 2,
    stem: '【复习题1(5)】计算：lim(x→0) (√(1+x²) − 1) / [x(e^x − 1)] = ?',
    options: ["0","1/2","1","2"], answer: 1,
    explanation: '√(1+x²) − 1 ~ x²/2；e^x − 1 ~ x，所以分母 x(e^x − 1) ~ x²；极限 = (x²/2)/x² = 1/2。',
  },
  {
    id: 'rvw-lim-06', topic: 'lim', kind: 'choice', difficulty: 3,
    stem: '【复习题1(6)】计算：lim(x→0) (sin x − x·cos x)/sin(x³) = ?',
    options: ["0","1/6","1/3","1/2"], answer: 2,
    explanation: '泰勒展开：sin x = x − x³/6 + o(x³)，x·cos x = x(1 − x²/2 + o(x²)) = x − x³/2 + o(x³)；分子 = x³/3 + o(x³)，分母 sin(x³) ~ x³，极限 = 1/3。',
  },
  {
    id: 'rvw-lim-07', topic: 'lim', kind: 'choice', difficulty: 2,
    stem: '【复习题1(7)】计算：lim(x→0) [∫₀^(sin 3x) e^(−t²) dt] / sin x = ?',
    options: ["0","1","3","不存在"], answer: 2,
    explanation: '等价无穷小：∫₀^(sin 3x) e^(−t²) dt ~ sin 3x ~ 3x（被积函数 → 1），分母 sin x ~ x，所以极限为 3。也可用洛必达：分子′ = 3cos 3x·e^(−sin²3x) → 3，分母′ = cos x → 1。',
  },
  {
    id: 'rvw-lim-08', topic: 'lim', kind: 'choice', difficulty: 3,
    stem: '【复习题1(8)】计算：lim(x→0) [∫₁^(cos x) (1/(1+t²)) dt] / (x·tan x) = ?',
    options: ["−1/4","1/4","−1/2","0"], answer: 0,
    explanation: '在 t∈[cos x, 1] 上 1/(1+t²) ≈ 1/2，所以分子 ≈ (cos x − 1)/2 ~ ( −x²/2)/2 = −x²/4；分母 x·tan x ~ x²；极限 = −1/4。（洛必达也可：分子′ = −sin x/(1+cos²x) ~ −x/2，分母′ ~ 2x。）',
  },

  // ── 复习题 1：计算 (9)(10) 不定积分 ────────────────
  {
    id: 'rvw-int-09', topic: 'int', kind: 'choice', difficulty: 1,
    stem: '【复习题1(9)】计算：∫ (1 − 2x + x²)/[x(1 + x²)] dx = ?',
    options: ['ln|x| − 2arctan x + C', 'ln|x| + 2arctan x + C', 'ln|x| − 2arcsin x + C', '(1/2)ln(1 + x²) − 2arctan x + C'],
    answer: 0,
    explanation: '部分分式：分子 = (1 + x²) − 2x，故被积函数 = 1/x − 2/(1+x²)；分别积分得 ln|x| − 2arctan x + C。',
  },
  {
    id: 'rvw-int-10', topic: 'int', kind: 'choice', difficulty: 2,
    stem: '【复习题1(10)】计算：∫ [1/√(1 − x²) + (arctan x)/(1 + x²)] dx = ?',
    options: ['arcsin x + (1/2)(arctan x)² + C', 'arccos x + (1/2)(arctan x)² + C', 'arcsin x + (arctan x)² + C', 'arcsin x + (1/2)arctan(x²) + C'],
    answer: 0,
    explanation: '∫ 1/√(1−x²) dx = arcsin x；令 u = arctan x，du = dx/(1+x²)，则 ∫ u du = u²/2 = (1/2)(arctan x)²；合并得 arcsin x + (1/2)(arctan x)² + C。',
  },

  // ── 复习题 1：计算 (11)(12) 定积分 ────────────────
  {
    id: 'rvw-def-11', topic: 'def', kind: 'choice', difficulty: 2,
    stem: '【复习题1(11)】计算：∫₋₁¹ [x/(1+x²) + x·e^x] dx = ?',
    options: ["0","2/e","e","2e"], answer: 1,
    explanation: 'x/(1+x²) 是奇函数，在对称区间 [−1,1] 上积分为 0；∫ x·e^x dx = (x−1)e^x，所以 ∫₋₁¹ x·e^x dx = (1−1)e − (−2)e^(−1) = 2/e。',
  },
  {
    id: 'rvw-def-12', topic: 'def', kind: 'choice', difficulty: 2,
    stem: '【复习题1(12)】计算：∫₀³ x/[1 + √(1+x)] dx = ?',
    options: ["5/3","2","3/2","10/3"], answer: 0,
    explanation: '令 t = √(1+x)，x = t² − 1，dx = 2t dt，x:0→3 对应 t:1→2；被积函数 = (t²−1)/(1+t)·2t = 2t(t−1)；∫₁² 2(t²−t) dt = 2[t³/3 − t²/2]₁² = 2(2/3 + 1/6) = 5/3。',
  },

  // ── 复习题 2~6：导数与微分 ───────────────────────
  {
    id: 'rvw-der-02', topic: 'der', kind: 'choice', difficulty: 1,
    stem: '【复习题2】已知 y = ax 与 y = ln x 相切，求 a = ?',
    options: ["1/e","e","1","1/e²"], answer: 0,
    explanation: '设切点横坐标为 x₀；y = ln x 在 x₀ 处切线斜率 1/x₀，且直线 y = ax 过原点。切线过原点：0 = ln x₀ − x₀·(1/x₀) = ln x₀ − 1，得 x₀ = e；所以 a = 斜率 = 1/e。',
  },
  {
    id: 'rvw-der-04', topic: 'der', kind: 'choice', difficulty: 2,
    stem: '【复习题4】已知 f(x) = { x² + a, x < 1 ; bx − 1, x ≥ 1 } 在 x = 1 处可导，则 a、b 的值为？',
    options: ['a = 0，b = 2', 'a = 1，b = 2', 'a = 0，b = 1', 'a = 2，b = 0'],
    answer: 0,
    explanation: '可导必连续：左极限 1 + a = 右极限 b − 1。左导数 (x²+a)′|_{x=1} = 2，右导数 (bx−1)′ = b；可导要求 b = 2，代入 1 + a = 2 − 1 得 a = 0。',
  },
  {
    id: 'rvw-der-05', topic: 'der', kind: 'essay', difficulty: 3,
    stem: '【复习题5】设 y = f(x) 是由函数方程 e^y + xy = 1（e^y + x ≠ 0）所确定的隐函数，求 f′(x) 和 f′(0)。',
    answer: 'f′(x) = −y/(e^y + x)，f′(0) = 0',
    explanation: '① 方程两边对 x 求导：e^y·y′ + (y + x·y′) = 0。\n② 整理得 (e^y + x)y′ = −y，所以 f′(x) = −y/(e^y + x)（题设分母不为 0）。\n③ 当 x = 0 时，由原方程 e^y = 1 得 y = 0。\n④ 代入得 f′(0) = −0/(e^0 + 0) = 0。',
  },
  {
    id: 'rvw-der-06', topic: 'der', kind: 'choice', difficulty: 2,
    stem: '【复习题6】已知曲线参数方程 x = 1 + t²，y = t + t²，求在 t = 1 处曲线的切线方程。',
    options: ['y = (3/2)x − 1', 'y = (3/2)x + 1', 'y = (2/3)x + 2/3', 'y = 3x − 4'],
    answer: 0,
    explanation: 't = 1 时 x = 2，y = 2；dx/dt = 2t = 2，dy/dt = 1 + 2t = 3，切线斜率 = (dy/dt)/(dx/dt) = 3/2；点斜式 y − 2 = (3/2)(x − 2)，整理得 y = (3/2)x − 1。',
  },

  // ── 复习题 7：单调区间、极值、拐点（分步练）──────
  {
    id: 'rvw-mvt-07a', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '【复习题7】设 f(x) = 2x³ − 3x² − 36x + 25，则 f(x) 的单调递增区间是？',
    options: ['(−∞, −2) ∪ (3, +∞)', '(−2, 3)', '(−∞, −2)', '(3, +∞)'],
    answer: 0,
    explanation: 'f′(x) = 6x² − 6x − 36 = 6(x − 3)(x + 2)。x < −2 或 x > 3 时 f′ > 0，单调递增；−2 < x < 3 时 f′ < 0，单调递减。',
  },
  {
    id: 'rvw-mvt-07b', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '【复习题7】设 f(x) = 2x³ − 3x² − 36x + 25，则 f(x) 的极大值为？',
    options: ["69","−56","25","−2"], answer: 0,
    explanation: 'f′(x) = 6(x − 3)(x + 2)，在 x = −2 处 f′ 由正变负，所以 x = −2 为极大值点；f(−2) = 2(−8) − 3(4) − 36(−2) + 25 = −16 − 12 + 72 + 25 = 69。',
  },
  {
    id: 'rvw-mvt-07c', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '【复习题7】设 f(x) = 2x³ − 3x² − 36x + 25，则 f(x) 的极小值为？',
    options: ["69","−56","25","54"], answer: 1,
    explanation: 'f′(x) = 6(x − 3)(x + 2)，在 x = 3 处 f′ 由负变正，所以 x = 3 为极小值点；f(3) = 54 − 27 − 108 + 25 = −56。',
  },
  {
    id: 'rvw-mvt-07d', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: '【复习题7】设 f(x) = 2x³ − 3x² − 36x + 25，则 f(x) 的拐点是？',
    options: ['(1/2, 13/2)', '(0, 25)', '(1, −12)', '(−2, 69)'],
    answer: 0,
    explanation: 'f″(x) = 12x − 6 = 6(2x − 1)，令 f″ = 0 得 x = 1/2；x < 1/2 时 f″ < 0，x > 1/2 时 f″ > 0，凹凸性改变；f(1/2) = 2/8 − 3/4 − 18 + 25 = 13/2，拐点为 (1/2, 13/2)。',
  },

  // ── 复习题 8：曲线性态（分步练）──────────────────
  {
    id: 'rvw-mvt-08a', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: '【复习题8】曲线 y = (x+1)/x² 的单调递减区间是？',
    options: ['(−∞, −2) ∪ (0, +∞)', '(−2, 0)', '(−∞, −3) ∪ (0, +∞)', '(−2, +∞)'],
    answer: 0,
    explanation: 'y = 1/x + 1/x²，y′ = −(x+2)/x³。x < −2 或 x > 0 时 y′ < 0，单调递减；−2 < x < 0 时 y′ > 0，单调递增。',
  },
  {
    id: 'rvw-mvt-08b', topic: 'mvt', kind: 'choice', difficulty: 1,
    stem: '【复习题8】曲线 y = (x+1)/x² 的极小值为？',
    options: ["−1/4","1/4","−2/9","0"], answer: 0,
    explanation: 'y′ = −(x+2)/x³；x = −2 时 y′ 由负变正，极小值 y(−2) = (−2+1)/(−2)² = −1/4。',
  },
  {
    id: 'rvw-mvt-08c', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: '【复习题8】曲线 y = (x+1)/x² 的拐点是？',
    options: ['(−3, −2/9)', '(−2, −1/4)', '(0, 0)', '(−3, 2/9)'],
    answer: 0,
    explanation: 'y″ = 2(x+3)/x⁴；x = −3 处 y″ 由负变正，凹凸性改变；y(−3) = (−3+1)/(−3)² = −2/9，所以拐点为 (−3, −2/9)。',
  },
  {
    id: 'rvw-mvt-08d', topic: 'mvt', kind: 'choice', difficulty: 2,
    stem: '【复习题8】曲线 y = (x+1)/x² 的渐近线是？',
    options: ['x = 0 与 y = 0', 'x = 0 与 y = 1', 'x = −2 与 y = 0', '只有 y = 0'],
    answer: 0,
    explanation: 'x→0 时 y→+∞，所以 x = 0 是垂直渐近线；x→±∞ 时 y = (x+1)/x² → 0，所以 y = 0 是水平渐近线。',
  },

  // ── 复习题 9~11：中值定理证明（解答题）────────────
  {
    id: 'rvw-mvt-09', topic: 'mvt', kind: 'essay', difficulty: 2,
    stem: '【复习题9】证明方程 2x² + 1 = 4x 在 (0, 1) 内至少有一个实根。',
    answer: '令 f(x) = 2x² − 4x + 1，f(0) = 1 > 0，f(1) = −1 < 0，由零点定理得证',
    explanation: '① 令 f(x) = 2x² − 4x + 1，则 f 在 [0, 1] 上连续。\n② f(0) = 1 > 0，f(1) = 2 − 4 + 1 = −1 < 0。\n③ 由闭区间上连续函数的零点定理，存在 ξ ∈ (0, 1) 使 f(ξ) = 0。\n④ 即 2ξ² + 1 = 4ξ，所以方程在 (0, 1) 内至少有一个实根。',
  },
  {
    id: 'rvw-mvt-10', topic: 'mvt', kind: 'essay', difficulty: 3,
    stem: '【复习题10】设函数 f(x) 在 [0, 1] 上连续，且 f(0) = f(1)，试证：至少存在一点 ξ ∈ [0, 1/2] 使 f(ξ) = f(ξ + 1/2)。',
    answer: '构造 F(x) = f(x) − f(x + 1/2)，用零点定理',
    explanation: '① 令 F(x) = f(x) − f(x + 1/2)，x ∈ [0, 1/2]；因为 f 连续，所以 F 在 [0, 1/2] 上连续。\n② F(0) = f(0) − f(1/2)，F(1/2) = f(1/2) − f(1) = f(1/2) − f(0) = −F(0)。\n③ 若 F(0) = 0，取 ξ = 0 即成立；若 F(0) ≠ 0，则 F(0) 与 F(1/2) 异号。\n④ 由零点定理，存在 ξ ∈ (0, 1/2) 使 F(ξ) = 0，即 f(ξ) = f(ξ + 1/2)。',
  },
  {
    id: 'rvw-mvt-11', topic: 'mvt', kind: 'essay', difficulty: 3,
    stem: '【复习题11】已知 x > 0，证明 arctan x > x/(1 + x²)。',
    answer: '令 F(x) = arctan x − x/(1 + x²)，F′(x) > 0，F(0) = 0，故 x > 0 时 F(x) > 0',
    explanation: '① 令 F(x) = arctan x − x/(1 + x²)，则 F(0) = 0。\n② F′(x) = 1/(1 + x²) − (1 − x²)/(1 + x²)² = 2x²/(1 + x²)²。\n③ 当 x > 0 时 F′(x) > 0，所以 F 在 [0, +∞) 上单调递增。\n④ 因此 x > 0 时 F(x) > F(0) = 0，即 arctan x > x/(1 + x²)。',
  },
];

const reviewIds = ['lim-06', ...questions.map((q) => q.id)];

// 老题里改成复习题对应的题（第3题）
const patch = {
  'lim-06': {
    stem: '【复习题3】设 f(x) = x²·sin(1/x)（x ≠ 0），f(0) = 0，则 f 在 x = 0 处？',
    difficulty: 2,
    explanation: '连续性：lim(x→0) x²·sin(1/x) = 0（有界函数 × 无穷小）= f(0)，所以在 x = 0 处连续。可导性：f′(0) = lim(x→0) [x²·sin(1/x) − 0]/x = lim(x→0) x·sin(1/x) = 0，所以 f 在 x = 0 处可导且 f′(0) = 0。',
  },
};

module.exports = { questions, reviewIds, patch };
