/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 순수 국어 정밀 교열 UI·배치 제어기 (spell-check2.js)
 *
 * [역할]
 * - spell-check.js(window.SpellCheckCore) 핵심 엔진을 호출하여 독립 교열 모달(#spellCheckModal)을 전담
 * - 기존 tab2-review.js의 window.SpellCheck.open(ctxResolver) 호출과 100% 호환 (tab2-review.js 수정 0줄)
 * - 6중 검증(r2._guardDetail)·Phase H 미리보기·탭 2 표 레이아웃과 완전히 분리된 독립 워크벤치
 * - 주요 기능:
 *   · 검수 범위 선택: 전체 작성 학생 / 직접 수정한 학생만 / 체크 학생만 (실시간 인원 표시)
 *   · 2계층 실행: [⚡ 즉시 규칙 점검(0초·무료)] + [🔬 심층 국어 교열(AI 포함 · 8명 배치 · 중단 지원)]
 *   · 심각도([필수 교정] vs [참고·허용])·5대 카테고리 필터 · 오류 있는 학생만 보기 · 예외 단어(무시 사전) 관리
 *   · 공백(␣)·쉼표(,) 가시화 Diff · 원문 하이라이트 · 행별/전체 선택 역순 패치 적용
 *   · 직전 교열 적용 1-Click 되돌리기(Undo) 및 검수 리포트 클립보드 복사
 * - 주요 안전 패치 반영:
 *   · #4 시트 전환 시 이전 결과·되돌리기·진행률·필터 자동 초기화(scState.lastEpoch)
 *   · #5 AI 배치 비동기 진행 중 시트 전환·재실행 시 이전 응답 침범 차단(myEpoch + activeRunId 가드)
 *   · #6 부분 패치 적용 후 미체크 AI 지적 및 로컬 미체크 상태 재정렬 보존(core.reconcileRemainingIssues)
 */
(function (global) {
  'use strict';

  const AI_BATCH_SIZE = 8;
  const AI_BATCH_DELAY_MS = 700;
  const MAX_UNDO_STACK = 10;

  // =========================================================================
  // 1. 모듈 내부 상태 (시트 전환 epoch · 비동기 실행 토큰 · 필터 · 되돌리기)
  // =========================================================================
  const scState = {
    lastEpoch: null,            // #4 시트 전환 감지용 epoch
    activeRunId: 0,             // #5 비동기 배치 실행 식별 토큰
    isScanning: false,
    abortRequested: false,
    lastRunMode: '',            // '' | 'local' | 'ai'
    scope: 'all',               // 'all' | 'edited' | 'checked'
    filterKey: 'all',           // 'all' | 'required' | 'optional' | 'typo' | 'spacing' | 'punct' | 'grammar' | 'structure'
    onlyWithIssues: true,
    ignorePanelOpen: false,
    confirmClearIgnore: false,  // confirm() 대신 2단계 인라인 확인 상태
    results: [],                // [{ rowId, no, name, aiText, sourceText, hasFinal, isTeacherEdited, isChecked, issues, appliedCount }]
    undoStack: []               // [{ epoch, rowsBackup, resultsBackup, appliedTotal }]
  };

  let ctxResolver = null;
  let lastKnownCtx = null;
  let modalMounted = false;
  let globalKeyBound = false;

  // =========================================================================
  // 2. 공용 헬퍼 · 핵심 엔진(SpellCheckCore) 안전 참조
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function getCore() {
    return global.SpellCheckCore || null;
  }

  function ensureCoreLoaded(ctx) {
    const core = getCore();
    if (core && typeof core.runLocalGrammarScan === 'function') return core;
    notify(
      ctx,
      '국어 교열 핵심 엔진(spell-check.js)이 로드되지 않았습니다. 파일 저장 및 스크립트 순서 확인 후 Ctrl+Shift+R로 새로고침해 주세요.',
      'error'
    );
    return null;
  }

  function resolveCtx(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      const resolved = ctxOrGetter();
      if (resolved) lastKnownCtx = resolved;
      return resolved;
    }
    if (ctxOrGetter) {
      lastKnownCtx = ctxOrGetter;
      return ctxOrGetter;
    }
    if (typeof ctxResolver === 'function') {
      const resolved = ctxResolver();
      if (resolved) lastKnownCtx = resolved;
      return resolved;
    }
    return lastKnownCtx;
  }

  function escapeHtml(s) {
    const core = getCore();
    if (core && typeof core.escapeHtml === 'function') {
      return core.escapeHtml(s);
    }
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
    if (ctx && typeof ctx.guardLocked === 'function') {
      return ctx.guardLocked(actionName);
    }
    if (ctx && ctx.state && ctx.state.ws && ctx.state.ws.locked) {
      notify(ctx, `🔒 평가가 잠금 상태입니다. (${actionName} 불가)`, 'warn');
      return true;
    }
    return false;
  }

  function calcNeisBytes(ctx, text) {
    if (ctx && typeof ctx.calcNeisBytes === 'function') {
      return ctx.calcNeisBytes(text);
    }
    if (global.ApiIO && typeof global.ApiIO.calcNeisBytes === 'function') {
      return global.ApiIO.calcNeisBytes(text);
    }
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    }
    return bytes;
  }

  function nowKst(ctx) {
    if (ctx && typeof ctx.nowKst === 'function') {
      return ctx.nowKst();
    }
    if (global.ApiIO && typeof global.ApiIO.nowKst === 'function') {
      return global.ApiIO.nowKst();
    }
    return new Date().toLocaleString('ko-KR');
  }

  function copyTextSafe(text) {
    if (global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') {
      return global.ApiIO.copyTextSafe(text);
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text == null ? '' : text);
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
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
    if (ctx && typeof ctx.revalidateAllTab2Rows === 'function') {
      ctx.revalidateAllTab2Rows(true);
    }
    if (global.Tab2Review && typeof global.Tab2Review.renderTab2 === 'function') {
      global.Tab2Review.renderTab2(ctx);
    }
  }

  function getCategoryMeta(catKey) {
    const core = getCore();
    if (core && core.CATEGORY_META && core.CATEGORY_META[catKey]) {
      return core.CATEGORY_META[catKey];
    }
    return { label: '기타 교열', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }

  function deepCloneResults(list) {
    try {
      return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
    } catch (_) {
      return [];
    }
  }

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // =========================================================================
  // 3. 시트 상태 초기화(#4) · 대상 학생 추출 · 집계/필터 유틸리티
  // =========================================================================
  function resetModalStateForEpoch(nextEpoch) {
    scState.lastEpoch = nextEpoch;
    scState.activeRunId += 1; // 진행 중이던 이전 비동기 배치 결과 무효화
    scState.isScanning = false;
    scState.abortRequested = false;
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
      const r1 = rows1[idx] || {};
      const rawFinal = String(r2['최종 출력본(교사 수정)'] || '');
      const rawAi = String(r2['AI 중간 결과값'] || '');
      const hasFinal = rawFinal.trim().length > 0;
      const sourceText = hasFinal ? rawFinal : rawAi;
      if (!sourceText.trim()) return;

      const isTeacherEdited = hasFinal && rawFinal.trim() !== rawAi.trim();
      const no = r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : (idx + 1);
      const name = String(r2['이름'] || '').trim() || '(이름 없음)';

      entries.push({
        rowId: r2._id,
        no,
        name,
        aiText: rawAi,
        sourceText,
        hasFinal,
        isTeacherEdited,
        isChecked: Boolean(r1._checked),
        issues: [],
        appliedCount: 0
      });
    });

    return entries;
  }

  function filterEntriesByScope(allEntries, scope) {
    if (scope === 'edited') return allEntries.filter((e) => e.isTeacherEdited);
    if (scope === 'checked') return allEntries.filter((e) => e.isChecked);
    return allEntries;
  }

  function computeResultStats(results) {
    const stats = {
      studentTotal: 0,
      studentsWithIssues: 0,
      totalIssues: 0,
      required: 0,
      optional: 0,
      typo: 0,
      spacing: 0,
      punct: 0,
      grammar: 0,
      structure: 0,
      checkedPatchable: 0,
      checkedRequired: 0,
      checkedOptional: 0
    };

    (Array.isArray(results) ? results : []).forEach((entry) => {
      stats.studentTotal += 1;
      const issues = Array.isArray(entry.issues) ? entry.issues : [];
      if (issues.length > 0) stats.studentsWithIssues += 1;

      issues.forEach((iss) => {
        stats.totalIssues += 1;
        if (iss.severity === 'optional') stats.optional += 1;
        else stats.required += 1;

        if (Object.prototype.hasOwnProperty.call(stats, iss.category)) {
          stats[iss.category] += 1;
        }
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

  // =========================================================================
  // 4. 모달 HTML 마크업 마운트 및 UI 부분 렌더링
  // =========================================================================
  function buildModalHtml() {
    return `
  <div id="spellCheckModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5">
    <div class="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
      <!-- 상단 헤더 -->
      <div class="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 bg-gradient-to-r from-violet-50/80 via-white to-indigo-50/60">
        <div class="space-y-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-full bg-violet-600 text-white text-[11px] font-extrabold">📖 순수 국어 정밀 교열</span>
            <span class="px-2 py-0.5 rounded-full bg-white border border-violet-200 text-violet-800 text-[10px] font-bold">6중 검증과 별개 · 오탈자/띄어쓰기/쉼표/호응만 진단</span>
            <span id="scLastModeBadge" class="hidden px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold"></span>
          </div>
          <h2 class="text-sm sm:text-base font-extrabold text-slate-900">국립국어원 규범 기준 맞춤법 · 띄어쓰기 · 문장 부호 교열 워크벤치</h2>
        </div>
        <button type="button" id="scCloseModalBtn" class="px-2.5 py-1.5 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 font-extrabold shrink-0">✕</button>
      </div>

      <!-- 검수 범위 & 실행 바 -->
      <div class="px-5 py-3 border-b border-slate-200 bg-slate-50/85 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-extrabold text-slate-700">검수 대상:</span>
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-violet-300 cursor-pointer font-bold text-slate-700">
              <input type="radio" name="scScopeRadio" value="all" checked class="accent-violet-600" />
              <span id="scScopeAllLabel">전체 작성 학생 (0명)</span>
            </label>
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-violet-300 cursor-pointer font-bold text-slate-700" title="AI 중간 결과값과 다른 최종 출력본을 가진 학생만 핀셋 검수">
              <input type="radio" name="scScopeRadio" value="edited" class="accent-violet-600" />
              <span id="scScopeEditedLabel">직접 수정한 학생만 (0명)</span>
            </label>
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-violet-300 cursor-pointer font-bold text-slate-700">
              <input type="radio" name="scScopeRadio" value="checked" class="accent-violet-600" />
              <span id="scScopeCheckedLabel">체크 학생만 (0명)</span>
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="scRunLocalBtn" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold shadow-sm">⚡ 즉시 규칙 점검 (0초·무료)</button>
            <button type="button" id="scRunAiBtn" class="px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold shadow-sm">🔬 심층 국어 교열 (AI 포함)</button>
            <button type="button" id="scAbortBtn" class="hidden px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold shadow-sm">⏹ 중단</button>
          </div>
        </div>

        <!-- 진행률 바 -->
        <div id="scProgressWrap" class="hidden p-2.5 rounded-xl bg-violet-50 border border-violet-200 space-y-1">
          <div class="flex items-center justify-between text-[11px] font-bold text-violet-900">
            <span id="scProgressLabel">준비 중...</span>
            <span id="scProgressPct" class="tabular-nums">0%</span>
          </div>
          <div class="w-full h-2 rounded-full bg-violet-100 overflow-hidden">
            <div id="scProgressBar" class="h-full bg-violet-600 transition-all duration-200" style="width:0%"></div>
          </div>
        </div>
      </div>

      <!-- 필터 & 일괄 선택 & 예외 단어 관리 바 -->
      <div class="px-5 py-2.5 border-b border-slate-200 bg-white space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div id="scFilterChipsWrap" class="flex flex-wrap items-center gap-1.5"></div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="inline-flex items-center gap-1.5 font-bold text-slate-600 cursor-pointer">
              <input type="checkbox" id="scOnlyIssuesChk" checked class="accent-violet-600" />
              <span>오류 있는 학생만 보기</span>
            </label>
            <button type="button" id="scToggleIgnorePanelBtn" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-[11px]">⚙️ 예외 단어 관리 (0개)</button>
          </div>
        </div>

        <!-- 예외 단어(무시 사전) 접이식 패널 -->
        <div id="scIgnorePanel" class="hidden p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-extrabold text-slate-700 text-[11px]">📌 예외 단어(무시 사전) — 고유명사·교구·학교 행사명을 등록하면 다음 교열에서도 지적하지 않습니다.</span>
            <div class="flex items-center gap-1.5">
              <button type="button" id="scClearIgnoreAskBtn" class="px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[10px]">전체 비우기</button>
              <span id="scClearIgnoreConfirmWrap" class="hidden inline-flex items-center gap-1">
                <button type="button" id="scClearIgnoreYesBtn" class="px-2 py-0.5 rounded-lg bg-rose-600 text-white font-extrabold text-[10px]">예, 비우기</button>
                <button type="button" id="scClearIgnoreNoBtn" class="px-2 py-0.5 rounded-lg bg-white border border-slate-300 text-slate-600 font-bold text-[10px]">취소</button>
              </span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input type="text" id="scIgnoreInput" placeholder="예: 오조봇, 홍예공원, 다꿈발표회 (쉼표로 여러 개 추가 가능)" class="flex-1 min-w-[200px] border border-slate-300 rounded-xl px-2.5 py-1.5 bg-white text-xs focus:outline-none focus:border-violet-400" />
            <button type="button" id="scAddIgnoreBtn" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-[11px]">+ 예외 추가</button>
          </div>
          <div id="scIgnoreChipsWrap" class="flex flex-wrap gap-1.5 min-h-[22px]"></div>
        </div>

        <!-- 선택 제어 줄 -->
        <div id="scSelectionBar" class="hidden flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-bold text-slate-500">빠른 선택:</span>
            <button type="button" id="scSelectRequiredBtn" class="px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold">필수만 선택</button>
            <button type="button" id="scSelectAllBtn" class="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold">전체 선택</button>
            <button type="button" id="scSelectNoneBtn" class="px-2 py-0.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 font-bold">선택 해제</button>
          </div>
          <div class="text-slate-500 font-semibold">
            💡 <span class="px-1 rounded bg-emerald-200/80 text-emerald-900 font-black">␣</span> 추가 공백 · <span class="px-1 rounded bg-rose-200/80 text-rose-800 line-through font-black">␣</span> 삭제 공백 · 음슴체(<code>~함.</code> <code>~임.</code>)는 자동 보호됨
          </div>
        </div>
      </div>

      <!-- 교열 결과 카드 스크롤 영역 -->
      <div id="scResultsWrap" class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-slate-50/50"></div>

      <!-- 하단 푸터 -->
      <div class="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="scUndoBtn" disabled class="px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 text-amber-800 font-extrabold text-[11px]">↩ 직전 교열 적용 되돌리기</button>
          <button type="button" id="scCopyReportBtn" disabled class="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-bold text-[11px]">📋 리포트 복사</button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="scFooterCloseBtn" class="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold">닫기</button>
          <button type="button" id="scApplyAllSelectedBtn" disabled class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-extrabold shadow-sm">✓ 선택 0건 적용</button>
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

  function renderScopeCounts(ctx) {
    const all = getAllWrittenEntries(ctx);
    const edited = all.filter((e) => e.isTeacherEdited).length;
    const checked = all.filter((e) => e.isChecked).length;

    if ($('scScopeAllLabel')) $('scScopeAllLabel').textContent = `전체 작성 학생 (${all.length}명)`;
    if ($('scScopeEditedLabel')) $('scScopeEditedLabel').textContent = `직접 수정한 학생만 (${edited}명)`;
    if ($('scScopeCheckedLabel')) $('scScopeCheckedLabel').textContent = `체크 학생만 (${checked}명)`;

    document.querySelectorAll('input[name="scScopeRadio"]').forEach((r) => {
      r.checked = r.value === scState.scope;
    });
  }

  function renderFilterChips(stats) {
    const wrap = $('scFilterChipsWrap');
    if (!wrap) return;

    const defs = [
      { key: 'all',       label: `전체 ${stats.totalIssues}` },
      { key: 'required',  label: `필수 교정 ${stats.required}`, accent: 'rose' },
      { key: 'typo',      label: `오탈자 ${stats.typo}` },
      { key: 'spacing',   label: `띄어쓰기 ${stats.spacing}` },
      { key: 'punct',     label: `쉼표·부호 ${stats.punct}` },
      { key: 'grammar',   label: `호응 ${stats.grammar}` },
      { key: 'structure', label: `중복·구성 ${stats.structure}` },
      { key: 'optional',  label: `참고·허용 ${stats.optional}`, accent: 'amber' }
    ];

    wrap.innerHTML = defs.map((d) => {
      const act = scState.filterKey === d.key;
      let cls = 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50';
      if (act) {
        cls = d.accent === 'rose'
          ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
          : d.accent === 'amber'
            ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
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

    if ($('scClearIgnoreAskBtn')) {
      $('scClearIgnoreAskBtn').classList.toggle('hidden', scState.confirmClearIgnore || ignoreSet.size === 0);
    }
    if ($('scClearIgnoreConfirmWrap')) {
      $('scClearIgnoreConfirmWrap').classList.toggle('hidden', !scState.confirmClearIgnore);
    }

    if (chipsWrap) {
      if (!ignoreSet.size) {
        chipsWrap.innerHTML = '<span class="text-[11px] text-slate-400">등록된 예외 단어가 없습니다. 교열 카드의 [이 단어 무시]를 누르거나 위 칸에서 직접 추가하세요.</span>';
      } else {
        chipsWrap.innerHTML = Array.from(ignoreSet).map((w) => `
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 font-bold text-[11px]">
            <span>${escapeHtml(w)}</span>
            <button type="button" data-sc-del-ignore="${escapeHtml(w)}" title="예외 단어 삭제" class="sc-del-ignore-btn text-slate-400 hover:text-rose-600 font-extrabold">×</button>
          </span>
        `).join('');
      }
    }
  }

  function renderResultsArea() {
    const wrap = $('scResultsWrap');
    if (!wrap) return;
    const prevScrollTop = wrap.scrollTop;
    const core = getCore();

    if (!scState.results.length) {
      if (scState.isScanning) {
        wrap.innerHTML = `<div class="p-8 text-center rounded-2xl border border-dashed border-violet-300 bg-violet-50/40 text-violet-800 font-bold">🔬 문장을 분석하고 있습니다...</div>`;
      } else {
        wrap.innerHTML = `<div class="p-8 text-center rounded-2xl border border-dashed border-slate-300 bg-white space-y-2">
          <div class="text-2xl">📖</div>
          <div class="text-sm font-extrabold text-slate-800">검수할 학생 범위를 선택한 뒤 점검 버튼을 눌러 주세요</div>
          <p class="text-[11px] text-slate-500 leading-relaxed">
            • <strong>[⚡ 즉시 규칙 점검]</strong>: 오탈자·필수 띄어쓰기·문장 부호·이중 피동·반복 어절을 0.01초 만에 무료 점검합니다.<br />
            • <strong>[🔬 심층 국어 교열]</strong>: 규칙 점검에 더해 국립국어원 규범 기반 AI 정밀 진단(조사/어미 호응·비문·혼동 철자)을 8명씩 묶어 실행합니다.
          </p>
        </div>`;
      }
      return;
    }

    const visibleEntries = [];
    scState.results.forEach((entry) => {
      const filteredIssues = (entry.issues || []).filter((iss) => matchesFilterKey(iss, scState.filterKey));
      if (scState.onlyWithIssues && filteredIssues.length === 0) return;
      if (scState.filterKey !== 'all' && filteredIssues.length === 0) return;
      visibleEntries.push({ entry, filteredIssues });
    });

    if (!visibleEntries.length) {
      const msg = scState.filterKey !== 'all'
        ? '선택한 필터 조건에 해당하는 지적 사항이 없습니다.'
        : '🎉 모든 대상 학생의 문장에서 순수 국어 오류가 발견되지 않았습니다!';
      wrap.innerHTML = `<div class="p-8 text-center rounded-2xl border border-emerald-200 bg-emerald-50/60 space-y-1.5">
        <div class="text-sm font-extrabold text-emerald-900">${escapeHtml(msg)}</div>
        ${scState.onlyWithIssues ? '<div class="text-[11px] text-emerald-700">전체 학생 원문을 보려면 위 <strong>[오류 있는 학생만 보기]</strong> 체크를 해제해 주세요.</div>' : ''}
      </div>`;
      return;
    }

    wrap.innerHTML = visibleEntries.map(({ entry, filteredIssues }) => {
      const allIssues = entry.issues || [];
      const reqCount = allIssues.filter((x) => x.severity === 'required').length;
      const optCount = allIssues.filter((x) => x.severity === 'optional').length;
      const checkedRowPatchCnt = allIssues.filter((x) => x.checked && x.patchable !== false).length;

      const statusBadges = allIssues.length === 0
        ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">✅ 오류 없음</span>'
        : `${reqCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">필수 ${reqCount}건</span>` : ''}${optCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">참고 ${optCount}건</span>` : ''}`;

      const appliedBadge = entry.appliedCount > 0
        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold">✓ ${entry.appliedCount}건 적용됨</span>`
        : '';

      const editedBadge = entry.isTeacherEdited
        ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold">직접수정</span>'
        : (!entry.hasFinal ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">AI초안</span>' : '');

      const highlightedSrc = (core && typeof core.buildHighlightedSourceHtml === 'function')
        ? core.buildHighlightedSourceHtml(entry.sourceText, allIssues)
        : escapeHtml(entry.sourceText);

      const issuesHtml = filteredIssues.length === 0
        ? '<div class="text-[11px] text-emerald-700 font-semibold py-1">이 학생은 지적된 사항이 없습니다.</div>'
        : filteredIssues.map((iss) => {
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
              : (core && typeof core.renderSpaceVisibleDiff === 'function'
                ? core.renderSpaceVisibleDiff(iss.original, iss.suggested)
                : `<span>${escapeHtml(iss.original)} → ${escapeHtml(iss.suggested)}</span>`);

            const ignoreToken = core && typeof core.normalizeIgnoreToken === 'function'
              ? (core.normalizeIgnoreToken(iss.original) || iss.original)
              : iss.original;
            const canIgnore = Boolean(iss.patchable !== false && ignoreToken && ignoreToken.trim().length >= 2);

            return `<div class="p-2.5 rounded-xl border ${iss.checked ? 'bg-white border-violet-200' : 'bg-slate-50/80 border-slate-200'} space-y-1">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  <input type="checkbox" data-sc-row-id="${escapeHtml(entry.rowId)}" data-sc-uid="${escapeHtml(iss.uid)}" class="sc-issue-chk mt-0.5 accent-violet-600 cursor-pointer shrink-0" ${iss.checked ? 'checked' : ''} ${iss.patchable === false ? 'disabled title="수동 확인이 필요한 항목입니다"' : ''} />
                  ${sevBadge}
                  <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${catMeta.cls}">${escapeHtml(catMeta.label)}</span>
                  ${srcBadge}
                  <span class="min-w-0">${diffHtml}</span>
                </div>
                ${canIgnore ? `<button type="button" data-sc-ignore-word="${escapeHtml(ignoreToken)}" title="이 단어를 예외 사전에 등록해 다시 지적하지 않음" class="sc-ignore-word-btn shrink-0 px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[10px] font-bold">이 단어 무시</button>` : ''}
              </div>
              <div class="pl-5 text-[11px] text-slate-600 leading-snug">↳ 근거: ${escapeHtml(iss.reason || '국립국어원 규범 기준 확인')}</div>
            </div>`;
          }).join('');

      return `<article data-sc-card-id="${escapeHtml(entry.rowId)}" class="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-extrabold text-slate-900">${escapeHtml(entry.no)}번 ${escapeHtml(entry.name)}</span>
            ${editedBadge}
            ${statusBadges}
            ${appliedBadge}
          </div>
          ${allIssues.some((x) => x.patchable !== false)
            ? `<button type="button" data-sc-apply-row="${escapeHtml(entry.rowId)}" ${checkedRowPatchCnt === 0 || scState.isScanning ? 'disabled' : ''} class="sc-apply-row-btn px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-extrabold shadow-sm">이 학생만 적용 (${checkedRowPatchCnt}건)</button>`
            : ''}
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
    const stats = computeResultStats(scState.results);
    renderFilterChips(stats);
    renderIgnorePanel();

    const modeBadge = $('scLastModeBadge');
    if (modeBadge) {
      if (scState.lastRunMode === 'ai') {
        modeBadge.classList.remove('hidden');
        modeBadge.textContent = '최근 점검: 규칙 + AI 심층 교열';
      } else if (scState.lastRunMode === 'local') {
        modeBadge.classList.remove('hidden');
        modeBadge.textContent = '최근 점검: 즉시 규칙 점검';
      } else {
        modeBadge.classList.add('hidden');
      }
    }

    if ($('scOnlyIssuesChk')) $('scOnlyIssuesChk').checked = Boolean(scState.onlyWithIssues);
    if ($('scSelectionBar')) $('scSelectionBar').classList.toggle('hidden', stats.totalIssues === 0);

    // 실행·중단 버튼 상태
    if ($('scRunLocalBtn')) $('scRunLocalBtn').disabled = scState.isScanning;
    if ($('scRunAiBtn')) $('scRunAiBtn').disabled = scState.isScanning;
    if ($('scAbortBtn')) $('scAbortBtn').classList.toggle('hidden', !scState.isScanning);

    // 하단 푸터 버튼 상태
    const undoBtn = $('scUndoBtn');
    if (undoBtn) {
      undoBtn.disabled = scState.isScanning || scState.undoStack.length === 0;
      undoBtn.textContent = scState.undoStack.length > 0
        ? `↩ 직전 교열 적용 되돌리기 (${scState.undoStack.length})`
        : '↩ 직전 교열 적용 되돌리기';
    }
    if ($('scCopyReportBtn')) $('scCopyReportBtn').disabled = scState.results.length === 0;
    const applyAllBtn = $('scApplyAllSelectedBtn');
    if (applyAllBtn) {
      applyAllBtn.disabled = scState.isScanning || stats.checkedPatchable === 0;
      applyAllBtn.textContent = `✓ 선택 ${stats.checkedPatchable}건 적용`;
    }

    renderResultsArea();
  }

  // =========================================================================
  // 5. Layer 1 즉시 점검 · Layer 2 AI 8명 배치 심층 교열 (비동기 가드 #5)
  // =========================================================================
  function runLocalScan(ctxOrGetter, options = {}) {
    const ctx = resolveCtx(ctxOrGetter);
    const core = ensureCoreLoaded(ctx);
    if (!ctx || !core || !ctx.state || !ctx.state.ws) return false;
    if (scState.isScanning && !options.internal) return false;

    const allEntries = getAllWrittenEntries(ctx);
    const targetEntries = filterEntriesByScope(allEntries, scState.scope);
    if (!targetEntries.length) {
      notify(ctx, '검수할 대상 학생 문장이 없습니다. 검수 대상 범위를 확인해 주세요.', 'warn');
      return false;
    }

    const ignoreSet = core.loadIgnoreSet();
    scState.results = targetEntries.map((entry) => ({
      ...entry,
      issues: core.runLocalGrammarScan(entry.sourceText, ignoreSet),
      appliedCount: 0
    }));
    scState.lastRunMode = 'local';
    if (!options.internal) {
      scState.filterKey = 'all';
      setProgressUi(0, '', false);
    }

    renderAll(ctx);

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
      notify(ctx, '이미 국어 교열 작업이 진행 중입니다.', 'warn');
      return false;
    }

    // 1) 먼저 Layer 1 로컬 규칙 점검 즉시 수행
    const startedLocal = runLocalScan(ctx, { silent: true, internal: true });
    if (!startedLocal) return false;

    const conn = ctx.state.conn || {};
    if (conn.aiEngine === 'gemini_neon_bridge') {
      notify(ctx, 'Neon 브릿지 모드에서는 심층 자동 호출이 지원되지 않아 즉시 규칙 점검 결과만 표시했습니다.', 'info');
      renderAll(ctx);
      return false;
    }
    if (!conn.gasUrl && !conn.apiKey) {
      notify(ctx, 'GAS URL 또는 Gemini API Key가 없어 즉시 규칙 점검 결과만 표시했습니다. [🔑 GAS·AI]에서 키를 설정하면 AI 심층 교열을 사용할 수 있습니다.', 'warn');
      renderAll(ctx);
      return false;
    }
    if (typeof ctx.callGasApi !== 'function') {
      notify(ctx, 'AI 통신 함수(callGasApi)를 찾을 수 없어 즉시 규칙 점검 결과만 표시했습니다.', 'warn');
      renderAll(ctx);
      return false;
    }

    const myEpoch = ctx.state.workspaceEpoch;
    const myRunId = ++scState.activeRunId;
    const targetResults = scState.results;
    const ignoreSet = core.loadIgnoreSet();
    const protectedNames = core.collectProtectedNames(ctx.state.ws, ignoreSet);
    const totalBatches = Math.ceil(targetResults.length / AI_BATCH_SIZE);

    scState.isScanning = true;
    scState.abortRequested = false;
    scState.lastRunMode = 'ai';
    setProgressUi(5, `🔬 심층 국어 교열 준비 중... (0/${targetResults.length}명)`, true);
    renderAll(ctx);

    let completedBatches = 0;
    let errorMsg = '';

    try {
      for (let b = 0; b < totalBatches; b++) {
        // #5 시트 전환 · 재실행 · 중단 즉시 탈출
        if (myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId || scState.abortRequested) {
          break;
        }

        const startIdx = b * AI_BATCH_SIZE;
        const batch = targetResults.slice(startIdx, startIdx + AI_BATCH_SIZE);
        const doneBefore = startIdx;
        const pctStart = Math.round((doneBefore / Math.max(1, targetResults.length)) * 100);
        setProgressUi(
          Math.max(5, pctStart),
          `🔬 AI 심층 국어 교열 중... (배치 ${b + 1}/${totalBatches} · ${doneBefore + 1}~${startIdx + batch.length}/${targetResults.length}명)`,
          true
        );

        const promptSpec = core.buildAiGrammarPrompt(batch, protectedNames);
        let res = null;
        try {
          res = await ctx.callGasApi('callGemini', {
            systemInstruction: promptSpec.systemInstruction,
            prompt: promptSpec.prompt,
            responseMimeType: promptSpec.responseMimeType,
            temperature: promptSpec.temperature
          });
        } catch (err) {
          res = { ok: false, error: (err && err.message) || String(err) };
        }

        // #5 await 직후 epoch / runId 재확인 (이전 시트 응답 폐기)
        if (myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId) {
          return false;
        }

        if (!res || !res.ok || !res.text) {
          errorMsg = (res && res.error) || 'AI 응답 오류';
          break;
        }

        const parsedResults = core.parseAiJsonSafely(res.text);
        const aiById = new Map();
        parsedResults.forEach((item) => {
          if (item && item.id !== undefined) {
            aiById.set(String(item.id), Array.isArray(item.issues) ? item.issues : []);
          }
        });

        batch.forEach((entry) => {
          const aiRaw = aiById.get(String(entry.rowId)) || [];
          entry.issues = core.mergeLayerIssues(entry.issues, aiRaw, entry.sourceText, ignoreSet);
        });

        completedBatches += 1;
        const doneNow = Math.min(targetResults.length, startIdx + batch.length);
        setProgressUi(
          Math.round((doneNow / Math.max(1, targetResults.length)) * 100),
          `🔬 AI 심층 국어 교열 중... (${doneNow}/${targetResults.length}명 완료)`,
          true
        );
        renderAll(ctx);

        if (b < totalBatches - 1 && !scState.abortRequested) {
          await sleepMs(AI_BATCH_DELAY_MS);
        }
      }
    } finally {
      // #5 다른 시트로 넘어갔거나 새 스캔이 시작됐으면 현재 상태 건드리지 않음
      if (myEpoch === ctx.state.workspaceEpoch && myRunId === scState.activeRunId) {
        scState.isScanning = false;
      }
    }

    // #5 루프 종료 후에도 epoch / runId가 현재와 일치할 때만 완료 UI·토스트 갱신
    if (myEpoch !== ctx.state.workspaceEpoch || myRunId !== scState.activeRunId) {
      return false;
    }

    const stats = computeResultStats(scState.results);
    const stopped = Boolean(scState.abortRequested);

    if (errorMsg) {
      setProgressUi(
        Math.round((completedBatches / Math.max(1, totalBatches)) * 100),
        `⚠️ 일부 배치 중단됨 (${completedBatches}/${totalBatches} 배치 완료 · 규칙 점검 결과 유지)`,
        true
      );
      notify(ctx, `AI 교열 중 오류가 발생했습니다(${errorMsg}). 완료된 ${completedBatches}/${totalBatches} 배치와 규칙 점검 결과는 안전하게 유지됩니다.`, 'warn');
    } else if (stopped) {
      setProgressUi(
        Math.round((completedBatches / Math.max(1, totalBatches)) * 100),
        `⏹️ 사용자 요청으로 중단됨 (${completedBatches}/${totalBatches} 배치 완료)`,
        true
      );
      notify(ctx, `⏹️ AI 심층 교열을 중단했습니다. (완료 ${completedBatches}/${totalBatches} 배치 · 현재까지 ${stats.totalIssues}건 발견)`, 'info');
    } else {
      setProgressUi(
        100,
        `✅ 심층 국어 교열 완료 · ${stats.studentTotal}명 중 ${stats.studentsWithIssues}명 · 총 ${stats.totalIssues}건 (필수 ${stats.required} · 참고 ${stats.optional})`,
        true
      );
      notify(
        ctx,
        stats.totalIssues > 0
          ? `✅ 심층 국어 교열 완료: 총 ${stats.totalIssues}건 발견 (필수 ${stats.required}건 기본 체크 · 참고 ${stats.optional}건 선택 확인)`
          : `🎉 심층 국어 교열 완료: ${stats.studentTotal}명 전원 오류 없음!`,
        stats.totalIssues > 0 ? 'success' : 'success'
      );
    }

    renderAll(ctx);
    return !errorMsg;
  }

  // =========================================================================
  // 6. 역순 패치 적용(#6 미체크 AI 지적 재정렬 보존) · Undo · 예외 단어 · 리포트
  // =========================================================================
  function applyIssuesForEntries(ctx, targetEntries) {
    const core = ensureCoreLoaded(ctx);
    if (!ctx || !core || !ctx.state || !ctx.state.ws) return false;
    if (checkLocked(ctx, '국어 교열 적용')) return false;
    if (scState.isScanning) {
      notify(ctx, '교열 점검이 끝난 뒤 적용해 주세요.', 'warn');
      return false;
    }

    const rows2 = ctx.state.ws.tab2Rows || [];
    const r2ById = new Map(rows2.map((r) => [r._id, r]));
    const ignoreSet = core.loadIgnoreSet();

    const candidates = (Array.isArray(targetEntries) ? targetEntries : [])
      .map((entry) => {
        const selectedPatches = (entry.issues || []).filter((x) => x.checked && x.patchable !== false);
        const r2 = r2ById.get(entry.rowId);
        return { entry, r2, selectedPatches };
      })
      .filter((x) => x.r2 && x.selectedPatches.length > 0);

    if (!candidates.length) {
      notify(ctx, '적용할 교정 항목을 먼저 체크해 주세요.', 'warn');
      return false;
    }

    // Undo 스냅샷 확보 (실제 변경 전 원문 + 현재 모달 결과 상태 백업)
    const snapshot = {
      epoch: ctx.state.workspaceEpoch,
      rowsBackup: candidates.map(({ entry, r2 }) => ({
        rowId: entry.rowId,
        prevFinal: r2['최종 출력본(교사 수정)'],
        prevChars: r2['글자수'],
        prevBytes: r2['나이스 바이트'],
        prevUpdatedAt: r2['최종 수정일시']
      })),
      resultsBackup: deepCloneResults(scState.results),
      appliedTotal: 0
    };

    let totalApplied = 0;
    let totalSkipped = 0;
    let changedStudents = 0;
    const stamp = nowKst(ctx);

    candidates.forEach(({ entry, r2, selectedPatches }) => {
      const curRawFinal = String(r2['최종 출력본(교사 수정)'] || '');
      const curRawAi = String(r2['AI 중간 결과값'] || '');
      const currentText = curRawFinal.trim().length > 0 ? curRawFinal : curRawAi;

      // 안전 가드: 외부 수정으로 원문이 달라졌으면 강제 덮어쓰기 차단
      if (currentText !== entry.sourceText) {
        totalSkipped += selectedPatches.length;
        return;
      }

      const applied = core.applyPatchesToText(entry.sourceText, selectedPatches);
      totalSkipped += applied.skippedCount;

      if (applied.appliedCount <= 0) return;

      r2['최종 출력본(교사 수정)'] = applied.text;
      r2['글자수'] = applied.text.length;
      r2['나이스 바이트'] = calcNeisBytes(ctx, applied.text);
      r2['최종 수정일시'] = stamp;

      entry.sourceText = applied.text;
      entry.hasFinal = true;
      entry.isTeacherEdited = applied.text.trim() !== String(entry.aiText || '').trim();
      entry.appliedCount = (entry.appliedCount || 0) + applied.appliedCount;

      // #6 보완: 체크하지 않은 AI 지적 및 로컬 미체크 상태를 새 문장 위치로 재정렬해 보존
      if (typeof core.reconcileRemainingIssues === 'function') {
        entry.issues = core.reconcileRemainingIssues(entry.issues, applied.text, applied.appliedPatches, ignoreSet);
      } else {
        entry.issues = core.runLocalGrammarScan(applied.text, ignoreSet);
      }

      totalApplied += applied.appliedCount;
      changedStudents += 1;
    });

    if (totalApplied === 0) {
      notify(ctx, '적용 가능한 패치가 없습니다. (원문 변경 또는 겹치는 구간 — 재점검 후 다시 시도해 주세요.)', 'warn');
      return false;
    }

    snapshot.appliedTotal = totalApplied;
    scState.undoStack.push(snapshot);
    if (scState.undoStack.length > MAX_UNDO_STACK) scState.undoStack.shift();

    refreshTab2View(ctx);
    scheduleSync(ctx, false);
    renderAll(ctx);

    const skipHint = totalSkipped > 0 ? ` (겹침·불일치 ${totalSkipped}건 건너뜀)` : '';
    notify(ctx, `✅ ${changedStudents}명 문장에 총 ${totalApplied}건의 교정 사항을 적용했습니다.${skipHint}`, 'success');
    return true;
  }

  function undoLastApply(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !scState.undoStack.length) return false;
    if (checkLocked(ctx, '교열 되돌리기')) return false;

    const snap = scState.undoStack[scState.undoStack.length - 1];
    if (snap.epoch !== ctx.state.workspaceEpoch) {
      scState.undoStack = [];
      renderAll(ctx);
      notify(ctx, '시트가 변경되어 이전 시트의 되돌리기 기록을 비웠습니다.', 'info');
      return false;
    }

    scState.undoStack.pop();
    const r2ById = new Map((ctx.state.ws.tab2Rows || []).map((r) => [r._id, r]));
    (snap.rowsBackup || []).forEach((b) => {
      const r2 = r2ById.get(b.rowId);
      if (!r2) return;
      r2['최종 출력본(교사 수정)'] = b.prevFinal;
      r2['글자수'] = b.prevChars;
      r2['나이스 바이트'] = b.prevBytes;
      r2['최종 수정일시'] = b.prevUpdatedAt;
    });

    scState.results = deepCloneResults(snap.resultsBackup);
    refreshTab2View(ctx);
    scheduleSync(ctx, false);
    renderAll(ctx);
    notify(ctx, `↩ 직전 교열 적용(${snap.appliedTotal}건)을 원상 복구했습니다.`, 'info');
    return true;
  }

  function addIgnoreWords(ctx, rawInput) {
    const core = ensureCoreLoaded(ctx);
    if (!core) return 0;

    const tokens = String(rawInput || '')
      .split(',')
      .map((s) => core.normalizeIgnoreToken(s))
      .filter((s) => s.length >= 2);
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

    // 현재 표시 중인 교열 결과에서 해당 예외 단어 즉시 제거
    let removedIssues = 0;
    scState.results.forEach((entry) => {
      const before = entry.issues.length;
      entry.issues = entry.issues.filter((iss) => !core.isIgnoredIssue(iss, ignoreSet));
      removedIssues += (before - entry.issues.length);
    });

    renderAll(ctx);
    const msg = added > 0
      ? `📌 예외 단어 ${added}개를 등록했습니다.${removedIssues > 0 ? ` (현재 목록 ${removedIssues}건 숨김)` : ''}`
      : '이미 예외 사전에 등록된 단어입니다.';
    notify(ctx, msg, 'success');
    return added;
  }

  function removeIgnoreWord(ctx, word) {
    const core = ensureCoreLoaded(ctx);
    if (!core || !word) return;
    const ignoreSet = core.loadIgnoreSet();
    ignoreSet.delete(word);
    core.saveIgnoreSet(ignoreSet);
    renderIgnorePanel();
    notify(ctx, `예외 단어 '${word}'을(를) 삭제했습니다. 다시 점검하면 검사 대상에 포함됩니다.`, 'info');
  }

  function clearAllIgnoreWords(ctx) {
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
      notify(ctx, '복사할 교열 결과가 없습니다.', 'warn');
      return false;
    }

    const m = (ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    const stats = computeResultStats(scState.results);
    const titleParts = [
      m.grade ? `${m.grade}학년` : '',
      m.classNo ? `${m.classNo}반` : '',
      m.subject || m.shortTitle || '',
      '순수 국어 정밀 교열 리포트'
    ].filter(Boolean);

    const lines = [
      `[${titleParts.join(' ')}]`,
      `점검 방식: ${scState.lastRunMode === 'ai' ? '로컬 규칙 + AI 심층 교열' : '즉시 규칙 점검'}`,
      `요약: 대상 ${stats.studentTotal}명 중 지적 ${stats.studentsWithIssues}명 · 총 ${stats.totalIssues}건 (필수 ${stats.required} / 참고 ${stats.optional})`,
      ''
    ];

    let hasAny = false;
    scState.results.forEach((entry) => {
      if (!entry.issues || !entry.issues.length) return;
      hasAny = true;
      lines.push(`■ ${entry.no}번 ${entry.name} (${entry.issues.length}건)`);
      entry.issues.forEach((iss) => {
        const sev = iss.severity === 'required' ? '필수' : '참고';
        const cat = getCategoryMeta(iss.category).label;
        lines.push(`  - [${sev}·${cat}] '${iss.original}' → '${iss.suggested}' (${iss.reason})`);
      });
      lines.push('');
    });

    if (!hasAny) {
      lines.push('모든 대상 학생의 문장에서 국어 오류가 발견되지 않았습니다.');
    }

    const ok = copyTextSafe(lines.join('\n'));
    notify(
      ctx,
      ok ? '📋 국어 교열 리포트를 클립보드에 복사했습니다.' : '클립보드 복사가 차단되었습니다.',
      ok ? 'success' : 'warn'
    );
    return ok;
  }

  // =========================================================================
  // 7. DOM 마운트 · 1회 안전 이벤트 바인딩 · 공개 API
  // =========================================================================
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

    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    on('scCloseModalBtn', 'click', close);
    on('scFooterCloseBtn', 'click', close);

    // 검수 범위 라디오 변경
    const modal = $('spellCheckModal');
    if (modal) {
      modal.addEventListener('change', (e) => {
        if (e.target && e.target.name === 'scScopeRadio') {
          scState.scope = e.target.value || 'all';
        }
      });
    }

    on('scRunLocalBtn', 'click', () => runLocalScan(resolveCtx()));
    on('scRunAiBtn', 'click', () => runAiScan(resolveCtx()));
    on('scAbortBtn', 'click', () => {
      scState.abortRequested = true;
      notify(resolveCtx(), '⏹️ AI 심층 교열 중단을 요청했습니다...', 'warn');
    });

    // 필터 칩 클릭
    on('scFilterChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.sc-filter-btn');
      if (!btn) return;
      scState.filterKey = btn.dataset.scFilter || 'all';
      renderAll(resolveCtx());
    });

    on('scOnlyIssuesChk', 'change', (e) => {
      scState.onlyWithIssues = Boolean(e.target.checked);
      renderResultsArea();
    });

    // 예외 단어 관리 패널 토글·추가·삭제·2단계 전체 비우기
    on('scToggleIgnorePanelBtn', 'click', () => {
      scState.ignorePanelOpen = !scState.ignorePanelOpen;
      scState.confirmClearIgnore = false;
      renderIgnorePanel();
      if (scState.ignorePanelOpen && $('scIgnoreInput')) {
        $('scIgnoreInput').focus();
      }
    });
    on('scAddIgnoreBtn', 'click', () => {
      const inp = $('scIgnoreInput');
      if (!inp) return;
      const added = addIgnoreWords(resolveCtx(), inp.value);
      if (added > 0) inp.value = '';
    });
    on('scIgnoreInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const added = addIgnoreWords(resolveCtx(), e.target.value);
        if (added > 0) e.target.value = '';
      }
    });
    on('scIgnoreChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.sc-del-ignore-btn');
      if (!btn) return;
      removeIgnoreWord(resolveCtx(), btn.dataset.scDelIgnore || '');
    });
    on('scClearIgnoreAskBtn', 'click', () => {
      scState.confirmClearIgnore = true;
      renderIgnorePanel();
    });
    on('scClearIgnoreNoBtn', 'click', () => {
      scState.confirmClearIgnore = false;
      renderIgnorePanel();
    });
    on('scClearIgnoreYesBtn', 'click', () => clearAllIgnoreWords(resolveCtx()));

    // 빠른 선택 버튼
    on('scSelectRequiredBtn', 'click', () => {
      scState.results.forEach((entry) => {
        (entry.issues || []).forEach((iss) => {
          iss.checked = Boolean(iss.patchable !== false && iss.severity === 'required');
        });
      });
      renderAll(resolveCtx());
    });
    on('scSelectAllBtn', 'click', () => {
      scState.results.forEach((entry) => {
        (entry.issues || []).forEach((iss) => {
          if (iss.patchable !== false && matchesFilterKey(iss, scState.filterKey)) {
            iss.checked = true;
          }
        });
      });
      renderAll(resolveCtx());
    });
    on('scSelectNoneBtn', 'click', () => {
      scState.results.forEach((entry) => {
        (entry.issues || []).forEach((iss) => {
          if (matchesFilterKey(iss, scState.filterKey)) iss.checked = false;
        });
      });
      renderAll(resolveCtx());
    });

    // 결과 카드 내부 이벤트 위임 (체크박스 토글 · 이 단어 무시 · 이 학생만 적용)
    on('scResultsWrap', 'change', (e) => {
      const chk = e.target.closest('.sc-issue-chk');
      if (!chk) return;
      const rowId = chk.dataset.scRowId;
      const uid = chk.dataset.scUid;
      const entry = scState.results.find((x) => String(x.rowId) === String(rowId));
      const iss = entry && (entry.issues || []).find((x) => x.uid === uid);
      if (!iss || iss.patchable === false) return;
      iss.checked = Boolean(chk.checked);
      renderAll(resolveCtx());
    });

    on('scResultsWrap', 'click', (e) => {
      const ctx = resolveCtx();
      const ignoreBtn = e.target.closest('.sc-ignore-word-btn');
      if (ignoreBtn) {
        addIgnoreWords(ctx, ignoreBtn.dataset.scIgnoreWord || '');
        return;
      }

      const rowApplyBtn = e.target.closest('.sc-apply-row-btn');
      if (rowApplyBtn) {
        const entry = scState.results.find((x) => String(x.rowId) === String(rowApplyBtn.dataset.scApplyRow));
        if (entry) applyIssuesForEntries(ctx, [entry]);
      }
    });

    // 하단 푸터 액션
    on('scUndoBtn', 'click', () => undoLastApply(resolveCtx()));
    on('scCopyReportBtn', 'click', () => copyReport(resolveCtx()));
    on('scApplyAllSelectedBtn', 'click', () => applyIssuesForEntries(resolveCtx(), scState.results));

    // Esc 단축키 닫기 (1회 안전 등록)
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

  function open(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return false;
    if (!ensureCoreLoaded(ctx)) return false;

    if (typeof ctxOrGetter === 'function') ctxResolver = ctxOrGetter;
    else if (ctxOrGetter) ctxResolver = () => ctxOrGetter;

    ensureModalMounted();

    // #4 시트 전환 시 이전 결과·되돌리기·진행률·필터 자동 초기화
    const currentEpoch = ctx.state.workspaceEpoch;
    if (scState.lastEpoch !== currentEpoch) {
      resetModalStateForEpoch(currentEpoch);
    }

    // 열릴 때 대상 학생의 수정 여부를 최신 상태로 반영해 두고,
    // 아직 점검 전이거나 문장이 비어 있지 않으면 바로 안내 표시
    const modal = $('spellCheckModal');
    if (modal) modal.classList.remove('hidden');

    renderAll(ctx);
    return true;
  }

  function close() {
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
