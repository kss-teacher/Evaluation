/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 순수 국어 정밀 교열 모듈 (spell-check.js)
 *
 * [역할]
 * - 기존 6중 검증(runSixGuards)·Phase H·생기부 기재요령과 완전히 분리된 독립 국어 교열 워크벤치(#spellCheckModal)
 * - 오직 국립국어원 한글 맞춤법 · 표준어 규정 · 문장 부호 규정에 따른 순수 국어 오류만 정밀 검수
 *   · 5대 카테고리: 오탈자·철자(typo) / 띄어쓰기(spacing) / 문장 부호·쉼표(punct) / 조사·어미 호응(grammar) / 중복·문장 구성(structure)
 *   · 음슴체 명사형 종결(~함., ~임., ~됨., ~감., ~나감.)은 100% 적법한 문체로 보호
 * - 2계층 하이브리드 엔진:
 *   · Layer 1: 즉시 로컬 확정 규칙 검사기 (0.01초 · API 0회 · 고확신 규칙만 선별)
 *   · Layer 2: 기존 Gemini API 연동 8명 배치 심층 국어 교열 (JSON 부분 패치 반환 · 중단 버튼 지원)
 * - 안전 장치 & 편의 기능:
 *   · [필수 교정](기본 체크) vs [참고·허용](기본 미체크) 2단계 분리로 검수 피로 최소화
 *   · 공백(␣)·문장 부호(,) 가시화 Diff 및 원문 위치 하이라이트 미리보기
 *   · AI 환각 원문 검증 가드(Ghost Issue Filter) + 학생 실명 자동 보호
 *   · 뒤쪽 인덱스부터 역순 비겹침 치환(applyPatchesToText)으로 문장 밀림·훼손 원천 차단
 *   · 나만의 예외 단어(무시 사전) 영구 보관(localStorage), '직접 수정한 학생만' 필터, 직전 적용 되돌리기(Undo), 리포트 복사
 */
(function (global) {
  'use strict';

  const IGNORE_STORAGE_KEY = 'ELEM_ASSESS_PROOFREAD_IGNORE_V1';
  const BATCH_SIZE = 8;
  const BATCH_DELAY_MS = 700;

  // =========================================================================
  // 1. 카테고리 · 심각도 · Layer 1 순수 국어 규칙 사전
  // =========================================================================
  const CATEGORY_META = Object.freeze({
    typo:      { label: '오탈자·철자',    cls: 'bg-rose-100 text-rose-800 border-rose-200' },
    spacing:   { label: '띄어쓰기',       cls: 'bg-sky-100 text-sky-800 border-sky-200' },
    punct:     { label: '문장 부호·쉼표', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
    grammar:   { label: '조사·어미 호응', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
    structure: { label: '중복·문장 구성', cls: 'bg-teal-100 text-teal-800 border-teal-200' }
  });

  // 고빈도 확정 오탈자·혼동 철자 사전 ([오타, 교정안, 근거, 심각도])
  const LOCAL_TYPO_RULES = Object.freeze([
    ['역활', '역할', '한글 맞춤법 — 표준어는 ‘역할’임', 'required'],
    ['되요', '돼요', '한글 맞춤법 — ‘되어요’의 준말은 ‘돼요’로 적음', 'required'],
    ['않됨', '안 됨', '한글 맞춤법 — 부정 부사 ‘안’은 ‘아니’의 준말로 띄어 씀(‘않’은 ‘아니하’의 준말)', 'required'],
    ['않되', '안 되', '한글 맞춤법 — 부정 부사 ‘안’을 쓰고 뒤의 용언과 띄어 씀', 'required'],
    ['않돼', '안 돼', '한글 맞춤법 — 부정 부사 ‘안’을 쓰고 ‘돼’와 띄어 씀', 'required'],
    ['어떻해', '어떻게', '표준어 규정 — 비표준어임(문맥에 따라 ‘어떻게’ 또는 ‘어떡해’로 적음)', 'required'],
    ['금새', '금세', '한글 맞춤법 — ‘금시에’의 준말은 ‘금세’로 적음', 'required'],
    ['몇일', '며칠', '한글 맞춤법 제27항 — 발음이 [며칠]이므로 ‘며칠’로 적음', 'required'],
    ['깨끗히', '깨끗이', '한글 맞춤법 제51항 — ‘-ㅅ’ 받침 뒤에는 ‘-이’로 적음', 'required'],
    ['일일히', '일일이', '한글 맞춤법 제51항 — ‘일일’ 뒤 부사형 접미사는 ‘-이’로 적음', 'required'],
    ['곰곰히', '곰곰이', '한글 맞춤법 제51항 — ‘곰곰이’가 표준어임', 'required'],
    ['번번히', '번번이', '한글 맞춤법 제51항 — ‘번번이’가 표준어임', 'required'],
    ['웬지', '왠지', '한글 맞춤법 — ‘왜인지’의 준말은 ‘왠지’로 적음', 'required'],
    ['희안하', '희한하', '표준어 규정 — ‘희한하다’가 표준어임', 'required'],
    ['어의없', '어이없', '표준어 규정 — ‘어이없다’가 표준어임', 'required'],
    ['어의 없', '어이 없', '표준어 규정 — ‘어이없다’가 표준어임(붙여 씀)', 'required'],
    ['설레임', '설렘', '표준어 규정 — ‘설레다’의 명사형은 ‘설렘’임', 'required'],
    ['오랫만', '오랜만', '한글 맞춤법 — ‘오래간만’의 준말은 ‘오랜만’임', 'required'],
    ['왠만하', '웬만하', '한글 맞춤법 — ‘웬만하다’가 표준어임', 'required'],
    ['부딛히', '부딪히', '한글 맞춤법 — ‘부딪히다’가 표준어임', 'required'],
    ['부딛치', '부딪치', '한글 맞춤법 — ‘부딪치다’가 표준어임', 'required'],
    ['뒤쳐지', '뒤처지', '한글 맞춤법 — ‘뒤처지다’가 표준어임', 'required'],
    ['뒷쳐지', '뒤처지', '한글 맞춤법 — ‘뒤처지다’가 표준어임', 'required'],
    ['갑짜기', '갑자기', '표준어 규정 — ‘갑자기’가 표준어임', 'required'],
    ['흐믓하', '흐뭇하', '표준어 규정 — ‘흐뭇하다’가 표준어임', 'required'],
    ['안절부절 못', '안절부절못', '국립국어원 표준국어대사전 — ‘안절부절못하다’는 한 단어로 붙여 씀', 'required'],
    ['케릭터', '캐릭터', '외래어 표기법 — ‘캐릭터’로 적음', 'required'],
    ['컨텐츠', '콘텐츠', '외래어 표기법 — ‘콘텐츠’로 적음', 'required'],
    ['오랜지', '오렌지', '외래어 표기법 — ‘오렌지’로 적음', 'required'],
    ['구지', '굳이', '한글 맞춤법 — 원형을 밝혀 ‘굳이’로 적음', 'required'],
    ['헷깔리', '헷갈리', '표준어 규정 — ‘헷갈리다’가 표준어임', 'required'],
    ['문안하', '무난하', '문맥 확인 — ‘어른께 인사하다’의 뜻이 아니라면 ‘무난하-’가 맞음', 'optional'],
    ['바램', '바람', '문맥 확인 — ‘색이 바래다’의 뜻이 아니라 ‘희망’의 뜻이면 ‘바람’이 맞음', 'optional']
  ]);

  // 명확한 이중 피동 교정 쌍
  const DOUBLE_PASSIVE_MAP = Object.freeze([
    ['되어지는', '되는'],
    ['되어지고', '되고'],
    ['되어지며', '되며'],
    ['되어졌', '됐'],
    ['되어짐', '됨'],
    ['보여지는', '보이는'],
    ['보여지고', '보이고'],
    ['보여지며', '보이며'],
    ['보여짐', '보임'],
    ['잊혀지는', '잊히는'],
    ['불려지는', '불리는'],
    ['쓰여지는', '쓰이는'],
    ['쓰여지고', '쓰이고']
  ]);

  // 연속 중복 검사에서 허용할 첩어·반복 허용 어절
  const ALLOWED_REPEAT_WORDS = new Set(['하나', '둘', '조금', '점점', '차근', '천천', '서로']);

  // 명백한 의미 중복 어구
  const REDUNDANT_WORD_PAIRS = Object.freeze([
    ['매우 아주', '매우', '의미가 겹치는 부사 중복 표현임'],
    ['아주 매우', '매우', '의미가 겹치는 부사 중복 표현임'],
    ['가장 제일', '가장', '의미가 겹치는 최상급 부사 중복 표현임'],
    ['제일 가장', '가장', '의미가 겹치는 최상급 부사 중복 표현임'],
    ['역전앞', '역전', '‘역전(驛前)’에 이미 ‘앞’의 뜻이 포함되어 있음'],
    ['과반수 이상', '과반수', '‘과반수’에 이미 ‘절반 이상’의 뜻이 포함되어 있음'],
    ['미리 예습', '예습', '‘예습’에 이미 ‘미리 공부함’의 뜻이 포함되어 있음'],
    ['다시 복습', '복습', '‘복습’에 이미 ‘다시 공부함’의 뜻이 포함되어 있음']
  ]);

  // =========================================================================
  // 2. 모듈 내부 상태 & 유틸리티
  // =========================================================================
  const scState = {
    scope: 'all',                // 'all' | 'edited' | 'checked'
    filterKey: 'all',            // 'all' | 'required' | 'optional' | 'typo' | 'spacing' | 'punct' | 'grammar' | 'structure'
    onlyWithIssues: true,
    showIgnoreManager: false,
    isRunning: false,
    abortRequested: false,
    lastRunMode: 'none',         // 'none' | 'local' | 'ai'
    results: [],                 // [{ rowId, idx, no, name, sourceText, isEdited, issues: [...] }]
    undoStack: [],               // [[{ rowId, prevFinal, prevChars, prevBytes, prevUpdatedAt }, ...]]
    ignoreSet: loadIgnoreSet()
  };

  let ctxResolver = null;
  let lastKnownCtx = null;
  let modalBound = false;
  let issueUidSeq = 1;

  function $(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    const wc = global.WorkspaceCommon;
    const resolved = (wc && typeof wc.resolveCtx === 'function')
      ? wc.resolveCtx(ctxOrGetter, ctxResolver)
      : (typeof ctxOrGetter === 'function' ? ctxOrGetter() : (ctxOrGetter || (typeof ctxResolver === 'function' ? ctxResolver() : null)));
    if (resolved) lastKnownCtx = resolved;
    return resolved || lastKnownCtx;
  }

  function escapeHtml(s) {
    if (global.WorkspaceCommon && typeof global.WorkspaceCommon.escapeHtml === 'function') {
      return global.WorkspaceCommon.escapeHtml(s);
    }
    if (global.ApiIO && typeof global.ApiIO.escapeHtml === 'function') {
      return global.ApiIO.escapeHtml(s);
    }
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function calcNeisBytes(ctx, text) {
    if (ctx && typeof ctx.calcNeisBytes === 'function') return ctx.calcNeisBytes(text);
    if (global.ApiIO && typeof global.ApiIO.calcNeisBytes === 'function') return global.ApiIO.calcNeisBytes(text);
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    return bytes;
  }

  function nowKst(ctx) {
    if (ctx && typeof ctx.nowKst === 'function') return ctx.nowKst();
    if (global.ApiIO && typeof global.ApiIO.nowKst === 'function') return global.ApiIO.nowKst();
    return new Date().toLocaleString('ko-KR');
  }

  function notify(ctx, msg, type = 'info') {
    if (ctx && typeof ctx.showToast === 'function') {
      ctx.showToast(msg, type);
      return;
    }
    if (global.ApiIO && typeof global.ApiIO.showToast === 'function') {
      global.ApiIO.showToast(msg, type);
    }
  }

  function checkLocked(ctx, actionName) {
    if (ctx && typeof ctx.guardLocked === 'function') return ctx.guardLocked(actionName);
    if (ctx && ctx.state && ctx.state.ws && ctx.state.ws.locked) {
      notify(ctx, `🔒 평가가 잠금 상태입니다. (${actionName} 불가)`, 'warn');
      return true;
    }
    return false;
  }

  function scheduleSync(ctx, immediate = false) {
    if (ctx && typeof ctx.markDirtyAndScheduleSync === 'function') {
      ctx.markDirtyAndScheduleSync(immediate);
    } else if (ctx && typeof ctx.saveLocal === 'function') {
      ctx.saveLocal();
    }
  }

  function copyTextSafe(text) {
    if (global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') {
      return global.ApiIO.copyTextSafe(text);
    }
    const ta = document.createElement('textarea');
    ta.value = String(text == null ? '' : text);
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  }

  // =========================================================================
  // 3. 예외 단어(무시 사전) 영구 보관
  // =========================================================================
  function loadIgnoreSet() {
    try {
      const raw = localStorage.getItem(IGNORE_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return new Set();
      return new Set(arr.map((w) => String(w || '').trim()).filter(Boolean));
    } catch (_) {
      return new Set();
    }
  }

  function saveIgnoreSet() {
    try {
      localStorage.setItem(IGNORE_STORAGE_KEY, JSON.stringify(Array.from(scState.ignoreSet)));
    } catch (_) {}
  }

  function normalizeIgnoreToken(raw) {
    return String(raw || '').replace(/^[.,!?'"‘’“”()\[\]\s]+|[.,!?'"‘’“”()\[\]\s]+$/g, '').trim();
  }

  function isIgnoredIssue(issue) {
    if (!issue || !scState.ignoreSet.size) return false;
    const rawOrig = String(issue.original || '').trim();
    const normOrig = normalizeIgnoreToken(rawOrig);
    if (!rawOrig && !normOrig) return false;
    if (scState.ignoreSet.has(rawOrig) || scState.ignoreSet.has(normOrig)) return true;
    // 예외 단어가 원문 조각과 완전히 일치하는 단어 단위 포함 여부 점검
    for (const word of scState.ignoreSet) {
      if (word.length >= 2 && (normOrig === word || rawOrig === word)) {
        return true;
      }
    }
    return false;
  }

  function addIgnoreWord(rawWord, ctx) {
    const token = normalizeIgnoreToken(rawWord);
    if (!token) return;
    scState.ignoreSet.add(token);
    saveIgnoreSet();

    // 현재 검수 결과에서 해당 단어와 일치하는 항목 즉시 제거
    scState.results.forEach((entry) => {
      entry.issues = entry.issues.filter((iss) => !isIgnoredIssue(iss));
    });
    renderModalBody(ctx);
    notify(ctx, `🛡️ ‘${token}’을(를) 예외 단어 사전에 등록했습니다.`, 'info');
  }

  function removeIgnoreWord(word, ctx) {
    if (!scState.ignoreSet.has(word)) return;
    scState.ignoreSet.delete(word);
    saveIgnoreSet();
    renderIgnoreManager();
    notify(ctx, `‘${word}’을(를) 예외 단어 사전에서 삭제했습니다.`, 'info');
  }

  // =========================================================================
  // 4. 공백(␣) · 쉼표(,) 가시화 Diff 및 역순 패치 엔진
  // =========================================================================
  function visualizeWhitespaceAndPunct(str, isRemoved) {
    const src = String(str == null ? '' : str);
    if (!src) {
      return isRemoved
        ? '<span class="px-1 rounded bg-slate-100 text-slate-400 text-[10px]">(없음)</span>'
        : '<span class="px-1 rounded bg-slate-100 text-slate-400 text-[10px]">(삭제)</span>';
    }
    let out = '';
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === ' ' || ch === '\u00A0') {
        const cls = isRemoved
          ? 'bg-rose-200/90 text-rose-800 line-through'
          : 'bg-emerald-200/90 text-emerald-900';
        out += `<span class="inline-block px-0.5 rounded text-[11px] font-black leading-none ${cls}" title="띄어쓰기(공백)">␣</span>`;
      } else if (/[,.·!?()\[\]"'‘’“”;:]/.test(ch)) {
        const cls = isRemoved
          ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
          : 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300';
        out += `<span class="inline-block px-0.5 rounded font-black ${cls}">${escapeHtml(ch)}</span>`;
      } else {
        out += escapeHtml(ch);
      }
    }
    return out;
  }

  /**
   * 공백(␣)과 문장 부호를 명확하게 강조하는 원문 → 교정안 인라인 Diff HTML 생성
   */
  function renderSpaceVisibleDiff(original, suggested) {
    const a = String(original == null ? '' : original);
    const b = String(suggested == null ? '' : suggested);
    const beforeHtml = visualizeWhitespaceAndPunct(a, true);
    const afterHtml = visualizeWhitespaceAndPunct(b, false);
    return `<span class="inline-flex flex-wrap items-center gap-1.5 font-semibold">
      <span class="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 line-through decoration-rose-400/70">${beforeHtml}</span>
      <span class="text-slate-400 font-black">→</span>
      <span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">${afterHtml}</span>
    </span>`;
  }

  /**
   * 원문 뒤쪽 인덱스부터 역순 비겹침 치환 (앞쪽 공백 변화로 뒤쪽 인덱스가 밀리는 사고 원천 차단)
   */
  function applyPatchesToText(sourceText, patches) {
    const base = String(sourceText == null ? '' : sourceText);
    if (!Array.isArray(patches) || !patches.length) {
      return { text: base, appliedCount: 0, skippedCount: 0 };
    }

    const valid = patches
      .filter((p) => p && p.patchable !== false && Number.isInteger(p.start) && Number.isInteger(p.end) && p.start >= 0 && p.end >= p.start && p.end <= base.length)
      .sort((a, b) => (b.start - a.start) || (b.end - a.end));

    let out = base;
    let lastAppliedStart = base.length + 1;
    let appliedCount = 0;
    let skippedCount = 0;

    for (const p of valid) {
      if (p.end > lastAppliedStart) {
        skippedCount++;
        continue;
      }
      if (out.slice(p.start, p.end) !== p.original) {
        skippedCount++;
        continue;
      }
      out = out.slice(0, p.start) + String(p.suggested == null ? '' : p.suggested) + out.slice(p.end);
      lastAppliedStart = p.start;
      appliedCount++;
    }

    return { text: out, appliedCount, skippedCount };
  }

  function buildHighlightedSourceHtml(sourceText, issues) {
    const text = String(sourceText == null ? '' : sourceText);
    const active = (issues || [])
      .filter((iss) => iss.patchable !== false && Number.isInteger(iss.start) && Number.isInteger(iss.end) && iss.start >= 0 && iss.end <= text.length && iss.end > iss.start)
      .sort((a, b) => (a.start - b.start) || ((b.severity === 'required') - (a.severity === 'required')));

    let cursor = 0;
    let html = '';
    for (const iss of active) {
      if (iss.start < cursor) continue;
      if (iss.start > cursor) {
        html += escapeHtml(text.slice(cursor, iss.start));
      }
      const chunk = text.slice(iss.start, iss.end);
      const visChunk = chunk.replace(/ /g, '␣');
      const hlCls = iss.checked
        ? (iss.severity === 'required'
          ? 'bg-rose-100 text-rose-900 border-b-2 border-rose-500'
          : 'bg-amber-100 text-amber-900 border-b-2 border-amber-500')
        : 'bg-slate-100 text-slate-500 border-b border-dashed border-slate-400';
      html += `<mark class="px-0.5 rounded font-bold ${hlCls}" title="${escapeHtml(iss.reason || '')}">${escapeHtml(visChunk)}</mark>`;
      cursor = iss.end;
    }
    if (cursor < text.length) {
      html += escapeHtml(text.slice(cursor));
    }
    return html || '<span class="text-slate-400">(빈 문장)</span>';
  }

  function rangesOverlap(a, b) {
    if (!Number.isInteger(a.start) || !Number.isInteger(b.start)) return false;
    return a.start < b.end && b.start < a.end;
  }

  function makeIssue(fields) {
    const severity = fields.severity === 'optional' ? 'optional' : 'required';
    const patchable = fields.patchable !== false;
    return {
      uid: `sc_${issueUidSeq++}`,
      source: fields.source || 'local',
      category: CATEGORY_META[fields.category] ? fields.category : 'typo',
      severity,
      original: String(fields.original == null ? '' : fields.original),
      suggested: String(fields.suggested == null ? '' : fields.suggested),
      start: Number.isInteger(fields.start) ? fields.start : -1,
      end: Number.isInteger(fields.end) ? fields.end : -1,
      reason: String(fields.reason || '').trim(),
      patchable,
      checked: patchable && severity === 'required'
    };
  }

  // =========================================================================
  // 5. Layer 1: 즉시 로컬 순수 국어 규칙 검사기 (0.01초 · API 0회)
  // =========================================================================
  function checkBalancedPairs(text) {
    const pairs = [
      { open: '(', close: ')', label: '소괄호 ()' },
      { open: '[', close: ']', label: '대괄호 []' },
      { open: '“', close: '”', label: '큰따옴표 “”' },
      { open: '‘', close: '’', label: '작은따옴표 ‘’' }
    ];
    const found = [];
    pairs.forEach(({ open, close, label }) => {
      let depth = 0;
      let broken = false;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === open) depth++;
        else if (text[i] === close) {
          depth--;
          if (depth < 0) broken = true;
        }
      }
      if (broken || depth !== 0) {
        found.push(makeIssue({
          source: 'local',
          category: 'punct',
          severity: 'required',
          original: label,
          suggested: '짝 확인 필요',
          start: -1,
          end: -1,
          patchable: false,
          reason: `문장 부호 규정 — ${label}의 여닫는 짝이 맞지 않음 (직접 수정 필요)`
        }));
      }
    });
    const straightDouble = (text.match(/"/g) || []).length;
    if (straightDouble % 2 !== 0) {
      found.push(makeIssue({
        source: 'local',
        category: 'punct',
        severity: 'required',
        original: '큰따옴표(")',
        suggested: '짝 확인 필요',
        start: -1,
        end: -1,
        patchable: false,
        reason: '문장 부호 규정 — 큰따옴표(")의 개수가 홀수여서 짝이 맞지 않음 (직접 수정 필요)'
      }));
    }
    return found;
  }

  function runLocalGrammarScan(sourceText, ignoreSet = scState.ignoreSet) {
    const text = String(sourceText == null ? '' : sourceText);
    if (!text.trim()) return [];
    const issues = [];

    const pushIfNew = (cand) => {
      if (cand.original && ignoreSet && ignoreSet.size) {
        const norm = normalizeIgnoreToken(cand.original);
        if (ignoreSet.has(cand.original) || ignoreSet.has(norm)) return;
      }
      if (cand.patchable && cand.original === cand.suggested) return;
      if (cand.patchable && issues.some((x) => x.patchable && rangesOverlap(x, cand))) return;
      issues.push(cand);
    };

    const scanRegex = (regex, buildFn) => {
      regex.lastIndex = 0;
      let m;
      while ((m = regex.exec(text)) !== null) {
        const built = buildFn(m);
        if (built) pushIfNew(makeIssue(built));
        if (m[0].length === 0) regex.lastIndex++;
      }
    };

    // 1) 고빈도 확정 오탈자 · 혼동 철자
    LOCAL_TYPO_RULES.forEach(([bad, fix, reason, sev]) => {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(bad, from);
        if (idx === -1) break;
        pushIfNew(makeIssue({
          source: 'local',
          category: 'typo',
          severity: sev,
          original: bad,
          suggested: fix,
          start: idx,
          end: idx + bad.length,
          reason
        }));
        from = idx + bad.length;
      }
    });

    // 2) 보조용언 붙여쓰기 필수 규정 (-아/어 하다, -아/어 지다)
    scanRegex(
      /(궁금해|기뻐|슬퍼|좋아|싫어|고마워|부러워|아쉬워|두려워|즐거워|재미있어|흥미로워|신기해|뿌듯해|자랑스러워|예뻐|귀여워|속상해|억울해|어색해|어려워|힘들어|무서워|편해|불편해|익숙해|자연스러워)\s+(하|한|함|했|하여|하고|하며|해)/g,
      (m) => ({
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: `${m[1]}${m[2]}`,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제47항 — ‘-아/어하다’ 결합형은 반드시 붙여 씀'
      })
    );
    scanRegex(
      /(지워|이루어|이뤄|만들어|달라|좋아|나빠|커|작아|길어|짧아|밝아|어두워|빨라|느려|높아|낮아|깊어|넓어|좁아|많아|적어|예뻐|익숙해|자연스러워|친해|편해|가까워|멀어)\s+(지|진|짐|졌|져|지고|지며|질|지면)/g,
      (m) => ({
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: `${m[1]}${m[2]}`,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제47항 — ‘-아/어지다’ 결합형은 반드시 붙여 씀'
      })
    );

    // 3) 고빈도 의존명사 띄어쓰기 확실 오류
    scanRegex(/(할|볼|갈|알|될|줄|쓸|올|낼|둘|들|펼|길|살|을)\s*수\s*(있|없)/g, (m) => {
      const target = `${m[1]} 수 ${m[2]}`;
      if (m[0] === target) return null;
      return {
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: target,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제42항 — 의존 명사 ‘수’는 앞뒤 말과 띄어 씀'
      };
    });
    scanRegex(/(것)(같)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: '것 같',
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 의존 명사 ‘것’과 뒤의 용언 ‘같다’는 띄어 씀'
    }));
    scanRegex(/(거)(같)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: '거 같',
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 의존 명사 ‘거’와 뒤의 용언은 띄어 씀'
    }));
    scanRegex(
      /(하는|있는|없는|되는|보는|가는|오는|주는|쓰는|읽는|듣는|배운|느낀|찾은|만든|익힌|할|한|될|된|볼|본|인)(것)(?=[을를이가은는도만과와에의로\s.,!?]|$)/g,
      (m) => ({
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: `${m[1]} 것`,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제42항 — 의존 명사 ‘것’은 앞말과 띄어 씀'
      })
    );
    scanRegex(/(뿐만|뿐)(아니라)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} 아니라`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 조사 ‘뿐만’·‘뿐’ 뒤의 ‘아니라’는 띄어 씀'
    }));
    scanRegex(
      /(있을|없을|할|갈|볼|올|될|쓸|들을|읽을|찾을|배울|느낄|만들|풀|어릴)(때)(?=[\s.,!?가은는도만에을를]|$)/g,
      (m) => ({
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: `${m[1]} 때`,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제42항 — 명사 ‘때’는 앞 관형어와 띄어 씀'
      })
    );
    scanRegex(/(할|볼|갈|알|될|쓸|읽을|들을|풀|만들)(줄)(?=\s*(?:알|모르))/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} 줄`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 의존 명사 ‘줄’은 앞말과 띄어 씀'
    }));
    scanRegex(/(한|두|세|네|몇)(번)(씩|이상|이하|만에)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} 번${m[3]}`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제43항 — 횟수를 나타내는 단위 명사 ‘번’은 앞말과 띄어 씀'
    }));

    // 4) 기계적 문장 부호 · 쉼표 · 공백 오류
    scanRegex(/ {2,}/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: ' ',
      start: m.index,
      end: m.index + m[0].length,
      reason: '띄어쓰기 규정 — 연속된 중복 공백을 한 칸으로 줄임'
    }));
    scanRegex(/(?:\.{2,}|,{2,}|,\.|\.,)/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: m[0].includes('.') ? '.' : ',',
      start: m.index,
      end: m.index + m[0].length,
      reason: '문장 부호 규정 — 중복되거나 잘못 붙은 문장 부호 정리'
    }));
    scanRegex(/ +([,.!?])/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: m[1],
      start: m.index,
      end: m.index + m[0].length,
      reason: '문장 부호 규정 — 마침표·쉼표 등 문장 부호는 앞말에 붙여 씀'
    }));
    scanRegex(/([,.])([가-힣])/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} ${m[2]}`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '문장 부호 규정 — 마침표·쉼표 뒤 한글 문장은 한 칸 띄어 씀'
    }));
    scanRegex(/(^|\s)(및|또는|혹은),\s+/g, (m) => {
      const start = m.index + m[1].length;
      const orig = m[0].slice(m[1].length);
      return {
        source: 'local',
        category: 'punct',
        severity: 'required',
        original: orig,
        suggested: `${m[2]} `,
        start,
        end: start + orig.length,
        reason: `문장 부호 규정 — 접속어 ‘${m[2]}’ 뒤에는 쉼표를 쓰지 않음`
      };
    });
    scanRegex(/(^|[.!?]\s+)(그리고|그러나|따라서|그러므로|하지만|그래서|또한),\s+/g, (m) => {
      const start = m.index + m[1].length;
      const orig = m[0].slice(m[1].length);
      return {
        source: 'local',
        category: 'punct',
        severity: 'optional',
        original: orig,
        suggested: `${m[2]} `,
        start,
        end: start + orig.length,
        reason: `문장 부호 규정 — 문장 첫머리 접속 부사 ‘${m[2]}’ 뒤 쉼표는 원칙적으로 쓰지 않으나, 휴지·강조가 필요하면 허용됨`
      };
    });
    if (/[가-힣]$/.test(text.trimEnd())) {
      const trimmedEnd = text.trimEnd();
      const lastPos = trimmedEnd.length - 1;
      pushIfNew(makeIssue({
        source: 'local',
        category: 'punct',
        severity: 'required',
        original: trimmedEnd[lastPos],
        suggested: `${trimmedEnd[lastPos]}.`,
        start: lastPos,
        end: lastPos + 1,
        reason: '문장 부호 규정 — 문장 끝에는 마침표(.)를 찍어 마무리함'
      }));
    }

    // 5) 조사·어미 호응 (명확한 이중 피동 · 조사 중복)
    DOUBLE_PASSIVE_MAP.forEach(([bad, fix]) => {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(bad, from);
        if (idx === -1) break;
        pushIfNew(makeIssue({
          source: 'local',
          category: 'grammar',
          severity: 'required',
          original: bad,
          suggested: fix,
          start: idx,
          end: idx + bad.length,
          reason: '어법 교정 — 불필요한 이중 피동 표현을 바른 표현으로 고침'
        }));
        from = idx + bad.length;
      }
    });
    scanRegex(/(을를|를을|은는|는은)/g, (m) => ({
      source: 'local',
      category: 'grammar',
      severity: 'required',
      original: m[0],
      suggested: '조사 1개만 남김',
      start: m.index,
      end: m.index + m[0].length,
      patchable: false,
      reason: '조사 중복 오류 — 앞말 받침에 맞춰 조사 하나만 남겨야 함 (직접 수정 필요)'
    }));

    // 6) 같은 어절 연속 반복 & 의미 중복 어구
    scanRegex(/([가-힣]{2,})\s+\1(?=\s|[.,!?]|$)/g, (m) => {
      if (ALLOWED_REPEAT_WORDS.has(m[1])) return null;
      return {
        source: 'local',
        category: 'structure',
        severity: 'required',
        original: m[0],
        suggested: m[1],
        start: m.index,
        end: m.index + m[0].length,
        reason: `중복 표현 — 같은 어절 ‘${m[1]}’이(가) 연속으로 반복됨`
      };
    });
    REDUNDANT_WORD_PAIRS.forEach(([bad, fix, reason]) => {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(bad, from);
        if (idx === -1) break;
        pushIfNew(makeIssue({
          source: 'local',
          category: 'structure',
          severity: 'optional',
          original: bad,
          suggested: fix,
          start: idx,
          end: idx + bad.length,
          reason
        }));
        from = idx + bad.length;
      }
    });

    // 7) 괄호 · 따옴표 짝 불일치 (수동 확인 항목)
    checkBalancedPairs(text).forEach(pushIfNew);

    return issues.sort((a, b) => {
      const aPos = a.start >= 0 ? a.start : 999999;
      const bPos = b.start >= 0 ? b.start : 999999;
      return aPos - bPos;
    });
  }

  // =========================================================================
  // 6. Layer 2: AI 순수 국립국어원 심층 교열 & 환각 원문 검증 가드
  // =========================================================================
  function collectProtectedNames(ws) {
    const names = new Set();
    const rows = (ws && ws.tab1Rows) || [];
    rows.forEach((r) => {
      const raw = String((r && r['이름']) || '').trim();
      if (!raw) return;
      names.add(raw);
      if (/^[가-힣]{3,}$/.test(raw)) names.add(raw.slice(1));
    });
    scState.ignoreSet.forEach((w) => names.add(w));
    return Array.from(names).slice(0, 80);
  }

  function buildAiGrammarPrompt(batchEntries, protectedNames) {
    const systemInstruction = `당신은 국립국어원 규범에 정통한 대한민국 최고 수준의 순수 한국어 교열 전문가다.
[핵심 원칙 — 오직 순수 국어 문법·맞춤법·띄어쓰기·문장 부호만 검사]
- 생기부 기재요령, 금지어, 교사체 순화, 글자수 기준(80~120자/220자), 긍정·부정 톤 평가, 문체 취향 교정은 절대 하지 마라.
- [명사형 종결(음슴체) 100% 적법 보호]: ‘~함.’, ‘~임.’, ‘~됨.’, ‘~감.’, ‘~보임.’, ‘~나감.’, ‘~돋보임.’, ‘~기대됨.’ 등 명사형 어미로 끝나는 문장은 국립국어원 문장 부호 해설서에서 정식 인정하는 올바른 문체이므로 절대 종결 오류로 지적하거나 ‘~습니다.’, ‘~해요.’, ‘~한다.’로 바꾸라고 제안하지 마라.
- [전체 문장 재작성 금지]: 오직 틀린 최소 조각(original)과 교정 조각(suggested)만 반환하라.
- [필수(required) vs 참고(optional) 정밀 구분]:
  - required: 명백한 오탈자, 혼동 철자(로서/로써, -던/-든, 안/않, 되/돼, 맞히다/맞추다, 늘이다/늘리다, 가르치다/가리키다, 벌이다/벌리다 등), 필수 띄어쓰기 오류(의존명사·단위명사·조사·-아/어지다·-아/어하다), 쉼표/부호 오용, 조사·어미 호응 불일치, 이중 피동, 단어 누락/중복, 명백한 비문
  - optional: 한글 맞춤법 제47항 보조용언(띄어 씀 원칙·붙여 씀 허용), 합성 교육·체험 용어(민주 시민 교육 / 민주시민교육), 문두 접속어 쉼표처럼 복수 허용이 가능하거나 문맥상 선택적인 사항
- [category 값]: 오직 "typo", "spacing", "punct", "grammar", "structure" 중 하나만 사용하라.
- [환각 절대 금지]: original은 반드시 입력 원문에 한 글자도 다르지 않게 정확히 존재해야 하며, 위치가 중복될 수 있으므로 contextBefore(바로 앞 1~5자)와 contextAfter(바로 뒤 1~5자)를 반드시 채워라.
- 오류가 없는 학생은 issues를 빈 배열 []로 반환하라.`;

    const protectedLine = protectedNames.length
      ? `[보호 고유명사·예외 단어 — 오타로 지적 금지]\n${protectedNames.join(', ')}\n\n`
      : '';

    const itemsText = batchEntries
      .map((e) => JSON.stringify({ id: e.rowId, text: e.sourceText }))
      .join('\n');

    const prompt = `${protectedLine}[교열 대상 학생 문장 목록]
${itemsText}

반드시 아래 JSON 스키마로만 응답하라:
{"results":[{"id":"학생id","issues":[{"category":"typo|spacing|punct|grammar|structure","severity":"required|optional","original":"원문의 틀린 최소 조각","suggested":"교정 조각","contextBefore":"바로 앞 1~5자","contextAfter":"바로 뒤 1~5자","reason":"국립국어원 규범 근거 1줄"}]}]}`;

    return {
      systemInstruction,
      prompt,
      responseMimeType: 'application/json',
      temperature: 0.1
    };
  }

  function parseAiJsonSafely(rawText) {
    const cleaned = String(rawText || '').replace(/```json|```/gi, '').trim();
    if (!cleaned) return [];
    const tryParse = (s) => {
      try { return JSON.parse(s); } catch (_) { return null; }
    };
    let parsed = tryParse(cleaned);
    if (!parsed) {
      const mObj = cleaned.match(/\{[\s\S]*\}/);
      if (mObj) parsed = tryParse(mObj[0]);
    }
    if (!parsed) {
      const mArr = cleaned.match(/\[[\s\S]*\]/);
      if (mArr) parsed = tryParse(mArr[0]);
    }
    if (parsed && Array.isArray(parsed.results)) return parsed.results;
    if (Array.isArray(parsed)) return parsed;
    return [];
  }

  /**
   * AI 환각 원문 검증 가드 (Ghost Issue Filter) + 위치 정밀 매칭 + 음슴체 보호 가드
   */
  function locateOriginalExact(sourceText, original, ctxBefore, ctxAfter) {
    if (!original || !sourceText.includes(original)) return -1;

    const first = sourceText.indexOf(original);
    const second = sourceText.indexOf(original, first + 1);
    if (second === -1) return first; // 원문에 유일하게 1곳 존재

    const cb = String(ctxBefore || '');
    const ca = String(ctxAfter || '');

    if (cb && ca) {
      const combo = `${cb}${original}${ca}`;
      const idx = sourceText.indexOf(combo);
      if (idx !== -1 && sourceText.indexOf(combo, idx + 1) === -1) return idx + cb.length;
    }
    if (cb) {
      const combo = `${cb}${original}`;
      const idx = sourceText.indexOf(combo);
      if (idx !== -1 && sourceText.indexOf(combo, idx + 1) === -1) return idx + cb.length;
    }
    if (ca) {
      const combo = `${original}${ca}`;
      const idx = sourceText.indexOf(combo);
      if (idx !== -1 && sourceText.indexOf(combo, idx + 1) === -1) return idx;
    }
    return -1; // 위치가 모호하면 안전하게 폐기
  }

  function isInvalidEumseumOverride(orig, sugg) {
    const o = String(orig || '').trim();
    const s = String(sugg || '').trim();
    if (!o || !s) return false;
    return /(?:함|임|됨|감|봄|옴|냄|씀|짐)\.?$/.test(o) &&
      /(?:합니다|습니다|해요|이에요|예요|입니다|한다|된다|이다)\.?$/.test(s);
  }

  function mergeLayerIssues(localIssues, aiRawIssues, sourceText) {
    const merged = [...localIssues];

    (Array.isArray(aiRawIssues) ? aiRawIssues : []).forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const original = String(raw.original == null ? '' : raw.original);
      const suggested = String(raw.suggested == null ? '' : raw.suggested);
      if (!original || original === suggested) return;
      if (isInvalidEumseumOverride(original, suggested)) return;

      const start = locateOriginalExact(sourceText, original, raw.contextBefore, raw.contextAfter);
      if (start === -1) return; // 원문에 없거나 위치 모호 -> 환각 폐기
      const end = start + original.length;

      const aiIssue = makeIssue({
        source: 'ai',
        category: CATEGORY_META[raw.category] ? raw.category : 'grammar',
        severity: raw.severity === 'optional' ? 'optional' : 'required',
        original,
        suggested,
        start,
        end,
        reason: String(raw.reason || '국립국어원 규범 기준 확인 권장').trim()
      });

      if (isIgnoredIssue(aiIssue)) return;

      // Layer 1 결과와 구간 겹침 시 중복 병합 (더 상세한 설명 + 높은 심각도 유지)
      const dupIdx = merged.findIndex((x) => x.patchable && rangesOverlap(x, aiIssue));
      if (dupIdx !== -1) {
        const existing = merged[dupIdx];
        if (existing.original === aiIssue.original && existing.suggested === aiIssue.suggested) {
          if (aiIssue.reason.length > existing.reason.length) {
            existing.reason = aiIssue.reason;
          }
          if (existing.severity === 'required' || aiIssue.severity === 'required') {
            existing.severity = 'required';
            existing.checked = true;
          }
          existing.source = 'both';
        }
        return;
      }

      merged.push(aiIssue);
    });

    return merged.sort((a, b) => {
      const aPos = a.start >= 0 ? a.start : 999999;
      const bPos = b.start >= 0 ? b.start : 999999;
      return aPos - bPos;
    });
  }

  // =========================================================================
  // 7. 검수 대상 추출 · Layer 1 / Layer 2 실행 컨트롤러
  // =========================================================================
  function collectScopeEntries(ctx, scope = scState.scope) {
    if (!ctx || !ctx.state || !ctx.state.ws) return [];
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();

    const ws = ctx.state.ws;
    const rows1 = ws.tab1Rows || [];
    const rows2 = ws.tab2Rows || [];
    const out = [];

    rows2.forEach((r2, idx) => {
      const r1 = rows1[idx] || {};
      const aiTxt = String(r2['AI 중간 결과값'] || '').trim();
      const finalTxt = String(r2['최종 출력본(교사 수정)'] || '').trim();
      const sourceText = finalTxt || aiTxt;
      if (!sourceText) return;

      const isEdited = Boolean(finalTxt && finalTxt !== aiTxt);
      if (scope === 'edited' && !isEdited) return;
      if (scope === 'checked' && !r1._checked) return;

      out.push({
        rowId: r2._id,
        idx,
        no: r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : idx + 1,
        name: String(r2['이름'] || '').trim() || '(이름 없음)',
        sourceText,
        isEdited,
        issues: []
      });
    });

    return out;
  }

  function updateProgress(pct, label, visible = true) {
    const wrap = $('scProgressWrap');
    if (wrap) wrap.classList.toggle('hidden', !visible);
    if ($('scProgressBar')) $('scProgressBar').style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if ($('scProgressPct')) $('scProgressPct').textContent = `${Math.round(pct)}%`;
    if ($('scProgressLabel')) $('scProgressLabel').textContent = label || '';
  }

  function setRunningUi(running) {
    scState.isRunning = running;
    const localBtn = $('scRunLocalBtn');
    const aiBtn = $('scRunAiBtn');
    const abortBtn = $('scAbortAiBtn');
    if (localBtn) localBtn.disabled = running;
    if (aiBtn) aiBtn.disabled = running;
    if (abortBtn) abortBtn.classList.toggle('hidden', !running);
  }

  function executeLocalScan(ctx) {
    const entries = collectScopeEntries(ctx, scState.scope);
    if (!entries.length) {
      scState.results = [];
      scState.lastRunMode = 'local';
      renderModalBody(ctx);
      notify(ctx, '선택한 범위에 검수할 평가문이 없습니다.', 'warn');
      return [];
    }

    entries.forEach((e) => {
      e.issues = runLocalGrammarScan(e.sourceText, scState.ignoreSet);
    });
    scState.results = entries;
    scState.lastRunMode = 'local';
    scState.filterKey = 'all';
    updateProgress(100, `⚡ 즉시 규칙 점검 완료 (${entries.length}명)`, true);
    renderModalBody(ctx);

    const totalFound = entries.reduce((sum, e) => sum + e.issues.length, 0);
    notify(ctx, `⚡ 즉시 규칙 점검 완료: ${entries.length}명 중 총 ${totalFound}건 발견`, totalFound ? 'info' : 'success');
    return entries;
  }

  async function runAiGrammarScan(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || scState.isRunning) return;

    const conn = ctx.state.conn || {};
    if (conn.aiEngine === 'gemini_neon_bridge') {
      notify(ctx, 'Gemini Neon 브릿지 모드에서는 심층 자동 호출이 제한됩니다. [⚡ 즉시 규칙 점검]을 사용하시거나 [🔑 GAS·AI]에서 직접 키 모드를 선택해 주세요.', 'warn');
      return;
    }
    if (!conn.gasUrl && !conn.apiKey) {
      notify(ctx, 'GAS URL 또는 Gemini API Key가 연결되지 않았습니다. [⚡ 즉시 규칙 점검]은 API 없이 지금 바로 작동합니다.', 'warn');
      return;
    }

    const entries = collectScopeEntries(ctx, scState.scope);
    if (!entries.length) {
      notify(ctx, '선택한 범위에 검수할 평가문이 없습니다.', 'warn');
      return;
    }

    // 1단계: 로컬 규칙 선스캔으로 즉시 결과 표시
    entries.forEach((e) => {
      e.issues = runLocalGrammarScan(e.sourceText, scState.ignoreSet);
    });
    scState.results = entries;
    scState.lastRunMode = 'ai';
    scState.filterKey = 'all';
    scState.abortRequested = false;
    setRunningUi(true);
    renderModalBody(ctx);

    const protectedNames = collectProtectedNames(ctx.state.ws);
    const totalBatches = Math.ceil(entries.length / BATCH_SIZE);
    const myEpoch = ctx.state.workspaceEpoch;
    let failedBatches = 0;

    try {
      for (let b = 0; b < totalBatches; b++) {
        if (scState.abortRequested || myEpoch !== ctx.state.workspaceEpoch) break;

        const batch = entries.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        const doneBefore = b * BATCH_SIZE;
        const pct = Math.round(((doneBefore + batch.length) / entries.length) * 100);
        updateProgress(pct, `🔬 심층 국어 교열 중... ${doneBefore + batch.length}/${entries.length}명 (배치 ${b + 1}/${totalBatches})`, true);

        const promptSpec = buildAiGrammarPrompt(batch, protectedNames);
        const res = await ctx.callGasApi('callGemini', promptSpec);

        if (scState.abortRequested || myEpoch !== ctx.state.workspaceEpoch) break;

        if (res && res.ok && res.text) {
          const parsedResults = parseAiJsonSafely(res.text);
          const mapById = new Map();
          parsedResults.forEach((item) => {
            if (item && item.id != null) {
              mapById.set(String(item.id), Array.isArray(item.issues) ? item.issues : []);
            }
          });

          batch.forEach((entry) => {
            const aiList = mapById.get(String(entry.rowId)) || [];
            entry.issues = mergeLayerIssues(entry.issues, aiList, entry.sourceText);
          });
          renderModalBody(ctx);
        } else {
          failedBatches++;
        }

        if (b < totalBatches - 1 && !scState.abortRequested) {
          await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY_MS));
        }
      }
    } finally {
      setRunningUi(false);
    }

    const totalFound = entries.reduce((sum, e) => sum + e.issues.length, 0);
    const reqFound = entries.reduce((sum, e) => sum + e.issues.filter((i) => i.severity === 'required').length, 0);
    if (scState.abortRequested) {
      updateProgress(100, `⏹ 교열 중단됨 (현재까지 ${totalFound}건 발견 · 필수 ${reqFound}건)`, true);
      notify(ctx, '⏹ 심층 국어 교열을 중단했습니다. 지금까지 점검된 결과는 그대로 적용할 수 있습니다.', 'warn');
    } else if (failedBatches > 0) {
      updateProgress(100, `⚠️ 일부 배치(${failedBatches}/${totalBatches}) 호출 실패 · 로컬 결과 포함 ${totalFound}건`, true);
      notify(ctx, `일부 배치 호출에 실패했습니다(${failedBatches}건). 성공한 결과와 즉시 규칙 결과는 정상 표시됩니다.`, 'warn');
    } else {
      updateProgress(100, `✅ 심층 국어 교열 완료 (${entries.length}명 · 총 ${totalFound}건 · 필수 ${reqFound}건)`, true);
      notify(ctx, `🔬 순수 국어 심층 교열 완료! 필수 교정 ${reqFound}건 / 전체 ${totalFound}건`, totalFound ? 'success' : 'info');
    }
    renderModalBody(ctx);
  }

  // =========================================================================
  // 8. 역순 패치 적용 · 되돌리기(Undo) · 리포트 복사
  // =========================================================================
  function syncTab2AfterPatch(ctx) {
    if (typeof ctx.revalidateAllTab2Rows === 'function') {
      ctx.revalidateAllTab2Rows(true);
    }
    if (global.Tab2Review && typeof global.Tab2Review.renderTab2 === 'function') {
      global.Tab2Review.renderTab2(ctx);
    } else if (typeof ctx.renderTab2 === 'function') {
      ctx.renderTab2();
    }
    scheduleSync(ctx, false);
  }

  function applyIssuesForEntries(ctx, targetEntries) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (checkLocked(ctx, '국어 교열 적용')) return;

    const rows2 = ctx.state.ws.tab2Rows || [];
    const undoBatch = [];
    let totalApplied = 0;
    let totalSkipped = 0;
    let touchedStudents = 0;

    targetEntries.forEach((entry) => {
      const checkedIssues = entry.issues.filter((iss) => iss.checked && iss.patchable !== false);
      if (!checkedIssues.length) return;

      const r2 = rows2.find((r) => r._id === entry.rowId);
      if (!r2) return;

      const prevFinal = String(r2['최종 출력본(교사 수정)'] || '');
      const baseText = prevFinal || String(r2['AI 중간 결과값'] || '');
      const res = applyPatchesToText(baseText, checkedIssues);

      if (res.appliedCount > 0 && res.text !== baseText) {
        undoBatch.push({
          rowId: r2._id,
          prevFinal,
          prevChars: r2['글자수'],
          prevBytes: r2['나이스 바이트'],
          prevUpdatedAt: r2['최종 수정일시'] || ''
        });
        r2['최종 출력본(교사 수정)'] = res.text;
        r2['글자수'] = res.text.length;
        r2['나이스 바이트'] = calcNeisBytes(ctx, res.text);
        r2['최종 수정일시'] = nowKst(ctx);

        // 모달 내 학생 상태를 최신 텍스트로 갱신하고 적용 완료된 항목 제거
        entry.sourceText = res.text;
        entry.isEdited = res.text.trim() !== String(r2['AI 중간 결과값'] || '').trim();
        entry.issues = runLocalGrammarScan(res.text, scState.ignoreSet);

        totalApplied += res.appliedCount;
        totalSkipped += res.skippedCount;
        touchedStudents++;
      } else {
        totalSkipped += res.skippedCount;
      }
    });

    if (!touchedStudents) {
      notify(ctx, '적용할 체크 항목이 없거나 원문과 이미 일치합니다.', 'warn');
      return;
    }

    scState.undoStack.push(undoBatch);
    if (scState.undoStack.length > 10) scState.undoStack.shift();

    syncTab2AfterPatch(ctx);
    renderModalBody(ctx);

    const skipHint = totalSkipped > 0 ? ` (겹침·충돌 ${totalSkipped}건 보호 건너뜀)` : '';
    notify(ctx, `✓ ${touchedStudents}명에게 선택 교정 ${totalApplied}건을 안전하게 적용했습니다.${skipHint}`, 'success');
  }

  function undoLastApply(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws || !scState.undoStack.length) return;
    if (checkLocked(ctx, '교열 적용 되돌리기')) return;

    const snap = scState.undoStack.pop();
    const rows2 = ctx.state.ws.tab2Rows || [];
    let restored = 0;

    snap.forEach((item) => {
      const r2 = rows2.find((r) => r._id === item.rowId);
      if (!r2) return;
      r2['최종 출력본(교사 수정)'] = item.prevFinal;
      r2['글자수'] = item.prevChars;
      r2['나이스 바이트'] = item.prevBytes;
      r2['최종 수정일시'] = item.prevUpdatedAt;
      restored++;

      const entry = scState.results.find((e) => e.rowId === item.rowId);
      if (entry) {
        const aiTxt = String(r2['AI 중간 결과값'] || '');
        entry.sourceText = item.prevFinal || aiTxt;
        entry.isEdited = Boolean(item.prevFinal && item.prevFinal.trim() !== aiTxt.trim());
        entry.issues = runLocalGrammarScan(entry.sourceText, scState.ignoreSet);
      }
    });

    syncTab2AfterPatch(ctx);
    renderModalBody(ctx);
    notify(ctx, `↩ 직전 교열 적용(${restored}명)을 원상 복구했습니다.`, 'info');
  }

  function copyReport(ctx) {
    const withIssues = scState.results.filter((e) => e.issues.length > 0);
    if (!withIssues.length) {
      notify(ctx, '복사할 교열 내역이 없습니다.', 'warn');
      return;
    }

    const totalReq = withIssues.reduce((s, e) => s + e.issues.filter((i) => i.severity === 'required').length, 0);
    const totalOpt = withIssues.reduce((s, e) => s + e.issues.filter((i) => i.severity === 'optional').length, 0);
    const meta = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    const title = [meta.grade ? `${meta.grade}학년` : '', meta.subject || meta.shortTitle || '평가'].filter(Boolean).join(' ');

    const lines = [
      `[순수 국어 정밀 교열 리포트] ${title} (${nowKst(ctx)})`,
      `점검 학생: ${scState.results.length}명 / 지적 학생: ${withIssues.length}명 (필수 ${totalReq}건 · 참고 ${totalOpt}건)`,
      ''
    ];
    withIssues.forEach((entry) => {
      const req = entry.issues.filter((i) => i.severity === 'required').length;
      const opt = entry.issues.length - req;
      lines.push(`■ ${entry.no}번 ${entry.name} (필수 ${req} · 참고 ${opt})`);
      entry.issues.forEach((iss) => {
        const sevLbl = iss.severity === 'required' ? '필수' : '참고';
        const catLbl = (CATEGORY_META[iss.category] && CATEGORY_META[iss.category].label) || iss.category;
        lines.push(`  - [${sevLbl}·${catLbl}] '${iss.original}' → '${iss.suggested}' (${iss.reason})`);
      });
      lines.push('');
    });

    const ok = copyTextSafe(lines.join('\n').trim());
    notify(ctx, ok ? '📋 국어 교열 리포트를 클립보드에 복사했습니다.' : '리포트 복사에 실패했습니다.', ok ? 'success' : 'error');
  }

  // =========================================================================
  // 9. 독립 풀사이즈 교열 워크벤치 모달 UI 렌더링
  // =========================================================================
  function buildModalMarkup() {
    return `
  <div id="spellCheckModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-5">
    <div class="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
      <!-- 헤더 -->
      <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <h2 class="text-sm sm:text-base font-extrabold text-slate-900">📖 순수 국어 정밀 교열 워크벤치</h2>
          <span class="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">6중 검증과 별개 · 순수 문법/맞춤법만 검사</span>
        </div>
        <button type="button" id="scCloseModalBtn" class="px-2.5 py-1 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 font-extrabold text-sm">✕</button>
      </div>

      <!-- 검수 대상 · 실행 컨트롤 바 -->
      <div class="px-5 py-3 border-b border-slate-200 bg-slate-50/80 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-3 font-bold text-slate-700">
            <span class="text-slate-500 font-extrabold">검수 대상:</span>
            <label class="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" name="scScope" value="all" checked class="accent-indigo-600" />
              <span id="scScopeAllLbl">전체 작성 학생 (0명)</span>
            </label>
            <label class="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" name="scScope" value="edited" class="accent-indigo-600" />
              <span id="scScopeEditedLbl">직접 수정한 학생만 (0명)</span>
            </label>
            <label class="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" name="scScope" value="checked" class="accent-indigo-600" />
              <span id="scScopeCheckedLbl">체크 학생만 (0명)</span>
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" id="scRunLocalBtn" class="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-extrabold shadow-sm">⚡ 즉시 규칙 점검(0초·무료)</button>
            <button type="button" id="scRunAiBtn" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold shadow-sm">🔬 심층 국어 교열(AI 포함)</button>
            <button type="button" id="scAbortAiBtn" class="hidden px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold">⏹ 중단</button>
          </div>
        </div>

        <div id="scProgressWrap" class="hidden space-y-1">
          <div class="flex items-center justify-between text-[11px] font-bold text-indigo-900">
            <span id="scProgressLabel">준비 중...</span>
            <span id="scProgressPct" class="tabular-nums">0%</span>
          </div>
          <div class="w-full h-1.5 rounded-full bg-indigo-100 overflow-hidden">
            <div id="scProgressBar" class="h-full bg-indigo-600 transition-all duration-200" style="width:0%"></div>
          </div>
        </div>
      </div>

      <!-- 필터 · 예외 단어 관리 바 -->
      <div class="px-5 py-2.5 border-b border-slate-200 bg-white space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div id="scFilterChips" class="flex flex-wrap items-center gap-1.5"></div>
          <div class="flex flex-wrap items-center gap-2.5">
            <label class="inline-flex items-center gap-1.5 font-bold text-slate-600 cursor-pointer">
              <input type="checkbox" id="scOnlyWithIssuesChk" checked class="accent-indigo-600" />
              <span>오류 있는 학생만 보기</span>
            </label>
            <button type="button" id="scToggleIgnoreBtn" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold text-slate-700">⚙️ 예외 단어 관리(0개)</button>
          </div>
        </div>
        <div id="scIgnoreManagerPanel" class="hidden p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <input type="text" id="scAddIgnoreInput" placeholder="예외로 등록할 고유명사·교구명 (예: 오조봇, 홍예공원)" class="flex-1 min-w-[200px] border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-xs" />
            <button type="button" id="scAddIgnoreBtn" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold">+ 예외 등록</button>
          </div>
          <div id="scIgnoreWordList" class="flex flex-wrap gap-1.5"></div>
        </div>
      </div>

      <!-- 학생별 교열 결과 카드 스크롤 목록 -->
      <div id="scResultList" class="p-5 overflow-y-auto space-y-3 flex-1 bg-slate-50/40"></div>

      <!-- 푸터 -->
      <div class="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" id="scUndoApplyBtn" disabled class="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 text-amber-800 font-bold">↩ 직전 교열 적용 되돌리기</button>
          <button type="button" id="scCopyReportBtn" class="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold">📋 리포트 복사</button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" id="scUncheckAllBtn" class="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 font-bold">선택 취소</button>
          <button type="button" id="scApplySelectedBtn" disabled class="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-extrabold shadow-sm">✓ 선택 0건 적용</button>
        </div>
      </div>
    </div>
  </div>`;
  }

  function refreshScopeCounts(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if ($('scScopeAllLbl')) $('scScopeAllLbl').textContent = `전체 작성 학생 (${collectScopeEntries(ctx, 'all').length}명)`;
    if ($('scScopeEditedLbl')) $('scScopeEditedLbl').textContent = `직접 수정한 학생만 (${collectScopeEntries(ctx, 'edited').length}명)`;
    if ($('scScopeCheckedLbl')) $('scScopeCheckedLbl').textContent = `체크 학생만 (${collectScopeEntries(ctx, 'checked').length}명)`;
  }

  function renderIgnoreManager() {
    const btn = $('scToggleIgnoreBtn');
    const panel = $('scIgnoreManagerPanel');
    const listEl = $('scIgnoreWordList');
    if (btn) btn.textContent = `⚙️ 예외 단어 관리(${scState.ignoreSet.size}개)`;
    if (panel) panel.classList.toggle('hidden', !scState.showIgnoreManager);
    if (!listEl) return;

    if (!scState.ignoreSet.size) {
      listEl.innerHTML = '<span class="text-[11px] text-slate-400">등록된 예외 단어가 없습니다. 고유명사나 학교 행사명이 걸리면 각 항목의 [이 단어 무시]를 눌러 추가하세요.</span>';
      return;
    }
    listEl.innerHTML = Array.from(scState.ignoreSet).map((word) => `
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 text-[11px] font-bold">
        <span>${escapeHtml(word)}</span>
        <button type="button" data-sc-del-ignore="${escapeHtml(word)}" class="sc-del-ignore-btn text-slate-400 hover:text-rose-600 font-black">×</button>
      </span>
    `).join('');
  }

  function issueMatchesFilter(iss, filterKey) {
    if (filterKey === 'all') return true;
    if (filterKey === 'required' || filterKey === 'optional') return iss.severity === filterKey;
    return iss.category === filterKey;
  }

  function renderFilterChips() {
    const box = $('scFilterChips');
    if (!box) return;
    const allIssues = scState.results.flatMap((e) => e.issues);
    const countOf = (key) => allIssues.filter((iss) => issueMatchesFilter(iss, key)).length;

    const defs = [
      ['all',      `전체 ${allIssues.length}`],
      ['required', `필수 교정 ${countOf('required')}`],
      ['typo',     `오탈자 ${countOf('typo')}`],
      ['spacing',  `띄어쓰기 ${countOf('spacing')}`],
      ['punct',    `쉼표·부호 ${countOf('punct')}`],
      ['grammar',  `호응·비문 ${countOf('grammar')}`],
      ['structure',`중복·구성 ${countOf('structure')}`],
      ['optional', `참고·허용 ${countOf('optional')}`]
    ];

    box.innerHTML = defs.map(([key, label]) => {
      const active = scState.filterKey === key;
      const cls = active
        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50';
      return `<button type="button" data-sc-filter="${key}" class="sc-filter-chip px-2.5 py-1 rounded-full border text-[11px] font-extrabold transition ${cls}">${label}</button>`;
    }).join('');
  }

  function renderFooterActions() {
    const selectedCount = scState.results.reduce(
      (sum, e) => sum + e.issues.filter((i) => i.checked && i.patchable !== false).length,
      0
    );
    const applyBtn = $('scApplySelectedBtn');
    const undoBtn = $('scUndoApplyBtn');
    const uncheckBtn = $('scUncheckAllBtn');
    if (applyBtn) {
      applyBtn.disabled = selectedCount === 0 || scState.isRunning;
      applyBtn.textContent = `✓ 선택 ${selectedCount}건 적용`;
    }
    if (uncheckBtn) uncheckBtn.disabled = selectedCount === 0;
    if (undoBtn) {
      undoBtn.disabled = scState.undoStack.length === 0 || scState.isRunning;
      undoBtn.textContent = scState.undoStack.length
        ? `↩ 직전 교열 적용 되돌리기 (${scState.undoStack.length})`
        : '↩ 직전 교열 적용 되돌리기';
    }
  }

  function renderModalBody(ctx) {
    refreshScopeCounts(ctx);
    renderFilterChips();
    renderIgnoreManager();
    renderFooterActions();

    const listEl = $('scResultList');
    if (!listEl) return;

    if (scState.lastRunMode === 'none') {
      listEl.innerHTML = `<div class="p-8 text-center rounded-2xl bg-white border border-dashed border-slate-300 space-y-2 text-slate-600">
        <div class="text-2xl">📖</div>
        <div class="font-extrabold text-slate-800 text-sm">검수 대상을 고르고 점검 버튼을 눌러 주세요</div>
        <p class="text-[11px] text-slate-500">• <strong>[⚡ 즉시 규칙 점검]</strong>: API 호출 없이 0.01초 만에 고빈도 오탈자·띄어쓰기·문장 부호·이중 피동을 점검합니다.<br/>• <strong>[🔬 심층 국어 교열]</strong>: 기존 Gemini로 문맥·조사 호응·비문·의존명사 띄어쓰기까지 8명씩 묶어 꼼꼼하게 교열합니다.</p>
      </div>`;
      return;
    }

    const visibleEntries = scState.results
      .map((entry) => ({
        entry,
        filteredIssues: entry.issues.filter((iss) => issueMatchesFilter(iss, scState.filterKey))
      }))
      .filter(({ entry, filteredIssues }) => {
        if (scState.onlyWithIssues) return filteredIssues.length > 0;
        return scState.filterKey === 'all' ? true : filteredIssues.length > 0 || entry.issues.length === 0;
      });

    if (!visibleEntries.length) {
      const msg = scState.results.length > 0
        ? '✅ 해당 조건에서 지적된 순수 국어 오류가 없습니다!'
        : '표시할 학생 평가문이 없습니다.';
      listEl.innerHTML = `<div class="p-8 text-center rounded-2xl bg-emerald-50/70 border border-emerald-200 font-extrabold text-emerald-800 text-sm">${msg}</div>`;
      return;
    }

    listEl.innerHTML = visibleEntries.map(({ entry, filteredIssues }) => {
      const reqCnt = entry.issues.filter((i) => i.severity === 'required').length;
      const optCnt = entry.issues.length - reqCnt;
      const checkedCnt = entry.issues.filter((i) => i.checked && i.patchable !== false).length;
      const badgeTone = reqCnt > 0
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : optCnt > 0
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : 'bg-emerald-50 text-emerald-700 border-emerald-200';
      const badgeText = entry.issues.length === 0
        ? '✅ 이상 없음'
        : `필수 ${reqCnt}건 · 참고 ${optCnt}건`;

      const previewHtml = buildHighlightedSourceHtml(entry.sourceText, entry.issues);
      const issuesHtml = filteredIssues.length
        ? filteredIssues.map((iss) => {
            const cat = CATEGORY_META[iss.category] || CATEGORY_META.typo;
            const sevCls = iss.severity === 'required'
              ? 'bg-rose-600 text-white'
              : 'bg-slate-200 text-slate-700';
            const sevLabel = iss.severity === 'required' ? '필수' : '참고';
            const srcTag = iss.source === 'both'
              ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">규칙+AI</span>'
              : iss.source === 'ai'
                ? '<span class="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 text-[10px] font-bold">AI</span>'
                : '<span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-bold">규칙</span>';

            const diffBlock = iss.patchable
              ? renderSpaceVisibleDiff(iss.original, iss.suggested)
              : `<span class="font-bold text-rose-700">${escapeHtml(iss.original)}</span> <span class="text-slate-400">·</span> <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">수동 확인 필요</span>`;

            const chkHtml = iss.patchable
              ? `<input type="checkbox" data-sc-row-id="${escapeHtml(entry.rowId)}" data-sc-uid="${escapeHtml(iss.uid)}" class="sc-issue-chk mt-1 accent-indigo-600 cursor-pointer shrink-0" ${iss.checked ? 'checked' : ''} />`
              : `<span class="mt-1 w-3.5 text-center text-amber-500 font-black shrink-0">!</span>`;

            const ignoreBtnHtml = (iss.patchable && normalizeIgnoreToken(iss.original))
              ? `<button type="button" data-sc-ignore-word="${escapeHtml(iss.original)}" class="sc-ignore-word-btn shrink-0 px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 text-[10px] font-bold">이 단어 무시</button>`
              : '';

            return `<div class="p-2.5 rounded-xl border ${iss.checked ? 'border-indigo-200 bg-indigo-50/30' : 'border-slate-200 bg-white'} space-y-1">
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-start gap-2 min-w-0 flex-1">
                  ${chkHtml}
                  <div class="space-y-1 min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ${sevCls}">${sevLabel}</span>
                      <span class="px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${cat.cls}">${cat.label}</span>
                      ${srcTag}
                      ${diffBlock}
                    </div>
                    <div class="text-[11px] text-slate-600 pl-0.5">↳ 근거: ${escapeHtml(iss.reason)}</div>
                  </div>
                </div>
                ${ignoreBtnHtml}
              </div>
            </div>`;
          }).join('')
        : '<div class="text-[11px] text-emerald-700 font-bold">표시할 교열 항목이 없습니다.</div>';

      return `<article class="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-extrabold text-slate-900 text-sm">${escapeHtml(entry.no)}번 ${escapeHtml(entry.name)}</span>
            ${entry.isEdited ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-extrabold">직접 수정함</span>' : ''}
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${badgeTone}">${badgeText}</span>
          </div>
          ${entry.issues.some((i) => i.patchable)
            ? `<button type="button" data-sc-apply-row="${escapeHtml(entry.rowId)}" ${checkedCnt === 0 || scState.isRunning ? 'disabled' : ''} class="sc-apply-row-btn px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-extrabold">이 학생만 적용 (${checkedCnt}건)</button>`
            : ''}
        </div>
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap break-keep">${previewHtml}</div>
        <div class="space-y-1.5">${issuesHtml}</div>
      </article>`;
    }).join('');
  }

  // =========================================================================
  // 10. 모달 마운트 · 이벤트 바인딩 · 열기/닫기 API
  // =========================================================================
  function mount() {
    if ($('spellCheckModal')) return;
    const host = $('frameModalsMount') || document.body;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildModalMarkup().trim();
    if (wrapper.firstElementChild) {
      host.appendChild(wrapper.firstElementChild);
    }
  }

  function bindModalEvents() {
    mount();
    if (modalBound) return;
    modalBound = true;

    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    on('scCloseModalBtn', 'click', close);
    on('scRunLocalBtn', 'click', () => executeLocalScan(resolveCtx()));
    on('scRunAiBtn', 'click', () => runAiGrammarScan(resolveCtx()));
    on('scAbortAiBtn', 'click', () => {
      scState.abortRequested = true;
      notify(resolveCtx(), '⏹ 심층 국어 교열 중단을 요청했습니다...', 'warn');
    });

    on('spellCheckModal', 'change', (e) => {
      const ctx = resolveCtx();
      if (e.target.name === 'scScope') {
        scState.scope = e.target.value || 'all';
        refreshScopeCounts(ctx);
        return;
      }
      if (e.target.id === 'scOnlyWithIssuesChk') {
        scState.onlyWithIssues = Boolean(e.target.checked);
        renderModalBody(ctx);
        return;
      }
      const issChk = e.target.closest('.sc-issue-chk');
      if (issChk) {
        const entry = scState.results.find((x) => x.rowId === issChk.dataset.scRowId);
        const iss = entry && entry.issues.find((x) => x.uid === issChk.dataset.scUid);
        if (iss) {
          iss.checked = Boolean(issChk.checked);
          renderModalBody(ctx);
        }
      }
    });

    on('scFilterChips', 'click', (e) => {
      const chip = e.target.closest('.sc-filter-chip');
      if (!chip) return;
      scState.filterKey = chip.dataset.scFilter || 'all';
      renderModalBody(resolveCtx());
    });

    on('scToggleIgnoreBtn', 'click', () => {
      scState.showIgnoreManager = !scState.showIgnoreManager;
      renderIgnoreManager();
    });

    const addIgnoreFromInput = () => {
      const inp = $('scAddIgnoreInput');
      if (!inp) return;
      const val = inp.value.trim();
      if (!val) return;
      addIgnoreWord(val, resolveCtx());
      inp.value = '';
    };
    on('scAddIgnoreBtn', 'click', addIgnoreFromInput);
    on('scAddIgnoreInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addIgnoreFromInput();
      }
    });

    on('scIgnoreWordList', 'click', (e) => {
      const del = e.target.closest('.sc-del-ignore-btn');
      if (!del) return;
      removeIgnoreWord(del.dataset.scDelIgnore || '', resolveCtx());
    });

    on('scResultList', 'click', (e) => {
      const ctx = resolveCtx();
      const ignoreBtn = e.target.closest('.sc-ignore-word-btn');
      if (ignoreBtn) {
        addIgnoreWord(ignoreBtn.dataset.scIgnoreWord || '', ctx);
        return;
      }
      const rowApplyBtn = e.target.closest('.sc-apply-row-btn');
      if (rowApplyBtn) {
        const entry = scState.results.find((x) => x.rowId === rowApplyBtn.dataset.scApplyRow);
        if (entry) applyIssuesForEntries(ctx, [entry]);
      }
    });

    on('scUndoApplyBtn', 'click', () => undoLastApply(resolveCtx()));
    on('scCopyReportBtn', 'click', () => copyReport(resolveCtx()));
    on('scUncheckAllBtn', 'click', () => {
      scState.results.forEach((e) => e.issues.forEach((i) => { i.checked = false; }));
      renderModalBody(resolveCtx());
      notify(resolveCtx(), '모든 교열 항목 선택을 해제했습니다.', 'info');
    });
    on('scApplySelectedBtn', 'click', () => applyIssuesForEntries(resolveCtx(), scState.results));
  }

  function open(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') ctxResolver = ctxOrGetter;
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;

    bindModalEvents();
    scState.ignoreSet = loadIgnoreSet();
    scState.showIgnoreManager = false;

    const modal = $('spellCheckModal');
    if (modal) modal.classList.remove('hidden');

    // 모달 진입 시 최신 범위 수치를 갱신하고, 기존 결과가 없으면 즉시 규칙 점검 안내 대기
    const curScopeRadio = document.querySelector(`input[name="scScope"][value="${scState.scope}"]`);
    if (curScopeRadio) curScopeRadio.checked = true;
    if ($('scOnlyWithIssuesChk')) $('scOnlyWithIssuesChk').checked = scState.onlyWithIssues;

    renderModalBody(ctx);
  }

  function close() {
    if (scState.isRunning) {
      scState.abortRequested = true;
    }
    const modal = $('spellCheckModal');
    if (modal) modal.classList.add('hidden');
  }

  global.SpellCheck = Object.freeze({
    open,
    close,
    runLocalGrammarScan,
    runAiGrammarScan,
    applyPatchesToText,
    renderSpaceVisibleDiff
  });
})(window);
