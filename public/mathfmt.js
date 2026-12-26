/* 把题库里的普通文字数学记号自动转成 KaTeX，让题目像教材一样排版。
 * 用法：MathFmt.renderText('lim(x→0) sin(3x)/(2x) = ?') → HTML（中文原样、数学式子排版）。
 * 转换失败时会自动退回原文字，不会把题目弄坏。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MathFmt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 中文、中文标点、全角符号、中文引号、省略号、破折号、带圈数字 —— 这些不交给 KaTeX
  const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\u2460-\u24ff\u3000-\u303f\uff00-\uffef\u2018\u2019\u201c\u201d\u2026\u2014]/;

  const SUP = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ˣ': 'x', 'ⁱ': 'i',
  };
  const SUB = {
    '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
    '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')', 'ₙ': 'n', 'ₓ': 'x', 'ₐ': 'a', 'ₑ': 'e', 'ₒ': 'o',
    'ₕ': 'h', 'ₖ': 'k', 'ₗ': 'l', 'ₘ': 'm', 'ₚ': 'p', 'ₛ': 's', 'ₜ': 't', 'ₔ': 'ə',
  };

  const SYMBOLS = [
    ['π', '\\pi '], ['θ', '\\theta '], ['α', '\\alpha '], ['β', '\\beta '], ['γ', '\\gamma '],
    ['λ', '\\lambda '], ['μ', '\\mu '], ['ξ', '\\xi '], ['φ', '\\varphi '], ['ω', '\\omega '],
    ['Δ', '\\Delta '], ['∞', '\\infty '], ['→', '\\to '], ['←', '\\leftarrow '], ['⇒', '\\Rightarrow '],
    ['≠', '\\ne '], ['≤', '\\le '], ['≥', '\\ge '], ['±', '\\pm '], ['×', '\\times '],
    ['÷', '\\div '], ['·', '\\cdot '], ['−', '-'], ['′', "'"], ['″', "''"], ['~', '\\sim '],
    ['≈', '\\approx '], ['≡', '\\equiv '], ['∈', '\\in '], ['∂', '\\partial '], ['∑', '\\sum '],
    ['∏', '\\prod '], ['∫', '\\int '], ['°', '^{\\circ}'],
  ];

  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  /** 把一句话拆成「中文/普通文字」和「数学式子」两类片段 */
  function splitSegments(text) {
    const s = String(text ?? '');
    const out = [];
    let cur = '';
    let curMath = false;
    const push = () => {
      if (cur) out.push({ math: curMath, text: cur });
      cur = '';
    };
    for (const ch of s) {
      if (ch === '\n') {
        push();
        out.push({ math: false, text: '\n' });
        curMath = false;
        continue;
      }
      const isMath = !CJK.test(ch);
      if (!cur) {
        curMath = isMath;
        cur = ch;
      } else if (isMath === curMath) {
        cur += ch;
      } else {
        push();
        curMath = isMath;
        cur = ch;
      }
    }
    push();
    return out;
  }

  /** 取 ^ 或 _ 后面的一个参数（支持 (...)、{...}、\命令、单字符） */
  function nextArg(str, i) {
    let j = i;
    while (j < str.length && str[j] === ' ') j++;
    if (j >= str.length) return { arg: '', end: j };
    if (str[j] === '{') {
      let depth = 0;
      for (let k = j; k < str.length; k++) {
        if (str[k] === '{') depth += 1;
        else if (str[k] === '}') {
          depth -= 1;
          if (depth === 0) return { arg: str.slice(j, k + 1), end: k + 1 };
        }
      }
      return { arg: str.slice(j), end: str.length };
    }
    if (str[j] === '(') {
      let depth = 0;
      for (let k = j; k < str.length; k++) {
        if (str[k] === '(') depth += 1;
        else if (str[k] === ')') {
          depth -= 1;
          if (depth === 0) return { arg: str.slice(j + 1, k), end: k + 1 };
        }
      }
      return { arg: str.slice(j + 1), end: str.length };
    }
    if (str[j] === '\\') {
      let k = j + 1;
      while (k < str.length && /[A-Za-z]/.test(str[k])) k++;
      return { arg: str.slice(j, k), end: k };
    }
    return { arg: str[j], end: j + 1 };
  }

  function normalizeCaretSub(s) {
    let out = '';
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === '^' || ch === '_') {
        const n = nextArg(s, i + 1);
        if (n.arg.startsWith('{')) out += ch + n.arg;
        else out += ch + '{' + n.arg + '}';
        i = n.end;
      } else {
        out += ch;
        i += 1;
      }
    }
    return out;
  }

  function convertSqrt(s) {
    let out = '';
    let i = 0;
    while (i < s.length) {
      if (s[i] === '√') {
        let j = i + 1;
        while (j < s.length && s[j] === ' ') j++;
        if (s[j] === '(') {
          let depth = 0;
          let k = j;
          for (; k < s.length; k++) {
            if (s[k] === '(') depth += 1;
            else if (s[k] === ')') {
              depth -= 1;
              if (depth === 0) break;
            }
          }
          out += '\\sqrt{' + s.slice(j + 1, k) + '}';
          i = k + 1;
          continue;
        }
        const m = /^(\d+(?:\.\d+)?|\\[A-Za-z]+|[A-Za-z](?:\^\{[^{}]*\})?)/.exec(s.slice(j));
        if (m) {
          out += '\\sqrt{' + m[1] + '}';
          i = j + m[1].length;
          continue;
        }
      }
      out += s[i];
      i += 1;
    }
    return out;
  }

  /** 把一段数学记号转成 TeX */
  function toTex(raw) {
    let s = String(raw ?? '').trim();
    if (!s) return '';
    s = s.replace(/%/g, '\\%').replace(/#/g, '\\#').replace(/&/g, '\\&');
    // 填空横线先换成占位符（避免下划线被当成下标）
    s = s.replace(/_{2,}/g, ' @@BLANK@@ ');
    // 上标/下标字符（² ³ ₀ ₁ ₙ …）
    s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿˣⁱ]+/g, (m) => '^{' + [...m].map((c) => SUP[c] || c).join('') + '}');
    s = s.replace(/[₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙₓₐₑₒₕₖₗₘₚₛₜₔ]+/g, (m) => '_{' + [...m].map((c) => SUB[c] || c).join('') + '}');
    // 符号
    for (const [from, to] of SYMBOLS) s = s.split(from).join(to);
    // 三角函数/对数等正体
    s = s.replace(/(?<![A-Za-z\\])(arcsin|arccos|arctan|sin|cos|tan|cot|sec|csc|ln|log|exp)(?![A-Za-z])/g, (m) => '\\' + m + ' ');
    // lim(x→0) → \lim_{x\to 0}
    s = s.replace(/(?<![A-Za-z\\])lim\s*\(([^()]*)\)/g, (_, inner) => '\\lim_{' + inner + '} ');
    s = s.replace(/(?<![A-Za-z\\])lim(?![A-Za-z])/g, '\\lim ');
    // 处理 ^ / _ 后面的单 token
    s = normalizeCaretSub(s);
    // 根号
    s = convertSqrt(s);
    // 填空
    s = s.replace(/@@BLANK@@/g, '\\underline{\\quad\\quad}');
    return s;
  }

  function renderText(text, opts) {
    const katex = (opts && opts.katex) || (typeof window !== 'undefined' && window.katex ? window.katex : null);
    const segs = splitSegments(text);
    return segs.map((seg) => {
      if (!seg.math) return escHtml(seg.text);
      const trimmed = seg.text.trim();
      if (!trimmed) return escHtml(seg.text);
      if (!katex) return escHtml(seg.text);
      const lead = seg.text.slice(0, seg.text.length - seg.text.trimStart().length);
      const trail = seg.text.slice(seg.text.trimEnd().length);
      try {
        const html = katex.renderToString('\\displaystyle ' + toTex(trimmed), {
          throwOnError: true,
          displayMode: false,
          strict: 'ignore',
        });
        return escHtml(lead) + html + escHtml(trail);
      } catch (e) {
        return escHtml(seg.text);
      }
    }).join('');
  }

  return { splitSegments, toTex, renderText, escHtml };
});
