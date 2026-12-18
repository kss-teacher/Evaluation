(function (global) {
  'use strict';

  const PACING_STORAGE_KEY = 'ELEM_ASSESS_PROOFREAD_PACING_V1';
  const DEFAULT_PACING_MODE = 'safe';
  const MAX_UNDO_STACK = 10;

  const FALLBACK_PACING_MODES = Object.freeze([
    Object.freeze({ key: 'fast', label: '⚡ 빠름 (8명·0.8초)', shortLabel: '빠름', batchSize: 8, delayMs: 800 }),
    Object.freeze({ key: 'safe', label: '🛡️ 안정 (3명·2.0초·권장)', shortLabel: '안정', batchSize: 3, delayMs: 2000 }),
    Object.freeze({ key: 'ultra', label: '🐢 초안정 (1명씩·3.0초)', shortLabel: '초안정', batchSize: 1, delayMs: 3000 })
  ]);

  function loadPacingMode() {
    try {
      const saved = String(localStorage.getItem(PACING_STORAGE_KEY) || '').trim();
      if (saved === 'fast' || saved === 'safe' || saved === 'ultra') return saved;
    } catch (_) {}
    return DEFAULT_PACING_MODE;
  }

  function savePacingMode(modeKey) {
    try {
      localStorage.setItem(PACING_STORAGE_KEY, modeKey);
    } catch (_) {}
  }

  const scState = {
    lastEpoch: null,
    activeRunId: 0,
    isScanning: false,
    abortRequested: false,
    abortedByClose: false,
    aiLockOwnerId: 0,
    aiLockStateRef: null,
    pacingMode: loadPacingMode(),
    lastRunMode: '',
    scope: 'all',
    filterKey: 'all',
    onlyWithIssues: true,
    ignorePanelOpen: false,
    confirmClearIgnore: false,
    results: [],
    undoStack: []
  };

  let ctxResolver = null;
  let lastKnownCtx = null;
  let modalMounted = false;
  let globalKeyBound = false;

  const $ = (id) => document.getElementById(id);
  const getCore = () => global.SpellCheckCore || null;
  const getRunner = () => global.SpellCheckRunner || null;

  function getPacingModeList() {
    const runner = getRunner();
    if (runner && typeof runner.getModeList === 'function') {
      const list = runner.getModeList();
      if (Array.isArray(list) && list.length) return list;
    }
    return FALLBACK_PACING_MODES;
  }

  function resolveAiRetryPolicy(ctx) {
    const conn = (ctx && ctx.state && ctx.state.conn) || {};
    const hasGas = Boolean(String(conn.gasUrl || '').trim());
    const hasKey = Boolean(String(conn.apiKey || '').trim());
    if (conn.aiEngine === 'gemini_neon_bridge') {
      return {
        useGasFallback: false,
        useDirectFallback: false,
        maxRetries: 0,
        hintText: 'Neon 브릿지 모드 · 즉시 규칙 점검만 지원 (AI 자동 호출 불가)'
      };
    }
    if (conn.aiEngine === 'gemini_direct_key' && !hasKey) {
      return {
        useGasFallback: false,
        useDirectFallback: false,
        maxRetries: 0,
        hintText: '직접 입력 Gemini API Key 미입력 · 즉시 규칙 점검만 지원 ([🔑 GAS·AI]에서 입력)'
      };
    }
    if (conn.aiEngine === 'gemini_direct_key' || (!hasGas && hasKey)) {
      return {
        useGasFallback: false,
        useDirectFallback: true,
        maxRetries: 0,
        hintText: '배치당 35초 제한 · 직접 키 다중 모델 폴백(추가 재시도 0회) · 즉시 중단 연동'
      };
    }
    if (hasGas) {
      return {
        useGasFallback: true,
        useDirectFallback: false,
        maxRetries: 0,
        hintText: '배치당 35초 제한 · GAS 내장 폴백(추가 재시도 0회) · 즉시 중단 연동'
      };
    }
    return {
      useGasFallback: false,
      useDirectFallback: false,
      maxRetries: 0,
      hintText: 'AI 연결 미설정 · 즉시 규칙 점검만 지원 ([🔑 GAS·AI]에서 설정 가능)'
    };
  }

  function releaseAiLockIfOwned() {
    if (!scState.aiLockOwnerId) return;
    if (scState.aiLockStateRef) scState.aiLockStateRef.isGeneratingAi = false;
    scState.aiLockOwnerId = 0;
    scState.aiLockStateRef = null;
  }

  function ensureCoreLoaded(ctx) {
    const core = getCore();
    if (core && typeof core.runLocalGrammarScan === 'function') return core;
    notify(ctx, '국어 교정 핵심 엔진(spell-check.js)이 로드되지 않았습니다. 파일 저장 및 스크립트 순서 확인 후 Ctrl+Shift+R로 새로고침해 주세요.', 'error');
    return null;
  }

  function ensureRunnerLoaded(ctx) {
    const runner = getRunner();
    if (runner && typeof runner.run === 'function') return runner;
    notify(ctx, 'AI 실행 엔진(spell-check3.js)이 로드되지 않았습니다. index.html에 spell-check3.js 스크립트를 추가한 뒤 Ctrl+Shift+R로 새로고침해 주세요.', 'error');
    return null;
  }

  function resolveCtx(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      const r = ctxOrGetter();
      if (r) lastKnownCtx = r;
      return r;
    }
    if (ctxOrGetter) {
      lastKnownCtx = ctxOrGetter;
      return ctxOrGetter;
    }
    if (typeof ctxResolver === 'function') {
      const r = ctxResolver();
      if (r) lastKnownCtx = r;
      return r;
    }
    return lastKnownCtx;
  }

  function escapeHtml(s) {
    const core = getCore();
    if (core && typeof core.escapeHtml === 'function') return core.escapeHtml(s);
    if (global.WorkspaceCommon && typeof global.WorkspaceCommon.escapeHtml === 'function') return global.WorkspaceCommon.escapeHtml(s);
    if (global.ApiIO && typeof global.ApiIO.escapeHtml === 'function') return global.ApiIO.escapeHtml(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function notify(ctx, msg, type = 'info') {
    if (ctx && typeof ctx.showToast === 'function') {
      ctx.showToast(msg, type);
      return;
    }
    if (global.ApiIO && typeof global.ApiIO.showToast === 'function') global.ApiIO.showToast(msg, type);
  }

  function checkLocked(ctx, actionName) {
    if (ctx && typeof ctx.guardLocked === 'function') return ctx.guardLocked(actionName);
    if (ctx && ctx.state && ctx.state.ws && ctx.state.ws.locked) {
      notify(ctx, `🔒 평가가 잠금 상태입니다. (${actionName} 불가)`, 'warn');
      return true;
    }
    return false;
  }

  function calcNeisBytes(ctx, text) {
    if (ctx && typeof ctx.calcNeisBytes === 'function') return ctx.calcNeisBytes(text);
    if (global.ApiIO && typeof global.ApiIO.calcNeisBytes === 'function') return global.ApiIO.calcNeisBytes(text);
    const s = String(text || '');
    let b = 0;
    for (let i = 0; i < s.length; i++) b += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    return b;
  }

  function nowKst(ctx) {
    if (ctx && typeof ctx.nowKst === 'function') return ctx.nowKst();
    if (global.ApiIO && typeof global.ApiIO.nowKst === 'function') return global.ApiIO.nowKst();
    return new Date().toLocaleString('ko-KR');
  }

  function copyTextSafe(text) {
    if (global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') return global.ApiIO.copyTextSafe(text);
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text == null ? '' : text);
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  function scheduleSync(ctx, immediate = false) {
    if (ctx && typeof ctx.markDirtyAndScheduleSync === 'function') {
      ctx.markDirtyAndScheduleSync(immediate);
      return;
    }
    if (global.SheetsSync && ctx && typeof ctx.getSyncContext === 'function') {
      global.SheetsSync.scheduleAutoSave(ctx.getSyncContext(), { immediate });
    } else if (ctx && typeof ctx.saveLocal === 'function') {
      ctx.saveLocal();
    }
  }

  function refreshTab2View(ctx) {
    if (ctx && typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
    if (global.Tab2Review && typeof global.Tab2Review.renderTab2 === 'function') global.Tab2Review.renderTab2(ctx);
  }

  function getCategoryMeta(catKey) {
    const core = getCore();
    if (core && core.CATEGORY_META && core.CATEGORY_META[catKey]) return core.CATEGORY_META[catKey];
    return { label: '기타 교정', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }

  function deepCloneResults(list) {
    try {
      return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
    } catch (_) {
      return [];
    }
  }

  function readRowTexts(r2) {
    const rawFinal = String((r2 && r2['최종 출력본(교사 수정)']) || '');
    const rawAi = String((r2 && r2['AI 중간 결과값']) || '');
    const hasFinal = rawFinal.trim().length > 0;
    return { rawFinal, rawAi, hasFinal, text: hasFinal ? rawFinal : rawAi };
  }

  function resetModalStateForEpoch(nextEpoch) {
    const runner = getRunner();
    if (runner && typeof runner.abort === 'function') {
      try { runner.abort('epoch'); } catch (_) {}
    }
    releaseAiLockIfOwned();
    scState.lastEpoch = nextEpoch;
    scState.activeRunId += 1;
    scState.isScanning = false;
    scState.abortRequested = false;
    scState.abortedByClose = false;
    scState.lastRunMode = '';
    scState.filterKey = 'all';
    scState.onlyWithIssues = true;
    scState.ignorePanelOpen = false;
    scState.confirmClearIgnore = false;
    scState.results = [];
    scState.undoStack = [];
    setProgressUi(0, '', false);
  }

  function getAllWrittenEntries(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return [];
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
      try { ctx.syncTab2RowsFromTab1(); } catch (_) {}
    }
    const rows1 = ctx.state.ws.tab1Rows || [];
    const rows2 = ctx.state.ws.tab2Rows || [];
    const entries = [];
    rows2.forEach((r2, idx) => {
      if (!r2) return;
      const cur = readRowTexts(r2);
      if (!cur.text.trim()) return;
      const r1 = rows1[idx] || {};
      entries.push({
        rowId: r2._id,
        no: r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : (idx + 1),
        name: String(r2['이름'] || '').trim() || '(이름 없음)',
        aiText: cur.rawAi,
        sourceText: cur.text,
        hasFinal: cur.hasFinal,
        isTeacherEdited: cur.hasFinal && cur.rawFinal.trim() !== cur.rawAi.trim(),
        isChecked: Boolean(r1._checked),
        issues: [],
        appliedCount: 0,
        stale: false,
        aiPending: false,
        aiFailed: false,
        aiAborted: false,
        aiError: ''
      });
    });
    return entries;
  }

  function syncResultsWithWorkspace(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws || !scState.results.length) return 'ok';
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
      try { ctx.syncTab2RowsFromTab1(); } catch (_) {}
    }
    const rows1 = ctx.state.ws.tab1Rows || [];
    const rows2 = ctx.state.ws.tab2Rows || [];
    const r2Map = new Map();
    rows2.forEach((r2, idx) => {
      if (r2) r2Map.set(String(r2._id), { r2, r1: rows1[idx] || {}, idx });
    });

    const nextResults = [];
    let staleCount = 0;
    let removedCount = 0;

    scState.results.forEach((entry) => {
      const hit = r2Map.get(String(entry.rowId));
      if (!hit) {
        removedCount += 1;
        return;
      }
      const { r2, r1, idx } = hit;
      const cur = readRowTexts(r2);
      entry.no = r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : (idx + 1);
      entry.name = String(r2['이름'] || '').trim() || '(이름 없음)';
      entry.aiText = cur.rawAi;
      entry.hasFinal = cur.hasFinal;
      entry.isTeacherEdited = cur.hasFinal && cur.rawFinal.trim() !== cur.rawAi.trim();
      entry.isChecked = Boolean(r1._checked);

      if (cur.text !== entry.sourceText) {
        entry.sourceText = cur.text;
        entry.issues = [];
        entry.stale = true;
        entry.aiPending = false;
        entry.aiFailed = false;
        entry.aiAborted = false;
        entry.aiError = '';
        staleCount += 1;
      } else if (entry.stale) {
        staleCount += 1;
      }
      nextResults.push(entry);
    });

    if (!nextResults.length) {
      resetModalStateForEpoch(ctx.state.workspaceEpoch);
      return 'reset';
    }
    scState.results = nextResults;
    return (staleCount > 0 || removedCount > 0) ? 'stale' : 'ok';
  }

  function filterEntriesByScope(allEntries, scope) {
    if (scope === 'edited') return allEntries.filter((e) => e.isTeacherEdited);
    if (scope === 'checked') return allEntries.filter((e) => e.isChecked);
    return allEntries;
  }

  function computeResultStats(results) {
    const stats = {
      studentTotal: 0, studentsWithIssues: 0, staleCount: 0, aiPendingCount: 0, aiFailedCount: 0, aiAbortedCount: 0,
      totalIssues: 0, required: 0, optional: 0,
      typo: 0, spacing: 0, punct: 0, grammar: 0, structure: 0,
      checkedPatchable: 0, checkedRequired: 0, checkedOptional: 0
    };
    (Array.isArray(results) ? results : []).forEach((entry) => {
      stats.studentTotal += 1;
      if (entry.stale) stats.staleCount += 1;
      if (entry.aiPending) stats.aiPendingCount += 1;
      if (entry.aiAborted) stats.aiAbortedCount += 1;
      else if (entry.aiFailed) stats.aiFailedCount += 1;
      const issues = Array.isArray(entry.issues) ? entry.issues : [];
      if (issues.length > 0) stats.studentsWithIssues += 1;
      issues.forEach((iss) => {
        stats.totalIssues += 1;
        if (iss.severity === 'optional') stats.optional += 1;
        else stats.required += 1;
        if (Object.prototype.hasOwnProperty.call(stats, iss.category)) stats[iss.category] += 1;
        if (iss.checked && iss.patchable !== false) {
          stats.checkedPatchable += 1;
          if (iss.severity === 'optional') stats.checkedOptional += 1;
          else stats.checkedRequired += 1;
        }
      });
    });
    return stats;
  }

  function matchesFilterKey(iss, filterKey) {
    if (!iss) return false;
    if (filterKey === 'all') return true;
    if (filterKey === 'required') return iss.severity === 'required';
    if (filterKey === 'optional') return iss.severity === 'optional';
    return iss.category === filterKey;
  }

  function buildModalHtml() {
    return `<div id="spellCheckModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5">
  <div class="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
    <div class="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 bg-gradient-to-r from-violet-50/80 via-white to-indigo-50/60">
      <div class="space-y-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2.5 py-0.5 rounded-full bg-violet-600 text-white text-[11px] font-extrabold">📖 순수 국어 정밀 교정</span>
          <span class="px-2 py-0.5 rounded-full bg-white border border-violet-200 text-violet-800 text-[10px] font-bold">6중 검증과 별개 · 오탈자/띄어쓰기/쉼표/호응만 진단</span>
          <span id="scLastModeBadge" class="hidden px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold"></span>
        </div>
        <h2 class="text-sm sm:text-base font-extrabold text-slate-900">국립국어원 규범 기준 맞춤법 · 띄어쓰기 · 문장 부호 교정 워크벤치</h2>
      </div>
      <button type="button" id="scCloseModalBtn" class="px-2.5 py-1.5 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 font-extrabold shrink-0">✕</button>
    </div>
    <div class="px-5 py-3 border-b border-slate-200 bg-slate-50/85 space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-extrabold text-slate-700">검수 대상:</span>
          <label data-sc-scope-label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-violet-300 cursor-pointer font-bold text-slate-700 transition"><input type="radio" name="scScopeRadio" value="all" checked class="accent-violet-600 disabled:cursor-not-allowed" /><span id="scScopeAllLabel">전체 작성 학생 (0명)</span></label>
          <label data-sc-scope-label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-violet-300 cursor-pointer font-bold text-slate-700 transition" title="AI 중간 결과값과 다른 최종 출력본을 가진 학생만 핀셋 검수"><input type="radio" name="scScopeRadio" value="edited" class="accent-violet-600 disabled:cursor-not-allowed" /><span id="scScopeEditedLabel">직접 수정한 학생만 (0명)</span></label>
          <label data-sc-scope-label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-violet-300 cursor-pointer font-bold text-slate-700 transition"><input type="radio" name="scScopeRadio" value="checked" class="accent-violet-600 disabled:cursor-not-allowed" /><span id="scScopeCheckedLabel">체크 학생만 (0명)</span></label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="scRunLocalBtn" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-800 text-white font-extrabold shadow-sm transition">⚡ 즉시 규칙 점검 (0초·무료)</button>
          <button type="button" id="scRunAiBtn" class="px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-violet-600 text-white font-extrabold shadow-sm transition">🔬 심층 국어 교정 (AI 포함)</button>
          <button type="button" id="scAbortBtn" class="hidden px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 disabled:cursor-wait text-white font-extrabold shadow-sm transition">⏹ 중단</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-extrabold text-slate-700 text-[11px]">AI 호출 속도:</span>
          <div id="scPacingModesWrap" class="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/75"></div>
        </div>
        <span id="scPacingHint" class="text-[10px] text-slate-500 font-semibold">배치당 35초 제한 · 직접 키·GAS 내장 폴백(추가 재시도 0회) · 즉시 중단 연동</span>
      </div>
      <div id="scProgressWrap" class="hidden p-2.5 rounded-xl bg-violet-50 border border-violet-200 space-y-1">
        <div class="flex items-center justify-between text-[11px] font-bold text-violet-900"><span id="scProgressLabel">준비 중...</span><span id="scProgressPct" class="tabular-nums">0%</span></div>
        <div class="w-full h-2 rounded-full bg-violet-100 overflow-hidden"><div id="scProgressBar" class="h-full bg-violet-600 transition-all duration-200" style="width:0%"></div></div>
      </div>
      <div id="scStaleNoticeBar" class="hidden p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold"></div>
    </div>
    <div class="px-5 py-2.5 border-b border-slate-200 bg-white space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div id="scFilterChipsWrap" class="flex flex-wrap items-center gap-1.5"></div>
        <div class="flex flex-wrap items-center gap-2">
          <label class="inline-flex items-center gap-1.5 font-bold text-slate-600 cursor-pointer"><input type="checkbox" id="scOnlyIssuesChk" checked class="accent-violet-600" /><span>오류 있는 학생만 보기</span></label>
          <button type="button" id="scToggleIgnorePanelBtn" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-[11px]">⚙️ 예외 단어 관리 (0개)</button>
        </div>
      </div>
      <div id="scIgnorePanel" class="hidden p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-extrabold text-slate-700 text-[11px]">📌 예외 단어(무시 사전) — 고유명사·교구·학교 행사명을 등록하면 다음 교정에서도 지적하지 않습니다.</span>
          <div class="flex items-center gap-1.5">
            <button type="button" id="scClearIgnoreAskBtn" class="px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed text-rose-700 font-bold text-[10px]">전체 비우기</button>
            <span id="scClearIgnoreConfirmWrap" class="hidden inline-flex items-center gap-1">
              <button type="button" id="scClearIgnoreYesBtn" class="px-2 py-0.5 rounded-lg bg-rose-600 disabled:opacity-45 disabled:cursor-not-allowed text-white font-extrabold text-[10px]">예, 비우기</button>
              <button type="button" id="scClearIgnoreNoBtn" class="px-2 py-0.5 rounded-lg bg-white border border-slate-300 text-slate-600 font-bold text-[10px]">취소</button>
            </span>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <input type="text" id="scIgnoreInput" placeholder="예: 오조봇, 홍예공원, 다꿈발표회 (쉼표로 여러 개 추가 가능)" class="flex-1 min-w-[200px] border border-slate-300 rounded-xl px-2.5 py-1.5 bg-white text-xs disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:border-violet-400" />
          <button type="button" id="scAddIgnoreBtn" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-[11px]">+ 예외 추가</button>
        </div>
        <div id="scIgnoreChipsWrap" class="flex flex-wrap gap-1.5 min-h-[22px]"></div>
      </div>
      <div id="scSelectionBar" class="hidden flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-bold text-slate-500">빠른 선택:</span>
          <button type="button" id="scSelectRequiredBtn" class="px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed text-rose-700 border border-rose-200 font-extrabold">필수만 선택</button>
          <button type="button" id="scSelectAllBtn" class="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 disabled:opacity-45 disabled:cursor-not-allowed text-indigo-700 border border-indigo-200 font-bold">전체 선택</button>
          <button type="button" id="scSelectNoneBtn" class="px-2 py-0.5 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed text-slate-600 border border-slate-300 font-bold">선택 해제</button>
        </div>
        <div class="text-slate-500 font-semibold">💡 <span class="px-1 rounded bg-emerald-200/80 text-emerald-900 font-black">␣</span> 추가 공백 · <span class="px-1 rounded bg-rose-200/80 text-rose-800 line-through font-black">␣</span> 삭제 공백 · 음슴체(<code>~함.</code> <code>~임.</code>)는 자동 보호됨</div>
      </div>
    </div>
    <div id="scResultsWrap" class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-slate-50/50"></div>
    <div class="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" id="scUndoBtn" disabled class="px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed text-amber-800 font-extrabold text-[11px]">↩ 직전 교정 적용 되돌리기</button>
        <button type="button" id="scCopyReportBtn" disabled class="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-bold text-[11px]">📋 리포트 복사</button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" id="scFooterCloseBtn" class="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold">닫기</button>
        <button type="button" id="scApplyAllSelectedBtn" disabled class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold shadow-sm">✓ 선택 0건 적용</button>
      </div>
    </div>
  </div>
</div>`;
  }

  function setProgressUi(pct, label, show = true) {
    const wrap = $('scProgressWrap');
    if (!wrap) return;
    wrap.classList.toggle('hidden', !show);
    if (!show) return;
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    if ($('scProgressPct')) $('scProgressPct').textContent = `${clamped}%`;
    if ($('scProgressLabel')) $('scProgressLabel').textContent = String(label || '');
    if ($('scProgressBar')) $('scProgressBar').style.width = `${clamped}%`;
  }

  function renderPacingSelector() {
    const wrap = $('scPacingModesWrap');
    if (!wrap) return;
    const modes = getPacingModeList();
    wrap.innerHTML = modes.map((m) => {
      const active = scState.pacingMode === m.key;
      const cls = active
        ? (m.key === 'ultra'
          ? 'bg-emerald-600 text-white shadow-sm font-extrabold'
          : m.key === 'fast'
            ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
            : 'bg-violet-600 text-white shadow-sm font-extrabold')
        : 'text-slate-600 hover:bg-white font-bold';
      return `<button type="button" data-sc-pacing="${escapeHtml(m.key)}" ${scState.isScanning ? 'disabled' : ''} class="sc-pacing-btn px-2.5 py-1 rounded-lg text-[11px] disabled:opacity-50 disabled:cursor-not-allowed transition ${cls}">${escapeHtml(m.label)}</button>`;
    }).join('');
  }

  function renderScopeCounts(ctx) {
    const all = getAllWrittenEntries(ctx);
    if ($('scScopeAllLabel')) $('scScopeAllLabel').textContent = `전체 작성 학생 (${all.length}명)`;
    if ($('scScopeEditedLabel')) $('scScopeEditedLabel').textContent = `직접 수정한 학생만 (${all.filter((e) => e.isTeacherEdited).length}명)`;
    if ($('scScopeCheckedLabel')) $('scScopeCheckedLabel').textContent = `체크 학생만 (${all.filter((e) => e.isChecked).length}명)`;
    document.querySelectorAll('input[name="scScopeRadio"]').forEach((r) => {
      r.checked = r.value === scState.scope;
      r.disabled = scState.isScanning;
    });
    document.querySelectorAll('[data-sc-scope-label]').forEach((lbl) => {
      lbl.classList.toggle('opacity-50', scState.isScanning);
      lbl.classList.toggle('cursor-not-allowed', scState.isScanning);
      lbl.classList.toggle('cursor-pointer', !scState.isScanning);
      lbl.classList.toggle('hover:border-violet-300', !scState.isScanning);
    });
  }

  function renderFilterChips(stats) {
    const wrap = $('scFilterChipsWrap');
    if (!wrap) return;
    const defs = [
      { key: 'all', label: `전체 ${stats.totalIssues}` },
      { key: 'required', label: `필수 교정 ${stats.required}`, accent: 'rose' },
      { key: 'typo', label: `오탈자 ${stats.typo}` },
      { key: 'spacing', label: `띄어쓰기 ${stats.spacing}` },
      { key: 'punct', label: `쉼표·부호 ${stats.punct}` },
      { key: 'grammar', label: `호응 ${stats.grammar}` },
      { key: 'structure', label: `중복·구성 ${stats.structure}` },
      { key: 'optional', label: `참고·허용 ${stats.optional}`, accent: 'amber' }
    ];
    wrap.innerHTML = defs.map((d) => {
      const act = scState.filterKey === d.key;
      let cls = 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50';
      if (act) {
        cls = d.accent === 'rose' ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
          : d.accent === 'amber' ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
          : 'bg-violet-600 text-white border-violet-600 shadow-sm';
      } else if (d.accent === 'rose' && stats.required > 0) {
        cls = 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100';
      } else if (d.accent === 'amber' && stats.optional > 0) {
        cls = 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100';
      }
      return `<button type="button" data-sc-filter="${d.key}" class="sc-filter-btn px-2.5 py-1 rounded-full border text-[11px] font-extrabold transition ${cls}">${escapeHtml(d.label)}</button>`;
    }).join('');
  }

  function renderIgnorePanel() {
    const core = getCore();
    const ignoreSet = core ? core.loadIgnoreSet() : new Set();
    const toggleBtn = $('scToggleIgnorePanelBtn');
    const panel = $('scIgnorePanel');
    const chipsWrap = $('scIgnoreChipsWrap');
    if (toggleBtn) {
      toggleBtn.textContent = `⚙️ 예외 단어 관리 (${ignoreSet.size}개)`;
      toggleBtn.classList.toggle('bg-violet-50', scState.ignorePanelOpen);
      toggleBtn.classList.toggle('border-violet-300', scState.ignorePanelOpen);
      toggleBtn.classList.toggle('text-violet-800', scState.ignorePanelOpen);
    }
    if (panel) panel.classList.toggle('hidden', !scState.ignorePanelOpen);
    if ($('scIgnoreInput')) $('scIgnoreInput').disabled = scState.isScanning;
    if ($('scAddIgnoreBtn')) $('scAddIgnoreBtn').disabled = scState.isScanning;
    if ($('scClearIgnoreAskBtn')) {
      $('scClearIgnoreAskBtn').disabled = scState.isScanning;
      $('scClearIgnoreAskBtn').classList.toggle('hidden', scState.confirmClearIgnore || ignoreSet.size === 0);
    }
    if ($('scClearIgnoreYesBtn')) $('scClearIgnoreYesBtn').disabled = scState.isScanning;
    if ($('scClearIgnoreConfirmWrap')) $('scClearIgnoreConfirmWrap').classList.toggle('hidden', !scState.confirmClearIgnore);
    if (chipsWrap) {
      chipsWrap.innerHTML = !ignoreSet.size
        ? '<span class="text-[11px] text-slate-400">등록된 예외 단어가 없습니다. 교정 카드의 [이 단어 무시]를 누르거나 위 칸에서 직접 추가하세요.</span>'
        : Array.from(ignoreSet).map((w) => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 font-bold text-[11px]"><span>${escapeHtml(w)}</span><button type="button" data-sc-del-ignore="${escapeHtml(w)}" ${scState.isScanning ? 'disabled' : ''} title="예외 단어 삭제" class="sc-del-ignore-btn text-slate-400 hover:text-rose-600 disabled:opacity-40 disabled:cursor-not-allowed font-extrabold">×</button></span>`).join('');
    }
  }

  function renderResultsArea(stats) {
    const wrap = $('scResultsWrap');
    if (!wrap) return;
    const prevScrollTop = wrap.scrollTop;
    const core = getCore();
    const safeStats = stats || computeResultStats(scState.results);

    if (!scState.results.length) {
      wrap.innerHTML = scState.isScanning
        ? '<div class="p-8 text-center rounded-2xl border border-dashed border-violet-300 bg-violet-50/40 text-violet-900 space-y-1.5"><div class="text-sm font-extrabold">🔬 AI 심층 국어 교정을 진행하고 있습니다...</div><div class="text-[11px] text-violet-700 font-semibold">완료된 배치부터 발견된 오류가 이곳에 실시간으로 표시됩니다.</div></div>'
        : `<div class="p-8 text-center rounded-2xl border border-dashed border-slate-300 bg-white space-y-2"><div class="text-2xl">📖</div><div class="text-sm font-extrabold text-slate-800">검수할 학생 범위를 선택한 뒤 점검 버튼을 눌러 주세요</div><p class="text-[11px] text-slate-500 leading-relaxed">• <strong>[⚡ 즉시 규칙 점검]</strong>: 오탈자·필수 띄어쓰기·문장 부호·이중 피동·반복 어절을 0.01초 만에 무료 점검합니다.<br />• <strong>[🔬 심층 국어 교정]</strong>: 규칙 점검에 더해 국립국어원 규범 기반 AI 정밀 진단(조사/어미 호응·비문·혼동 철자)을 선택한 속도로 나눠 실행합니다.</p></div>`;
      return;
    }

    const visibleEntries = [];
    scState.results.forEach((entry) => {
      const filteredIssues = (entry.issues || []).filter((iss) => matchesFilterKey(iss, scState.filterKey));
      const showNotice = scState.filterKey === 'all' && (entry.stale || entry.aiFailed || entry.aiAborted);
      if (scState.onlyWithIssues && filteredIssues.length === 0 && !showNotice) return;
      if (scState.filterKey !== 'all' && filteredIssues.length === 0) return;
      visibleEntries.push({ entry, filteredIssues });
    });

    if (!visibleEntries.length) {
      if (scState.isScanning) {
        const doneCnt = Math.max(0, safeStats.studentTotal - safeStats.aiPendingCount);
        wrap.innerHTML = `<div class="p-8 text-center rounded-2xl border border-violet-200 bg-violet-50/50 space-y-1.5"><div class="text-sm font-extrabold text-violet-900">🔬 AI 심층 국어 교정 진행 중... (${doneCnt}/${safeStats.studentTotal}명 완료)</div><div class="text-[11px] text-violet-700 font-semibold">아직 진행 중인 배치가 있습니다. 오류가 발견된 학생부터 이곳에 실시간으로 표시됩니다.</div></div>`;
        return;
      }
      const hasCaution = safeStats.staleCount > 0 || safeStats.aiFailedCount > 0 || safeStats.aiAbortedCount > 0;
      const boxCls = hasCaution ? 'border-amber-200 bg-amber-50/60' : 'border-emerald-200 bg-emerald-50/60';
      const txtCls = hasCaution ? 'text-amber-900' : 'text-emerald-900';
      const msg = scState.filterKey !== 'all'
        ? '선택한 필터 조건에 해당하는 지적 사항이 없습니다.'
        : hasCaution
          ? '일부 학생이 원문 변경, AI 응답 누락, 또는 중단 미점검 상태입니다. 다시 점검해 주세요.'
          : '🎉 모든 대상 학생의 문장에서 순수 국어 오류가 발견되지 않았습니다!';
      wrap.innerHTML = `<div class="p-8 text-center rounded-2xl border ${boxCls} space-y-1.5"><div class="text-sm font-extrabold ${txtCls}">${escapeHtml(msg)}</div>${scState.onlyWithIssues ? '<div class="text-[11px] text-slate-600">전체 학생 원문을 보려면 위 <strong>[오류 있는 학생만 보기]</strong> 체크를 해제해 주세요.</div>' : ''}</div>`;
      return;
    }

    wrap.innerHTML = visibleEntries.map(({ entry, filteredIssues }) => {
      const allIssues = entry.issues || [];
      const reqCount = allIssues.filter((x) => x.severity === 'required').length;
      const optCount = allIssues.filter((x) => x.severity === 'optional').length;
      const checkedRowPatchCnt = allIssues.filter((x) => x.checked && x.patchable !== false).length;

      const aiZeroBadge = entry.aiPending
        ? '<span class="px-2 py-0.5 rounded-full bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-extrabold">⏳ AI 점검 대기</span>'
        : entry.aiAborted
          ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">⏹️ AI 중단·미점검 (규칙만)</span>'
          : entry.aiFailed
            ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">⚠️ AI 응답 누락 (규칙만)</span>'
            : '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">✅ 오류 없음</span>';

      const aiIssueBadge = entry.aiPending
        ? '<span class="px-2 py-0.5 rounded-full bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-extrabold">⏳ AI 대기</span>'
        : entry.aiAborted
          ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">⏹️ AI 미점검</span>'
          : entry.aiFailed
            ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">⚠️ AI 누락</span>'
            : '';

      const statusBadges = entry.stale
        ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">⚠️ 원문 변경 · 재점검 필요</span>'
        : allIssues.length === 0
          ? aiZeroBadge
          : `${reqCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">필수 ${reqCount}건</span>` : ''}${optCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">참고 ${optCount}건</span>` : ''}${aiIssueBadge}`;

      const appliedBadge = entry.appliedCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold">✓ ${entry.appliedCount}건 적용됨</span>` : '';
      const editedBadge = entry.isTeacherEdited
        ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold">직접수정</span>'
        : (!entry.hasFinal ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">AI초안</span>' : '');

      const highlightedSrc = (core && typeof core.buildHighlightedSourceHtml === 'function')
        ? core.buildHighlightedSourceHtml(entry.sourceText, allIssues)
        : escapeHtml(entry.sourceText);

      const errDetail = entry.aiError ? ` (${escapeHtml(entry.aiError)})` : '';
      const aiMissingNote = filteredIssues.length > 0
        ? (entry.aiPending
          ? '<div class="text-[11px] text-violet-700 font-semibold pb-0.5">⏳ AI 심층 교정 대기 중입니다. 규칙 점검 결과가 먼저 표시되었습니다.</div>'
          : entry.aiAborted
            ? '<div class="text-[11px] text-amber-800 font-semibold pb-0.5">⏹️ 이 학생은 중단 요청으로 AI 점검을 건너뛰어 규칙 점검 결과만 표시되었습니다.</div>'
            : entry.aiFailed
              ? `<div class="text-[11px] text-amber-800 font-semibold pb-0.5">⚠️ 이 학생은 AI 응답이 누락되어 규칙 점검 결과만 표시되었습니다.${errDetail}</div>`
              : '')
        : '';

      const issuesHtml = filteredIssues.length === 0
        ? (entry.stale
          ? '<div class="text-[11px] text-amber-800 font-semibold py-1">외부에서 원문이 수정되어 기존 지적을 비웠습니다. 위 점검 버튼으로 다시 검수해 주세요.</div>'
          : entry.aiPending
            ? '<div class="text-[11px] text-violet-700 font-semibold py-1">규칙 점검을 마쳤으며, 현재 AI 심층 교정 순서를 기다리고 있습니다.</div>'
            : entry.aiAborted
              ? '<div class="text-[11px] text-amber-800 font-semibold py-1">중단 요청으로 AI 점검을 건너뛰어 규칙 점검 결과만 표시되었습니다. [🔬 심층 국어 교정]으로 다시 시도해 주세요.</div>'
              : entry.aiFailed
                ? `<div class="text-[11px] text-amber-800 font-semibold py-1">AI 점검이 완료되지 않아 규칙 점검 결과만 표시되었습니다.${errDetail} [🔬 심층 국어 교정]으로 다시 시도해 주세요.</div>`
                : '<div class="text-[11px] text-emerald-700 font-semibold py-1">이 학생은 지적된 사항이 없습니다.</div>')
        : aiMissingNote + filteredIssues.map((iss) => {
            const catMeta = getCategoryMeta(iss.category);
            const sevBadge = iss.severity === 'required'
              ? '<span class="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold shrink-0">필수</span>'
              : '<span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-extrabold shrink-0">참고</span>';
            const srcBadge = iss.source === 'both'
              ? '<span class="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-bold shrink-0">규칙+AI</span>'
              : iss.source === 'ai'
                ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold shrink-0">AI</span>'
                : '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">규칙</span>';
            const diffHtml = iss.patchable === false
              ? `<span class="inline-flex items-center gap-1.5 font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">${escapeHtml(iss.original)} <span class="text-slate-400">→</span> ${escapeHtml(iss.suggested)}</span>`
              : (core && typeof core.renderSpaceVisibleDiff === 'function' ? core.renderSpaceVisibleDiff(iss.original, iss.suggested) : `<span>${escapeHtml(iss.original)} → ${escapeHtml(iss.suggested)}</span>`);
            const ignoreToken = core && typeof core.normalizeIgnoreToken === 'function' ? (core.normalizeIgnoreToken(iss.original) || iss.original) : iss.original;
            const canIgnore = Boolean(iss.patchable !== false && iss.category !== 'punct' && ignoreToken && ignoreToken.trim().length >= 2 && !ignoreToken.includes(','));
            const chkDisabled = scState.isScanning || iss.patchable === false;
            return `<div class="p-2.5 rounded-xl border ${iss.checked ? 'bg-white border-violet-200' : 'bg-slate-50/80 border-slate-200'} space-y-1">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  <input type="checkbox" data-sc-row-id="${escapeHtml(entry.rowId)}" data-sc-uid="${escapeHtml(iss.uid)}" class="sc-issue-chk mt-0.5 accent-violet-600 cursor-pointer disabled:cursor-not-allowed shrink-0" ${iss.checked ? 'checked' : ''} ${chkDisabled ? `disabled title="${iss.patchable === false ? '수동 확인이 필요한 항목입니다' : '점검 진행 중'}"` : ''} />
                  ${sevBadge}<span class="px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${catMeta.cls}">${escapeHtml(catMeta.label)}</span>${srcBadge}<span class="min-w-0">${diffHtml}</span>
                </div>
                ${canIgnore ? `<button type="button" data-sc-ignore-word="${escapeHtml(ignoreToken)}" ${scState.isScanning ? 'disabled' : ''} title="이 단어를 예외 사전에 등록해 다시 지적하지 않음" class="sc-ignore-word-btn shrink-0 px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed text-slate-600 text-[10px] font-bold">이 단어 무시</button>` : ''}
              </div>
              <div class="pl-5 text-[11px] text-slate-600 leading-snug">↳ 근거: ${escapeHtml(iss.reason || '국립국어원 규범 기준 확인')}</div>
            </div>`;
          }).join('');

      return `<article data-sc-card-id="${escapeHtml(entry.rowId)}" class="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5"><span class="font-extrabold text-slate-900">${escapeHtml(entry.no)}번 ${escapeHtml(entry.name)}</span>${editedBadge}${statusBadges}${appliedBadge}</div>
          ${!entry.stale && allIssues.some((x) => x.patchable !== false) ? `<button type="button" data-sc-apply-row="${escapeHtml(entry.rowId)}" ${checkedRowPatchCnt === 0 || scState.isScanning ? 'disabled' : ''} class="sc-apply-row-btn px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-extrabold shadow-sm">이 학생만 적용 (${checkedRowPatchCnt}건)</button>` : ''}
        </div>
        <div class="p-3.5 space-y-2.5">
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap break-keep">${highlightedSrc}</div>
          <div class="space-y-1.5">${issuesHtml}</div>
        </div>
      </article>`;
    }).join('');
    wrap.scrollTop = prevScrollTop;
  }

  function renderAll(ctx) {
    renderScopeCounts(ctx);
    renderPacingSelector();
    const pacingHint = $('scPacingHint');
    if (pacingHint) pacingHint.textContent = resolveAiRetryPolicy(ctx).hintText;
    const stats = computeResultStats(scState.results);
    renderFilterChips(stats);
    renderIgnorePanel();

    const modeBadge = $('scLastModeBadge');
    if (modeBadge) {
      if (scState.isScanning) {
        modeBadge.classList.remove('hidden');
        modeBadge.textContent = 'AI 심층 교정 진행 중...';
      } else if (scState.lastRunMode === 'ai' || scState.lastRunMode === 'local') {
        modeBadge.classList.remove('hidden');
        modeBadge.textContent = scState.lastRunMode === 'ai' ? '최근 점검: 규칙 + AI 심층 교정' : '최근 점검: 즉시 규칙 점검';
      } else {
        modeBadge.classList.add('hidden');
      }
    }

    const noticeBar = $('scStaleNoticeBar');
    if (noticeBar) {
      const notes = [];
      if (!scState.isScanning) {
        if (stats.staleCount > 0) notes.push(`교정 이후 원문이 변경된 학생 ${stats.staleCount}명이 있습니다`);
        if (stats.aiFailedCount > 0) notes.push(`AI 응답이 누락된 학생 ${stats.aiFailedCount}명이 있습니다`);
        if (stats.aiAbortedCount > 0) notes.push(`중단으로 AI 미점검된 학생 ${stats.aiAbortedCount}명이 있습니다`);
      }
      noticeBar.classList.toggle('hidden', !notes.length);
      if (notes.length) noticeBar.textContent = `⚠️ ${notes.join(' · ')}. [⚡ 즉시 규칙 점검] 또는 [🔬 심층 국어 교정]으로 다시 검수해 주세요.`;
    }

    if ($('scOnlyIssuesChk')) $('scOnlyIssuesChk').checked = Boolean(scState.onlyWithIssues);
    if ($('scSelectionBar')) $('scSelectionBar').classList.toggle('hidden', stats.totalIssues === 0);
    if ($('scSelectRequiredBtn')) $('scSelectRequiredBtn').disabled = scState.isScanning;
    if ($('scSelectAllBtn')) $('scSelectAllBtn').disabled = scState.isScanning;
    if ($('scSelectNoneBtn')) $('scSelectNoneBtn').disabled = scState.isScanning;
    if ($('scRunLocalBtn')) $('scRunLocalBtn').disabled = scState.isScanning;
    if ($('scRunAiBtn')) $('scRunAiBtn').disabled = scState.isScanning;

    const abortBtn = $('scAbortBtn');
    if (abortBtn) {
      abortBtn.classList.toggle('hidden', !scState.isScanning);
      if (scState.isScanning && scState.abortRequested) {
        abortBtn.disabled = true;
        abortBtn.textContent = '⏹ 중단 중...';
      } else {
        abortBtn.disabled = false;
        abortBtn.textContent = '⏹ 중단';
      }
    }

    const undoBtn = $('scUndoBtn');
    if (undoBtn) {
      undoBtn.disabled = scState.isScanning || scState.undoStack.length === 0;
      undoBtn.textContent = scState.undoStack.length > 0 ? `↩ 직전 교정 적용 되돌리기 (${scState.undoStack.length})` : '↩ 직전 교정 적용 되돌리기';
    }
    if ($('scCopyReportBtn')) $('scCopyReportBtn').disabled = scState.isScanning || scState.results.length === 0;
    const applyAllBtn = $('scApplyAllSelectedBtn');
    if (applyAllBtn) {
      applyAllBtn.disabled = scState.isScanning || stats.checkedPatchable === 0;
      applyAllBtn.textContent = `✓ 선택 ${stats.checkedPatchable}건 적용`;
    }

    renderResultsArea(stats);
  }

  function runLocalScan(ctxOrGetter, options = {}) {
    const ctx = resolveCtx(ctxOrGetter);
    const core = ensureCoreLoaded(ctx);
    if (!ctx || !core || !ctx.state || !ctx.state.ws) return false;
    if (scState.isScanning && !options.internal) return false;

    const targetEntries = filterEntriesByScope(getAllWrittenEntries(ctx), scState.scope);
    if (!targetEntries.length) {
      notify(ctx, '검수할 대상 학생 문장이 없습니다. 검수 대상 범위를 확인해 주세요.', 'warn');
      return false;
    }

    const ignoreSet = core.loadIgnoreSet();
    scState.results = targetEntries.map((entry) => ({
      ...entry,
      issues: core.runLocalGrammarScan(entry.sourceText, ignoreSet),
      appliedCount: 0,
      stale: false,
      aiPending: false,
      aiFailed: false,
      aiAborted: false,
      aiError: ''
    }));
    scState.lastRunMode = 'local';
    if (!options.internal) {
      scState.filterKey = 'all';
      setProgressUi(0, '', false);
      renderAll(ctx);
    }

    if (!options.silent) {
      const stats = computeResultStats(scState.results);
      notify(
        ctx,
        stats.totalIssues > 0
          ? `⚡ 즉시 규칙 점검 완료: ${stats.studentTotal}명 중 ${stats.studentsWithIssues}명 · 총 ${stats.totalIssues}건 (필수 ${stats.required} · 참고 ${stats.optional})`
          : `🎉 즉시 규칙 점검 완료: ${stats.studentTotal}명 전원 확정 규칙 오류 없음!`,
        stats.totalIssues > 0 ? 'info' : 'success'
      );
    }
    return true;
  }

  async function runAiScan(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const core = ensureCoreLoaded(ctx);
    if (!ctx || !core || !ctx.state || !ctx.state.ws) return false;
    if (scState.isScanning) {
      notify(ctx, '이미 국어 교정 작업이 진행 중입니다.', 'warn');
      return false;
    }
    if (ctx.state.isGeneratingAi) {
      notify(ctx, '다른 AI 작업(평가문 생성·자동 교정)이 진행 중입니다. 완료 또는 중단 후 다시 시도해 주세요.', 'warn');
      return false;
    }
    if (!runLocalScan(ctx, { silent: true, internal: true })) return false;

    const conn = ctx.state.conn || {};
    if (conn.aiEngine === 'gemini_neon_bridge') {
      notify(ctx, 'Neon 브릿지 모드에서는 심층 자동 호출이 지원되지 않아 즉시 규칙 점검 결과만 표시했습니다.', 'info');
      renderAll(ctx);
      return false;
    }
    if (conn.aiEngine === 'gemini_direct_key' && !String(conn.apiKey || '').trim()) {
      notify(ctx, '직접 입력 Gemini API Key가 비어 있어 즉시 규칙 점검 결과만 표시했습니다. [🔑 GAS·AI]에서 키를 입력해 주세요.', 'warn');
      renderAll(ctx);
      return false;
    }
    if (!conn.gasUrl && !conn.apiKey) {
      notify(ctx, 'GAS URL 또는 Gemini API Key가 없어 즉시 규칙 점검 결과만 표시했습니다. [🔑 GAS·AI]에서 키를 설정하면 AI 심층 교정을 사용할 수 있습니다.', 'warn');
      renderAll(ctx);
      return false;
    }
    if (typeof ctx.callGasApi !== 'function') {
      notify(ctx, 'AI 통신 함수(callGasApi)를 찾을 수 없어 즉시 규칙 점검 결과만 표시했습니다.', 'warn');
      renderAll(ctx);
      return false;
    }

    const runner = ensureRunnerLoaded(ctx);
    if (!runner) {
      renderAll(ctx);
      return false;
    }

    const retryPolicy = resolveAiRetryPolicy(ctx);
    const myEpoch = ctx.state.workspaceEpoch;
    const myRunId = ++scState.activeRunId;
    const lockState = ctx.state;
    const targetResults = scState.results;
    const ignoreSet = core.loadIgnoreSet();
    const protectedNames = core.collectProtectedNames(ctx.state.ws, ignoreSet);

    targetResults.forEach((entry) => {
      entry.aiPending = true;
      entry.aiFailed = false;
      entry.aiAborted = false;
      entry.aiError = '';
    });

    scState.isScanning = true;
    scState.abortRequested = false;
    scState.abortedByClose = false;
    scState.aiLockOwnerId = myRunId;
    scState.aiLockStateRef = lockState;
    lockState.isGeneratingAi = true;
    scState.lastRunMode = 'ai';
    scState.filterKey = 'all';
    setProgressUi(5, `🔬 심층 국어 교정 준비 중... (0/${targetResults.length}명)`, true);
    renderAll(ctx);

    let summary = null;
    let closedByUser = false;
    try {
      summary = await runner.run({
        core,
        callApi: (payload, reqOptions) => {
          const callOpts = reqOptions && reqOptions.signal ? { signal: reqOptions.signal } : undefined;
          return ctx.callGasApi('callGemini', payload, callOpts);
        },
        entries: targetResults,
        mode: scState.pacingMode,
        timeoutMs: (global.ApiIO && global.ApiIO.DEFAULT_DIRECT_TIMEOUT_MS) || 35000,
        maxRetries: retryPolicy.maxRetries,
        ignoreSet,
        protectedNames,
        isEpochValid: () => myEpoch === ctx.state.workspaceEpoch && myRunId === scState.activeRunId,
        onProgress: (info) => {
          if (myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId) return;
          if (!scState.abortRequested && info) {
            setProgressUi(info.pct, info.label, true);
          }
        },
        onBatchUpdate: (upd) => {
          if (myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId) return;
          if (upd && Array.isArray(upd.batch)) {
            upd.batch.forEach((e) => { e.aiPending = false; });
          }
          renderAll(ctx);
        }
      });
    } catch (err) {
      summary = {
        ok: false,
        busy: false,
        staleEpoch: myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId,
        error: (err && err.message) || String(err)
      };
    } finally {
      closedByUser = Boolean(scState.abortedByClose);
      scState.abortedByClose = false;
      targetResults.forEach((e) => { e.aiPending = false; });
      if (scState.aiLockOwnerId === myRunId) releaseAiLockIfOwned();
      if (myEpoch === ctx.state.workspaceEpoch && myRunId === scState.activeRunId) {
        scState.isScanning = false;
      }
    }

    if (myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId) return false;
    if (!summary || summary.staleEpoch) return false;

    if (summary.busy) {
      notify(ctx, summary.error || '이미 국어 교정 작업이 진행 중입니다.', 'warn');
      renderAll(ctx);
      return false;
    }

    if (summary.error && summary.totalBatches === undefined) {
      setProgressUi(0, '', false);
      notify(ctx, summary.error, 'error');
      renderAll(ctx);
      return false;
    }

    const stats = computeResultStats(scState.results);
    const countLine = `${stats.studentTotal}명 중 ${stats.studentsWithIssues}명 · 총 ${stats.totalIssues}건 (필수 ${stats.required} · 참고 ${stats.optional})`;

    if (!summary.ok) {
      setProgressUi(summary.summaryPct, summary.statusLabel || '⚠️ 일부 교정 누락', true);
      const toastMsg = closedByUser
        ? (summary.hasPartialIssues
          ? `⏹️ 교정 창을 닫아 중단했습니다. ${summary.toastMessage || '일부 교정 항목이 누락되었습니다.'}${stats.totalIssues > 0 ? ` · 현재까지 ${stats.totalIssues}건 발견` : ''}`
          : `⏹️ 교정 창을 닫아 AI 심층 교정을 안전하게 중단했습니다. (완료 ${summary.completedBatches}/${summary.totalBatches} 배치 · 미점검 ${summary.abortedStudents}명)`)
        : (summary.toastMessage
          ? `${summary.toastMessage}${stats.totalIssues > 0 ? ` · 현재까지 ${stats.totalIssues}건 발견` : ''}`
          : '일부 교정 항목이 누락되었습니다.');
      notify(ctx, toastMsg, summary.toastType || 'warn');
    } else {
      setProgressUi(100, `${summary.statusLabel} · ${countLine}`, true);
      notify(
        ctx,
        stats.totalIssues > 0
          ? `${summary.toastMessage} · 총 ${stats.totalIssues}건 발견 (필수 ${stats.required}건 기본 체크 · 참고 ${stats.optional}건 선택 확인)`
          : `${summary.toastMessage} · ${stats.studentTotal}명 전원 오류 없음!`,
        'success'
      );
    }

    renderAll(ctx);
    return Boolean(summary.ok);
  }

  function applyIssuesForEntries(ctx, targetEntries) {
    const core = ensureCoreLoaded(ctx);
    if (!ctx || !core || !ctx.state || !ctx.state.ws) return false;
    if (checkLocked(ctx, '국어 교정 적용')) return false;
    if (scState.isScanning) {
      notify(ctx, '교정 점검이 끝난 뒤 적용해 주세요.', 'warn');
      return false;
    }
    if (ctx.state.isGeneratingAi) {
      notify(ctx, '다른 AI 작업이 진행 중입니다. 완료 또는 중단 후 적용해 주세요.', 'warn');
      return false;
    }

    const r2ById = new Map((ctx.state.ws.tab2Rows || []).map((r) => [String(r._id), r]));
    const ignoreSet = core.loadIgnoreSet();
    const candidates = (Array.isArray(targetEntries) ? targetEntries : [])
      .map((entry) => ({
        entry,
        r2: r2ById.get(String(entry.rowId)),
        selectedPatches: (entry.issues || []).filter((x) => x.checked && x.patchable !== false)
      }))
      .filter((x) => x.r2 && x.selectedPatches.length > 0);

    if (!candidates.length) {
      notify(ctx, '적용할 교정 항목을 먼저 체크해 주세요.', 'warn');
      return false;
    }

    const resultsBackup = deepCloneResults(scState.results);
    const rowsBackup = [];
    let totalApplied = 0;
    let totalSkipped = 0;
    let changedStudents = 0;
    const stamp = nowKst(ctx);

    candidates.forEach(({ entry, r2, selectedPatches }) => {
      const cur = readRowTexts(r2);
      if (entry.stale || cur.text !== entry.sourceText) {
        entry.sourceText = cur.text;
        entry.issues = [];
        entry.stale = true;
        entry.aiPending = false;
        entry.aiFailed = false;
        entry.aiAborted = false;
        entry.aiError = '';
        totalSkipped += selectedPatches.length;
        return;
      }

      const applied = core.applyPatchesToText(entry.sourceText, selectedPatches);
      totalSkipped += applied.skippedCount;
      if (applied.appliedCount <= 0) return;

      rowsBackup.push({
        rowId: entry.rowId,
        prevFinal: r2['최종 출력본(교사 수정)'] == null ? '' : r2['최종 출력본(교사 수정)'],
        prevChars: r2['글자수'],
        prevBytes: r2['나이스 바이트'],
        prevUpdatedAt: r2['최종 수정일시'],
        afterText: applied.text
      });

      r2['최종 출력본(교사 수정)'] = applied.text;
      r2['글자수'] = applied.text.length;
      r2['나이스 바이트'] = calcNeisBytes(ctx, applied.text);
      r2['최종 수정일시'] = stamp;

      entry.sourceText = applied.text;
      entry.hasFinal = true;
      entry.isTeacherEdited = applied.text.trim() !== String(entry.aiText || '').trim();
      entry.appliedCount = (entry.appliedCount || 0) + applied.appliedCount;
      entry.issues = typeof core.reconcileRemainingIssues === 'function'
        ? core.reconcileRemainingIssues(entry.issues, applied.text, applied.appliedPatches, ignoreSet)
        : core.runLocalGrammarScan(applied.text, ignoreSet);

      totalApplied += applied.appliedCount;
      changedStudents += 1;
    });

    if (totalApplied === 0 || !rowsBackup.length) {
      renderAll(ctx);
      notify(ctx, '적용 가능한 패치가 없습니다. (원문 변경 또는 겹치는 구간 — 재점검 후 다시 시도해 주세요.)', 'warn');
      return false;
    }

    scState.undoStack.push({ epoch: ctx.state.workspaceEpoch, rowsBackup, resultsBackup, appliedTotal: totalApplied });
    if (scState.undoStack.length > MAX_UNDO_STACK) scState.undoStack.shift();

    refreshTab2View(ctx);
    scheduleSync(ctx, false);
    renderAll(ctx);
    notify(ctx, `✅ ${changedStudents}명 문장에 총 ${totalApplied}건의 교정 사항을 적용했습니다.${totalSkipped > 0 ? ` (겹침·불일치 ${totalSkipped}건 건너뜀)` : ''}`, 'success');
    return true;
  }

  function undoLastApply(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !scState.undoStack.length) return false;
    if (scState.isScanning) return false;
    if (ctx.state.isGeneratingAi) {
      notify(ctx, '다른 AI 작업이 진행 중입니다. 완료 또는 중단 후 되돌려 주세요.', 'warn');
      return false;
    }
    if (checkLocked(ctx, '교정 되돌리기')) return false;

    const snap = scState.undoStack[scState.undoStack.length - 1];
    if (snap.epoch !== ctx.state.workspaceEpoch) {
      scState.undoStack = [];
      renderAll(ctx);
      notify(ctx, '시트가 변경되어 이전 시트의 되돌리기 기록을 비웠습니다.', 'info');
      return false;
    }

    scState.undoStack.pop();
    const r2ById = new Map((ctx.state.ws.tab2Rows || []).map((r) => [String(r._id), r]));
    const restoredIds = new Set();
    let skippedUndo = 0;

    (snap.rowsBackup || []).forEach((b) => {
      const r2 = r2ById.get(String(b.rowId));
      if (!r2 || String(r2['최종 출력본(교사 수정)'] || '') !== String(b.afterText)) {
        skippedUndo += 1;
        return;
      }
      r2['최종 출력본(교사 수정)'] = b.prevFinal;
      r2['글자수'] = b.prevChars;
      r2['나이스 바이트'] = b.prevBytes;
      r2['최종 수정일시'] = b.prevUpdatedAt;
      restoredIds.add(String(b.rowId));
    });

    if (restoredIds.size === (snap.rowsBackup || []).length && restoredIds.size > 0) {
      scState.results = deepCloneResults(snap.resultsBackup);
    } else if (restoredIds.size > 0) {
      const backupById = new Map(deepCloneResults(snap.resultsBackup).map((e) => [String(e.rowId), e]));
      scState.results = scState.results.map((cur) => restoredIds.has(String(cur.rowId)) && backupById.has(String(cur.rowId)) ? backupById.get(String(cur.rowId)) : cur);
    }
    syncResultsWithWorkspace(ctx);

    if (restoredIds.size > 0) {
      refreshTab2View(ctx);
      scheduleSync(ctx, false);
    }
    renderAll(ctx);

    if (restoredIds.size === 0) {
      notify(ctx, `외부에서 문장이 이미 수정되어 되돌리기를 건너뛰었습니다. (보호 ${skippedUndo}명)`, 'warn');
      return false;
    }
    notify(
      ctx,
      skippedUndo > 0
        ? `↩ ${restoredIds.size}명 교정을 되돌렸습니다. (외부 수정 ${skippedUndo}명은 보호하여 유지)`
        : `↩ 직전 교정 적용(${snap.appliedTotal}건)을 원상 복구했습니다.`,
      skippedUndo > 0 ? 'warn' : 'info'
    );
    return true;
  }

  function addIgnoreWords(ctx, rawInput, options = {}) {
    if (scState.isScanning) return 0;
    const core = ensureCoreLoaded(ctx);
    if (!core) return 0;
    const splitComma = options.splitComma !== false;
    const rawList = splitComma ? String(rawInput || '').split(',') : [String(rawInput || '')];
    const tokens = rawList.map((s) => core.normalizeIgnoreToken(s)).filter((s) => s.length >= 2);
    if (!tokens.length) {
      notify(ctx, '예외로 등록할 2글자 이상의 단어를 입력해 주세요.', 'warn');
      return 0;
    }
    const ignoreSet = core.loadIgnoreSet();
    let added = 0;
    tokens.forEach((tok) => {
      if (!ignoreSet.has(tok)) {
        ignoreSet.add(tok);
        added += 1;
      }
    });
    core.saveIgnoreSet(ignoreSet);
    let removedIssues = 0;
    scState.results.forEach((entry) => {
      const before = entry.issues.length;
      entry.issues = entry.issues.filter((iss) => !core.isIgnoredIssue(iss, ignoreSet));
      removedIssues += (before - entry.issues.length);
    });
    renderAll(ctx);
    notify(
      ctx,
      added > 0
        ? `📌 예외 단어 ${added}개를 등록했습니다.${removedIssues > 0 ? ` (현재 목록 ${removedIssues}건 숨김)` : ''}`
        : '이미 예외 사전에 등록된 단어입니다.',
      'success'
    );
    return added;
  }

  function removeIgnoreWord(ctx, word) {
    if (scState.isScanning) return;
    const core = ensureCoreLoaded(ctx);
    if (!core || !word) return;
    const ignoreSet = core.loadIgnoreSet();
    ignoreSet.delete(word);
    core.saveIgnoreSet(ignoreSet);
    renderIgnorePanel();
    notify(ctx, `예외 단어 '${word}'을(를) 삭제했습니다. 다시 점검하면 검사 대상에 포함됩니다.`, 'info');
  }

  function clearAllIgnoreWords(ctx) {
    if (scState.isScanning) return;
    const core = ensureCoreLoaded(ctx);
    if (!core) return;
    core.saveIgnoreSet(new Set());
    scState.confirmClearIgnore = false;
    renderIgnorePanel();
    notify(ctx, '예외 단어 사전을 모두 비웠습니다.', 'info');
  }

  function copyReport(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !scState.results.length) {
      notify(ctx, '복사할 교정 결과가 없습니다.', 'warn');
      return false;
    }
    const m = (ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    const stats = computeResultStats(scState.results);
    const runner = getRunner();
    const modeInfo = runner && typeof runner.getModeConfig === 'function' ? runner.getModeConfig(scState.pacingMode) : null;
    const speedLabel = modeInfo ? ` · ${modeInfo.shortLabel}` : '';
    const titleParts = [m.grade ? `${m.grade}학년` : '', m.classNo ? `${m.classNo}반` : '', m.subject || m.shortTitle || '', '순수 국어 정밀 교정 리포트'].filter(Boolean);
    const lines = [
      `[${titleParts.join(' ')}]`,
      `점검 방식: ${scState.lastRunMode === 'ai' ? `로컬 규칙 + AI 심층 교정${speedLabel}` : '즉시 규칙 점검'}`,
      `요약: 대상 ${stats.studentTotal}명 중 지적 ${stats.studentsWithIssues}명 · 총 ${stats.totalIssues}건 (필수 ${stats.required} / 참고 ${stats.optional})${stats.staleCount ? ` · 재점검 필요 ${stats.staleCount}명` : ''}${stats.aiFailedCount ? ` · AI 응답 누락 ${stats.aiFailedCount}명` : ''}${stats.aiAbortedCount ? ` · AI 중단 미점검 ${stats.aiAbortedCount}명` : ''}`,
      ''
    ];
    let hasAny = false;
    scState.results.forEach((entry) => {
      const hasIssues = entry.issues && entry.issues.length > 0;
      if (!hasIssues && !entry.stale && !entry.aiFailed && !entry.aiAborted) return;
      hasAny = true;
      const errNote = entry.aiError ? `:${entry.aiError}` : '';
      const flag = entry.stale
        ? ' [원문 변경·재점검 필요]'
        : (entry.aiAborted ? ' [AI 중단·미점검·규칙만]' : (entry.aiFailed ? ` [AI 응답 누락·규칙만${errNote}]` : ''));
      lines.push(`■ ${entry.no}번 ${entry.name} (${entry.issues.length}건)${flag}`);
      entry.issues.forEach((iss) => {
        lines.push(`  - [${iss.severity === 'required' ? '필수' : '참고'}·${getCategoryMeta(iss.category).label}] '${iss.original}' → '${iss.suggested}' (${iss.reason})`);
      });
      lines.push('');
    });
    if (!hasAny) lines.push('모든 대상 학생의 문장에서 국어 오류가 발견되지 않았습니다.');
    const ok = copyTextSafe(lines.join('\n'));
    notify(ctx, ok ? '📋 국어 교정 리포트를 클립보드에 복사했습니다.' : '클립보드 복사가 차단되었습니다.', ok ? 'success' : 'warn');
    return ok;
  }

  function ensureModalMounted() {
    if ($('spellCheckModal') && modalMounted) return;
    if (!$('spellCheckModal')) {
      const host = $('frameModalsMount') || document.body;
      const wrapper = document.createElement('div');
      wrapper.innerHTML = buildModalHtml().trim();
      if (wrapper.firstElementChild) host.appendChild(wrapper.firstElementChild);
    }
    if (modalMounted) return;
    modalMounted = true;

    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on('scCloseModalBtn', 'click', close);
    on('scFooterCloseBtn', 'click', close);
    const modal = $('spellCheckModal');
    if (modal) {
      modal.addEventListener('change', (e) => {
        if (e.target && e.target.name === 'scScopeRadio' && !scState.isScanning) {
          scState.scope = e.target.value || 'all';
        }
      });
    }
    on('scPacingModesWrap', 'click', (e) => {
      if (scState.isScanning) return;
      const btn = e.target.closest('.sc-pacing-btn');
      if (!btn) return;
      const next = btn.dataset.scPacing;
      if (next === 'fast' || next === 'safe' || next === 'ultra') {
        scState.pacingMode = next;
        savePacingMode(next);
        renderPacingSelector();
      }
    });
    on('scRunLocalBtn', 'click', () => runLocalScan(resolveCtx()));
    on('scRunAiBtn', 'click', () => runAiScan(resolveCtx()));
    on('scAbortBtn', 'click', () => {
      if (!scState.isScanning) return;
      scState.abortRequested = true;
      const abortBtn = $('scAbortBtn');
      if (abortBtn) {
        abortBtn.disabled = true;
        abortBtn.textContent = '⏹ 중단 중...';
      }
      if ($('scProgressLabel')) $('scProgressLabel').textContent = '⏹️ 사용자 요청으로 즉시 중단 처리 중...';
      const runner = getRunner();
      if (runner && typeof runner.abort === 'function') runner.abort('user');
      notify(resolveCtx(), '⏹️ AI 심층 교정을 즉시 중단합니다...', 'warn');
    });
    on('scFilterChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.sc-filter-btn');
      if (!btn) return;
      scState.filterKey = btn.dataset.scFilter || 'all';
      renderAll(resolveCtx());
    });
    on('scOnlyIssuesChk', 'change', (e) => {
      scState.onlyWithIssues = Boolean(e.target.checked);
      renderResultsArea(computeResultStats(scState.results));
    });
    on('scToggleIgnorePanelBtn', 'click', () => {
      scState.ignorePanelOpen = !scState.ignorePanelOpen;
      scState.confirmClearIgnore = false;
      renderIgnorePanel();
      if (scState.ignorePanelOpen && !scState.isScanning && $('scIgnoreInput')) $('scIgnoreInput').focus();
    });
    on('scAddIgnoreBtn', 'click', () => {
      const inp = $('scIgnoreInput');
      if (inp && addIgnoreWords(resolveCtx(), inp.value, { splitComma: true }) > 0) inp.value = '';
    });
    on('scIgnoreInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (addIgnoreWords(resolveCtx(), e.target.value, { splitComma: true }) > 0) e.target.value = '';
      }
    });
    on('scIgnoreChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.sc-del-ignore-btn');
      if (btn) removeIgnoreWord(resolveCtx(), btn.dataset.scDelIgnore || '');
    });
    on('scClearIgnoreAskBtn', 'click', () => {
      if (scState.isScanning) return;
      scState.confirmClearIgnore = true;
      renderIgnorePanel();
    });
    on('scClearIgnoreNoBtn', 'click', () => {
      scState.confirmClearIgnore = false;
      renderIgnorePanel();
    });
    on('scClearIgnoreYesBtn', 'click', () => clearAllIgnoreWords(resolveCtx()));
    on('scSelectRequiredBtn', 'click', () => {
      if (scState.isScanning) return;
      scState.results.forEach((e) => (e.issues || []).forEach((iss) => { iss.checked = Boolean(iss.patchable !== false && iss.severity === 'required'); }));
      renderAll(resolveCtx());
    });
    on('scSelectAllBtn', 'click', () => {
      if (scState.isScanning) return;
      scState.results.forEach((e) => (e.issues || []).forEach((iss) => { if (iss.patchable !== false && matchesFilterKey(iss, scState.filterKey)) iss.checked = true; }));
      renderAll(ctxOrNull());
    });
    on('scSelectNoneBtn', 'click', () => {
      if (scState.isScanning) return;
      scState.results.forEach((e) => (e.issues || []).forEach((iss) => { if (matchesFilterKey(iss, scState.filterKey)) iss.checked = false; }));
      renderAll(resolveCtx());
    });
    on('scResultsWrap', 'change', (e) => {
      if (scState.isScanning) return;
      const chk = e.target.closest('.sc-issue-chk');
      if (!chk) return;
      const entry = scState.results.find((x) => String(x.rowId) === String(chk.dataset.scRowId));
      const iss = entry && (entry.issues || []).find((x) => x.uid === chk.dataset.scUid);
      if (!iss || iss.patchable === false) return;
      iss.checked = Boolean(chk.checked);
      renderAll(resolveCtx());
    });
    on('scResultsWrap', 'click', (e) => {
      if (scState.isScanning) return;
      const ctx = resolveCtx();
      const ignoreBtn = e.target.closest('.sc-ignore-word-btn');
      if (ignoreBtn) {
        addIgnoreWords(ctx, ignoreBtn.dataset.scIgnoreWord || '', { splitComma: false });
        return;
      }
      const rowApplyBtn = e.target.closest('.sc-apply-row-btn');
      if (rowApplyBtn) {
        const entry = scState.results.find((x) => String(x.rowId) === String(rowApplyBtn.dataset.scApplyRow));
        if (entry) applyIssuesForEntries(ctx, [entry]);
      }
    });
    on('scUndoBtn', 'click', () => undoLastApply(resolveCtx()));
    on('scCopyReportBtn', 'click', () => copyReport(resolveCtx()));
    on('scApplyAllSelectedBtn', 'click', () => applyIssuesForEntries(resolveCtx(), scState.results));

    if (!globalKeyBound) {
      globalKeyBound = true;
      document.addEventListener('keydown', (e) => {
        const m = $('spellCheckModal');
        if (e.key === 'Escape' && m && !m.classList.contains('hidden')) {
          e.preventDefault();
          e.stopPropagation();
          if (scState.confirmClearIgnore) {
            scState.confirmClearIgnore = false;
            renderIgnorePanel();
          } else {
            close();
          }
        }
      });
    }
  }

  function ctxOrNull() {
    return resolveCtx();
  }

  function open(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return false;
    if (!ensureCoreLoaded(ctx)) return false;
    if (typeof ctxOrGetter === 'function') ctxResolver = ctxOrGetter;
    else if (ctxOrGetter) ctxResolver = () => ctxOrGetter;

    ensureModalMounted();
    const currentEpoch = ctx.state.workspaceEpoch;
    if (scState.lastEpoch !== currentEpoch) {
      resetModalStateForEpoch(currentEpoch);
    } else if (!scState.isScanning && scState.results.length > 0) {
      const syncStatus = syncResultsWithWorkspace(ctx);
      if (syncStatus === 'reset') notify(ctx, '학생 목록이 변경되어 이전 국어 교정 결과를 초기화했습니다.', 'info');
    }

    const modal = $('spellCheckModal');
    if (modal) modal.classList.remove('hidden');
    renderAll(ctx);
    return true;
  }

  function close() {
    if (scState.isScanning && !scState.abortRequested) {
      scState.abortRequested = true;
      scState.abortedByClose = true;
      const abortBtn = $('scAbortBtn');
      if (abortBtn) {
        abortBtn.disabled = true;
        abortBtn.textContent = '⏹ 중단 중...';
      }
      if ($('scProgressLabel')) $('scProgressLabel').textContent = '⏹️ 교정 창을 닫아 즉시 중단 처리 중...';
      const runner = getRunner();
      if (runner && typeof runner.abort === 'function') runner.abort('user');
    }
    const modal = $('spellCheckModal');
    if (modal) modal.classList.add('hidden');
  }

  global.SpellCheck = {
    open,
    close,
    runLocalScan,
    runAiScan,
    applySelected: () => applyIssuesForEntries(resolveCtx(), scState.results),
    undoLastApply,
    copyReport
  };
})(window);
