/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 메인 앱 컨트롤러 (app.js)
 *
 * [역할]
 * - 전역 상태(state) 관리 및 모듈 컨텍스트(getSyncContext / getFrameContext / getRepairContext) 제공
 * - 탭 1(고속 입력 표) · 탭 2(AI 생성·검수·출력) 렌더링, 인라인 편집, 그리드 키보드 이동
 * - 탭 2 열 너비 수동 드래그 리사이즈 · AI 결과 열 토글 · 4줄 접기/펼치기 레이아웃 제어
 * - window.ApiIO(통신·저장·복사·엑셀), AppFrame, EvalSetup, FindReplace, SheetsSync, AiEngine, PhaseH 통합 연결
 */
(function (global) {
  'use strict';

  const WR = global.WritingRules || {};
  const API = global.ApiIO || {};

  const CREATIVE_DEFAULTS = WR.CREATIVE_DEFAULTS || {
    clubName: '창의탐구동아리',
    clubActivityDesc: '주제 탐구 및 협력 활동 참여',
    autonomyLevels: ['적극 참여', '성실 참여', '참여'],
    careerLevels: ['적극 탐색', '성실 탐색', '탐색'],
    behaviorChips: ['협동심', '배려', '책임감', '성실성'],
    growthTypes: ['없음', '태도 변화', '관계 개선', '자기주도 성장']
  };

  // 4색 성취도 칩 정의 (상 / 중 / 성장 / 지원)
  const LEVEL_CHIPS = Object.freeze([
    {
      value: '상',
      label: '상',
      activeCls: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
      idleCls: 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
    },
    {
      value: '중',
      label: '중',
      activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
      idleCls: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
    },
    {
      value: '성장',
      label: '🌱 성장',
      activeCls: 'bg-amber-500 text-white border-amber-500 shadow-sm',
      idleCls: 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'
    },
    {
      value: '지원',
      label: '💛 지원',
      activeCls: 'bg-rose-500 text-white border-rose-500 shadow-sm',
      idleCls: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
    }
  ]);

  const TAB2_COL_STORAGE_KEY = 'ELEM_ASSESS_TAB2_COL_LAYOUT_V1';
  const TAB2_DEFAULT_WIDTHS = Object.freeze({
    summary: 220,
    ai: 260,
    final: 420,
    guard: 270
  });
  const tab2ExpandedCells = {};
  let tab2IssueJumpCursor = -1;
  let tab2JumpFlashTimer = null;
  const fixedActPopoverState = {
    rowId: null,
    triggerEl: null
  };

  const $ = (id) => document.getElementById(id);

  // =========================================================================
  // 1. ApiIO 위임 헬퍼 (미로드 시에도 크래시 방지용 안전 폴백 포함)
  // =========================================================================
  function nowKst() {
    if (typeof API.nowKst === 'function') return API.nowKst();
    return new Date().toLocaleString('ko-KR');
  }

  function escapeHtml(s) {
    if (typeof API.escapeHtml === 'function') return API.escapeHtml(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function calcNeisBytes(text) {
    if (typeof API.calcNeisBytes === 'function') return API.calcNeisBytes(text);
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    return bytes;
  }

  function showToast(msg, type = 'info') {
    if (typeof API.showToast === 'function') return API.showToast(msg, type);
    const box = $('toastBox');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'px-3.5 py-2 rounded-xl text-xs font-bold shadow-lg bg-slate-800 text-white';
    el.textContent = String(msg == null ? '' : msg);
    box.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  function copyTextSafe(text) {
    if (typeof API.copyTextSafe === 'function') return API.copyTextSafe(text);
    return false;
  }

  function isValidEvalItemName(name) {
    if (typeof API.isValidEvalItemName === 'function') return API.isValidEvalItemName(name);
    return Boolean(String(name == null ? '' : name).trim());
  }

  function sanitizeEvalItemsList(rawItems) {
    if (typeof API.sanitizeEvalItemsList === 'function') return API.sanitizeEvalItemsList(rawItems);
    return Array.isArray(rawItems) ? rawItems : [];
  }

  // =========================================================================
  // 2. 워크스페이스 전역 상태(state) 및 통신·저장 래퍼
  // =========================================================================
  const state = {
    activeTab: 'tab1',
    workspaceEpoch: 1,
    isGeneratingAi: false,
    abortAiRequested: false,
    inlineEditId: null,
    pendingRepairDiffs: {},
    repairUndoMap: {},
    showGeneralMemoCol: true,
    rowDensity: 'normal', // 'compact' | 'normal' | 'wide'
    conn: { gasUrl: '', token: '', aiEngine: 'gemini_gas', apiKey: '' },
    ws: {
      locked: false,
      meta: {
        mode: 'subject',
        year: new Date().getFullYear(),
        semester: 2,
        grade: 3,
        classNo: 1,
        subject: '국어',
        domain: '',
        shortTitle: '',
        achievementStandard: '',
        evalCriteria: '',
        narrativeDensity: 'standard',
        items: [
          { id: 'it_1', name: '듣기·말하기', category: '과정·기능' },
          { id: 'it_2', name: '읽기·쓰기', category: '지식·이해' }
        ],
        activities: [],
        clubName: CREATIVE_DEFAULTS.clubName,
        clubActivityDesc: CREATIVE_DEFAULTS.clubActivityDesc
      },
      tab1Rows: [],
      tab2Rows: []
    }
  };

  // GAS 웹앱 통신 및 Gemini 직접 호출·자동 폴백 (api-io.js 위임)
  const callGasApi = typeof API.createGasCaller === 'function'
    ? API.createGasCaller(() => state.conn)
    : async (action, payload = {}) => {
        if (typeof API.callGasApi === 'function') return await API.callGasApi(state.conn, action, payload);
        return { ok: false, error: '통신 모듈(api-io.js)이 로드되지 않았습니다.' };
      };

  function loadLocal() {
    if (typeof API.loadLocal === 'function') {
      API.loadLocal(state, { sanitizeEvalItemsList });
    }
  }

  function saveLocal() {
    if (typeof API.saveLocal === 'function') {
      API.saveLocal(state);
    }
  }

  function copyNeisAll() {
    if (global.NeisHelper && typeof global.NeisHelper.open === 'function') {
      global.NeisHelper.open(getFrameContext);
      return;
    }
    if (typeof API.copyNeisAll === 'function') {
      API.copyNeisAll({ state, syncTab2RowsFromTab1, showToast });
    } else {
      showToast('입출력 모듈(api-io.js)이 로드되지 않았습니다.', 'error');
    }
  }

  function exportExcel() {
    if (typeof API.exportExcel === 'function') {
      API.exportExcel({ state, syncTab2RowsFromTab1, showToast });
    } else {
      showToast('입출력 모듈(api-io.js)이 로드되지 않았습니다.', 'error');
    }
  }

  function guardLocked(actionName) {
    if (state.ws.locked) {
      showToast(`🔒 평가가 잠금 상태입니다. (${actionName} 불가)`, 'warn');
      return true;
    }
    return false;
  }

  // =========================================================================
  // 3. 입력칸 자동 높이 · 테이블 휠 스크롤 · 탭 2 열 너비 레이아웃 컨트롤러
  // =========================================================================
  function autoResizeTa(el) {
    if (!el) return;
    const minH = state.rowDensity === 'compact' ? 24 : state.rowDensity === 'wide' ? 46 : 30;
    const maxH = state.rowDensity === 'compact' ? 44 : state.rowDensity === 'wide' ? 96 : 62;
    el.style.height = 'auto';
    const nextH = Math.max(minH, Math.min(maxH, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
  }

  function resizeAllTab1Textareas() {
    const tbody = $('tab1Tbody');
    if (!tbody) return;
    tbody.querySelectorAll('textarea.auto-ta').forEach(autoResizeTa);
  }

  function bindTableWheelScroll(boxId) {
    const box = $(boxId);
    if (!box || box.dataset.wheelBound === '1') return;
    box.dataset.wheelBound = '1';
    box.addEventListener('wheel', (e) => {
      try {
        const target = e.target;
        if (target && target.closest && target.closest('.modal-open, #connModal:not(.hidden), #loadSheetModal:not(.hidden), #createPairModal:not(.hidden), #evalSetupModal:not(.hidden), #rosterPasteModal:not(.hidden), #savedRosterModal:not(.hidden), #detailMemoModal:not(.hidden), #neisHelperModal:not(.hidden)')) {
          return;
        }
        const canScrollY = box.scrollHeight > box.clientHeight + 1;
        const canScrollX = box.scrollWidth > box.clientWidth + 1;
        if (!canScrollY && !canScrollX) return;

        // 내부 스크롤이 이미 끝에 닿았을 때만 페이지 스크롤로 자연스럽게 넘김
        if (canScrollY && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
          const prevTop = box.scrollTop;
          const atTop = prevTop <= 0 && e.deltaY < 0;
          const atBottom = prevTop + box.clientHeight >= box.scrollHeight - 1 && e.deltaY > 0;
          if (!atTop && !atBottom) {
            box.scrollTop = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, prevTop + e.deltaY));
            e.preventDefault();
          }
        } else if (canScrollX && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
          const delta = Math.abs(e.deltaX) > 0 ? e.deltaX : e.deltaY;
          const prevLeft = box.scrollLeft;
          const atLeft = prevLeft <= 0 && delta < 0;
          const atRight = prevLeft + box.clientWidth >= box.scrollWidth - 1 && delta > 0;
          if (!atLeft && !atRight) {
            box.scrollLeft = Math.max(0, Math.min(box.scrollWidth - box.clientWidth, prevLeft + delta));
            e.preventDefault();
          }
        }
      } catch (_) {}
    }, { passive: false });
  }

  function loadTab2LayoutPref() {
    try {
      const raw = localStorage.getItem(TAB2_COL_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        widths: { ...TAB2_DEFAULT_WIDTHS, ...(parsed.widths || {}) },
        hideAiCol: Boolean(parsed.hideAiCol)
      };
    } catch (_) {
      return { widths: { ...TAB2_DEFAULT_WIDTHS }, hideAiCol: false };
    }
  }

  function saveTab2LayoutPref(pref) {
    try {
      localStorage.setItem(TAB2_COL_STORAGE_KEY, JSON.stringify(pref));
    } catch (_) {}
  }

  function applyTab2LayoutPref(pref) {
    const table = $('tab2Table');
    if (!table) return;

    Object.keys(TAB2_DEFAULT_WIDTHS).forEach((key) => {
      const col = table.querySelector(`col[data-col-key="${key}"]`);
      const w = Math.max(130, Math.min(900, Number(pref.widths[key]) || TAB2_DEFAULT_WIDTHS[key]));
      if (col) col.style.width = `${w}px`;
    });

    table.classList.toggle('hide-ai-col', Boolean(pref.hideAiCol));
    const toggleBtn = $('toggleAiColBtn');
    if (toggleBtn) {
      toggleBtn.textContent = pref.hideAiCol ? '👁️ AI 결과 열 보이기' : '👁️ AI 결과 열 숨기기';
      toggleBtn.classList.toggle('bg-indigo-50', pref.hideAiCol);
      toggleBtn.classList.toggle('text-indigo-700', pref.hideAiCol);
      toggleBtn.classList.toggle('border-indigo-300', pref.hideAiCol);
    }
  }

  function initTab2LayoutControls() {
    const pref = loadTab2LayoutPref();
    applyTab2LayoutPref(pref);

    const table = $('tab2Table');
    if (table && table.dataset.resizeBound !== '1') {
      table.dataset.resizeBound = '1';
      // 1) 엑셀형 열 경계 드래그 리사이즈
      table.querySelectorAll('.col-resizer').forEach((handle) => {
        handle.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const colKey = handle.dataset.resizeCol;
          const colEl = table.querySelector(`col[data-col-key="${colKey}"]`);
          const thEl = handle.closest('th');
          if (!colEl || !thEl) return;

          const startX = e.clientX;
          const startWidth = thEl.getBoundingClientRect().width;
          handle.classList.add('is-resizing');
          document.body.classList.add('is-col-resizing');

          const onMouseMove = (ev) => {
            const nextW = Math.max(130, Math.min(900, Math.round(startWidth + (ev.clientX - startX))));
            colEl.style.width = `${nextW}px`;
            pref.widths[colKey] = nextW;
          };

          const onMouseUp = () => {
            handle.classList.remove('is-resizing');
            document.body.classList.remove('is-col-resizing');
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            saveTab2LayoutPref(pref);
          };

          document.addEventListener('mousemove', onMouseMove);
          document.addEventListener('mouseup', onMouseUp);
        });
      });
    }

    // 2) AI 결과 열 숨기기 / 보이기 토글
    const toggleBtn = $('toggleAiColBtn');
    if (toggleBtn && toggleBtn.dataset.bound !== '1') {
      toggleBtn.dataset.bound = '1';
      toggleBtn.addEventListener('click', () => {
        pref.hideAiCol = !pref.hideAiCol;
        applyTab2LayoutPref(pref);
        saveTab2LayoutPref(pref);
      });
    }

    // 3) 열 너비 초기화
    const resetBtn = $('resetTab2ColWidthBtn');
    if (resetBtn && resetBtn.dataset.bound !== '1') {
      resetBtn.dataset.bound = '1';
      resetBtn.addEventListener('click', () => {
        pref.widths = { ...TAB2_DEFAULT_WIDTHS };
        pref.hideAiCol = false;
        applyTab2LayoutPref(pref);
        saveTab2LayoutPref(pref);
        showToast('↔ 탭 2 열 너비를 기본 비율로 초기화했습니다.', 'info');
      });
    }

    // 4) 입력 요약 · AI 결과 [▼ 전체보기 / ▲ 접기] 이벤트 위임
    const tbody = $('tab2Tbody');
    if (tbody && tbody.dataset.expandBound !== '1') {
      tbody.dataset.expandBound = '1';
      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-tab2-expand');
        if (!btn) return;
        const key = btn.dataset.expandKey;
        if (!key) return;
        tab2ExpandedCells[key] = !tab2ExpandedCells[key];
        const box = btn.closest('td') && btn.closest('td').querySelector('.tab2-clamp-box');
        if (box) box.classList.toggle('is-expanded', tab2ExpandedCells[key]);
        btn.textContent = tab2ExpandedCells[key] ? '▲ 접기' : '▼ 전체보기';
      });
    }
  }

  // =========================================================================
  // 3-2. 탭 1 개별고정활동 다중 선택 파싱 · 칩 렌더링 · 공용 플로팅 팝오버
  // =========================================================================
  function parseFixedActivities(rawVal) {
    const raw = String(rawVal == null ? '' : rawVal).trim();
    if (!raw || raw === '(자동 배정)') return [];
    return Array.from(new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== '(자동 배정)')
    ));
  }

  function formatFixedActivities(list) {
    return Array.from(new Set(
      (Array.isArray(list) ? list : [])
        .map((s) => String(s == null ? '' : s).trim())
        .filter((s) => s && s !== '(자동 배정)')
    )).join(', ');
  }

  function buildFixedActivityTriggerInnerHtml(rawVal) {
    const selected = parseFixedActivities(rawVal);
    if (!selected.length) {
      return `<div class="flex items-center justify-between gap-1 text-slate-500 font-semibold">
        <span class="truncate">(자동 배정)</span>
        <span class="text-[10px] text-slate-400 shrink-0">▾</span>
      </div>`;
    }
    const chips = selected.map((act) => `
      <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold max-w-[138px]">
        <span class="truncate" title="${escapeHtml(act)}">${escapeHtml(act)}</span>
        <span role="button" tabindex="-1" data-remove-fixed-act="${escapeHtml(act)}" title="이 활동 해제" class="t1-remove-fixed-chip text-indigo-400 hover:text-rose-600 font-extrabold px-0.5 cursor-pointer">×</span>
      </span>
    `).join('');
    return `<div class="flex flex-wrap items-center gap-1 pr-3.5 relative">
      ${chips}
      <span class="absolute right-0 top-0.5 text-[10px] text-slate-400">▾</span>
    </div>`;
  }

  function ensureFixedActPopover() {
    let pop = $('fixedActPopover');
    if (pop) return pop;

    pop = document.createElement('div');
    pop.id = 'fixedActPopover';
    pop.className = 'hidden fixed z-50 w-64 bg-white rounded-2xl shadow-2xl border border-indigo-200 p-3 text-xs space-y-2.5';
    pop.innerHTML = `
      <div class="flex items-center justify-between gap-1.5 pb-1.5 border-b border-slate-100">
        <span id="fixedActPopTitle" class="font-extrabold text-slate-800">수업 활동 다중 선택</span>
        <span id="fixedActPopWarnBadge" class="hidden px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">120자 기준 1~2개 권장</span>
      </div>
      <div id="fixedActPopList" class="max-h-48 overflow-y-auto space-y-1 pr-0.5"></div>
      <div class="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100">
        <button type="button" id="fixedActPopResetBtn" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold">🔄 자동 배정으로 초기화</button>
        <button type="button" id="fixedActPopCloseBtn" class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">닫기</button>
      </div>
    `;
    document.body.appendChild(pop);

    // 팝오버 내부 체크박스 토글
    pop.addEventListener('change', (e) => {
      const chk = e.target.closest('.fixed-act-pop-chk');
      if (!chk || !fixedActPopoverState.rowId) return;
      if (guardLocked('개별고정활동 변경')) {
        chk.checked = !chk.checked;
        return;
      }
      const row = (state.ws.tab1Rows || []).find((x) => x._id === fixedActPopoverState.rowId);
      if (!row) return;

      const actName = chk.dataset.actName || '';
      const current = parseFixedActivities(row['개별고정활동']);
      const next = chk.checked
        ? [...current, actName]
        : current.filter((x) => x !== actName);

      row['개별고정활동'] = formatFixedActivities(next);
      syncFixedActCellAndPopoverHeader(row);
      markDirtyAndScheduleSync(false);
    });

    // 활동 풀 미등록 시 설정 모달 바로 열기
    pop.addEventListener('click', (e) => {
      const openSetupBtn = e.target.closest('#fixedActOpenSetupBtn');
      if (openSetupBtn) {
        closeFixedActPopover();
        const setupBtn = $('openEvalSetupModalBtn');
        if (setupBtn) setupBtn.click();
      }
    });

    const resetBtn = $('fixedActPopResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (!fixedActPopoverState.rowId) return;
        if (guardLocked('개별고정활동 초기화')) return;
        const row = (state.ws.tab1Rows || []).find((x) => x._id === fixedActPopoverState.rowId);
        if (!row) return;
        row['개별고정활동'] = '';
        pop.querySelectorAll('.fixed-act-pop-chk').forEach((c) => { c.checked = false; });
        syncFixedActCellAndPopoverHeader(row);
        markDirtyAndScheduleSync(false);
      });
    }

    const closeBtn = $('fixedActPopCloseBtn');
    if (closeBtn) {
      closeBtn.addEventListener('click', closeFixedActPopover);
    }

    return pop;
  }

  function syncFixedActCellAndPopoverHeader(row) {
    if (!row) return;
    const selected = parseFixedActivities(row['개별고정활동']);

    // 1) 테이블 셀 내부 트리거 HTML 즉시 갱신 (스크롤·포커스 유지)
    const tbody = $('tab1Tbody');
    if (tbody) {
      const tr = Array.from(tbody.querySelectorAll('tr[data-row-id]')).find((el) => el.dataset.rowId === row._id);
      const trigger = tr && tr.querySelector('.t1-fixed-act-trigger');
      if (trigger) {
        trigger.innerHTML = buildFixedActivityTriggerInnerHtml(row['개별고정활동']);
      }
    }

    // 2) 열려 있는 팝오버 헤더 카운트 및 3개 이상 권장 안내 배지 갱신
    const titleEl = $('fixedActPopTitle');
    const warnEl = $('fixedActPopWarnBadge');
    if (titleEl) {
      titleEl.textContent = selected.length > 0
        ? `수업 활동 선택 (${selected.length}개)`
        : '수업 활동 다중 선택';
    }
    if (warnEl) {
      warnEl.classList.toggle('hidden', selected.length < 3);
    }
  }

  function positionFixedActPopover(pop, triggerEl) {
    if (!pop || !triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const popW = 256;
    const popH = pop.offsetHeight || 240;
    const margin = 8;

    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popW - margin);
    }

    let top = rect.bottom + 4;
    if (top + popH > window.innerHeight - margin && rect.top - popH - 4 >= margin) {
      top = rect.top - popH - 4;
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function openFixedActPopover(rowId, triggerEl) {
    if (!rowId || !triggerEl) return;
    if (guardLocked('개별고정활동 선택')) return;

    // 같은 셀을 다시 클릭하면 닫기(토글)
    if (fixedActPopoverState.rowId === rowId && $('fixedActPopover') && !$('fixedActPopover').classList.contains('hidden')) {
      closeFixedActPopover();
      return;
    }

    const row = (state.ws.tab1Rows || []).find((x) => x._id === rowId);
    if (!row) return;

    const pop = ensureFixedActPopover();
    const listEl = $('fixedActPopList');
    const actPool = Array.isArray(state.ws.meta && state.ws.meta.activities)
      ? state.ws.meta.activities.filter(Boolean)
      : [];
    const selected = parseFixedActivities(row['개별고정활동']);
    // 기존 저장된 활동 중 현재 풀에 없는 항목도 체크 해제할 수 있도록 함께 표시
    const mergedOptions = Array.from(new Set([...actPool, ...selected]));

    if (listEl) {
      if (!mergedOptions.length) {
        listEl.innerHTML = `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-2">
          <div>등록된 수업 활동 풀이 없습니다.</div>
          <button type="button" id="fixedActOpenSetupBtn" class="w-full py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-extrabold">⚙️ 수업 활동 풀 등록하러 가기</button>
        </div>`;
      } else {
        listEl.innerHTML = mergedOptions.map((act) => {
          const checked = selected.includes(act);
          return `<label class="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-indigo-50/70 cursor-pointer font-bold text-slate-700">
            <input type="checkbox" data-act-name="${escapeHtml(act)}" class="fixed-act-pop-chk accent-indigo-600" ${checked ? 'checked' : ''} />
            <span class="truncate" title="${escapeHtml(act)}">${escapeHtml(act)}</span>
          </label>`;
        }).join('');
      }
    }

    fixedActPopoverState.rowId = rowId;
    fixedActPopoverState.triggerEl = triggerEl;
    pop.classList.remove('hidden');
    syncFixedActCellAndPopoverHeader(row);
    positionFixedActPopover(pop, triggerEl);
  }

  function closeFixedActPopover() {
    fixedActPopoverState.rowId = null;
    fixedActPopoverState.triggerEl = null;
    const pop = $('fixedActPopover');
    if (pop) pop.classList.add('hidden');
  }

  // =========================================================================
  // 4. 모듈 컨텍스트 빌더 & 데이터 가공 유틸리티
  // =========================================================================
  function getSyncContext() {
    return {
      state,
      callGasApi,
      saveLocal,
      showToast,
      calcNeisBytes,
      buildRowInputSummary,
      syncTab2RowsFromTab1,
      renderHeaderAndMeta,
      renderTab1,
      renderTab2,
      revalidateAllTab2Rows,
      nowKst
    };
  }

  function getFrameContext() {
    return {
      state,
      CREATIVE_DEFAULTS,
      getSyncContext,
      saveLocal,
      showToast,
      guardLocked,
      getItemMemo,
      setItemMemo,
      renderHeaderAndMeta,
      renderTab1,
      renderTab2,
      revalidateAllTab2Rows,
      markDirtyAndScheduleSync
    };
  }

  function getRepairContext() {
    return {
      state,
      guardLocked,
      showToast,
      setProgress,
      copyTextSafe,
      collectStudentMemos,
      computeSentenceBlueprint: global.AiEngine && global.AiEngine.computeSentenceBlueprint,
      assignActivitiesForStudent: global.AiEngine && global.AiEngine.assignActivitiesForStudent,
      buildRowInputSummary,
      calcNeisBytes,
      nowKst,
      callGasApi,
      revalidateAllTab2Rows,
      renderTab2,
      markDirtyAndScheduleSync
    };
  }

  function markDirtyAndScheduleSync(immediate = false) {
    if (global.SheetsSync) {
      global.SheetsSync.scheduleAutoSave(getSyncContext(), { immediate });
    } else {
      saveLocal();
    }
  }

  function setProgress(pct, label) {
    const wrap = $('progressWrap');
    if (wrap) wrap.classList.remove('hidden');
    if ($('progressPct')) $('progressPct').textContent = `${pct}%`;
    if ($('progressLabel')) $('progressLabel').textContent = label;
    if ($('progressBar')) $('progressBar').style.width = `${pct}%`;
  }

  function getItemMemo(row, itemName) {
    if (!row || !itemName) return '';
    const newKey = `${itemName}_메모`;
    if (Object.prototype.hasOwnProperty.call(row, newKey)) {
      return String(row[newKey] == null ? '' : row[newKey]);
    }
    const legacyKey = `메모(${itemName})`;
    return String(row[legacyKey] == null ? '' : row[legacyKey]);
  }

  function setItemMemo(row, itemName, value) {
    if (!row || !itemName) return;
    const newKey = `${itemName}_메모`;
    row[newKey] = value == null ? '' : String(value);
    const legacyKey = `메모(${itemName})`;
    if (Object.prototype.hasOwnProperty.call(row, legacyKey)) {
      delete row[legacyKey];
    }
  }

  function collectStudentMemos(ws, r1) {
    const m = (ws && ws.meta) || {};
    const out = [];
    if (!r1) return out;
    if (m.mode === 'subject') {
      (m.items || []).forEach((it) => {
        const txt = getItemMemo(r1, it.name).trim();
        if (txt) out.push({ label: `${it.name} 메모`, text: txt });
      headHtml += `<th class="px-2 py-2 min-w-[155px] text-left border-r border-slate-200">개별고정활동 <span class="text-[10px] font-semibold text-slate-400">(다중)</span></th>`;
    } else if (m.mode === 'creative_auto_club') {
      const t1 = String(r1['자율·자치 역할·메모'] || '').trim();
      if (t1) out.push({ label: '자율·자치 역할·메모', text: t1 });
    } else if (m.mode === 'creative_career') {
      const t1 = String(r1['진로 역할·메모'] || '').trim();
      if (t1) out.push({ label: '진로 역할·메모', text: t1 });
    } else {
      const t1 = String(r1['구체적 행동 사례'] || '').trim();
      const t2 = String(r1['성장·변화 메모'] || '').trim();
      if (t1) out.push({ label: '구체적 행동 사례', text: t1 });
      if (t2) out.push({ label: '성장·변화 메모', text: t2 });
    }
    const gen = String(r1['종합관찰메모'] || '').trim();
    if (gen) out.push({ label: '종합관찰메모', text: gen });
    return out;
  }

  function buildRowInputSummary(ws, r1) {
    if (global.AiEngine && typeof global.AiEngine.buildRowInputSummary === 'function') {
      return global.AiEngine.buildRowInputSummary(ws, r1);
    }
    const m = (ws && ws.meta) || {};
    if (!r1) return '';
    if (m.mode === 'subject') {
      const parts = sanitizeEvalItemsList(m.items).map((it) => {
        const memo = getItemMemo(r1, it.name).trim();
        return `${it.name}:${r1[it.name] || '미입력'}${memo ? `(${memo})` : ''}`;
      });
      if (String(r1['종합관찰메모'] || '').trim()) parts.push(`종합:${String(r1['종합관찰메모']).trim()}`);
      return parts.join(' | ');
    }
    if (m.mode === 'creative_auto_club') {
      return `자율[${r1['자율·자치 활동'] || '-'}/${r1['자율·자치 참여도'] || '-'}${r1['자율·자치 역할·메모'] ? '/' + r1['자율·자치 역할·메모'] : ''}] · 동아리[${r1['동아리명'] || m.clubName || '-'}]`;
    }
    if (m.mode === 'creative_career') {
      return `흥미[${r1['진로 흥미·특기'] || '-'}] · 활동[${r1['진로 활동'] || '-'}${r1['진로 역할·메모'] ? '/' + r1['진로 역할·메모'] : ''}]`;
    }
    return `사례[${r1['구체적 행동 사례'] || '-'}] · 성장[${r1['성장·변화 유형'] || '없음'} ${r1['성장·변화 메모'] || ''}]`;
  }

  function syncTab2RowsFromTab1() {
    const ws = state.ws;
    const prevMap = new Map((ws.tab2Rows || []).map((r) => [r._id, r]));
    ws.tab2Rows = (ws.tab1Rows || []).map((r1, idx) => {
      const no = r1['번호'] !== undefined && r1['번호'] !== '' ? r1['번호'] : idx + 1;
      r1['번호'] = no;
      const prev = prevMap.get(r1._id) || {};
      const summary = buildRowInputSummary(ws, r1);
      const aiTxt = String(prev['AI 중간 결과값'] || '');
      const finalTxt = String(prev['최종 출력본(교사 수정)'] || '');
      const disp = finalTxt || aiTxt;
      return {
        _id: r1._id,
        '번호': no,
        '이름': r1['이름'] || '',
        '입력요약': summary,
        'AI 중간 결과값': aiTxt,
        '최종 출력본(교사 수정)': finalTxt,
        '글자수': disp.length,
        '나이스 바이트': calcNeisBytes(disp),
        '최종 수정일시': prev['최종 수정일시'] || '',
        _guardDetail: prev._guardDetail || null
      };
    });
  }

  function revalidateAllTab2Rows(silent = false) {
    if (global.AiEngine && typeof global.AiEngine.revalidateAllTab2Rows === 'function') {
      global.AiEngine.revalidateAllTab2Rows({
        state,
        activeTab: state.activeTab,
        syncTab2RowsFromTab1,
        collectStudentMemos,
        buildRowInputSummary,
        renderTab2
      }, silent);
    }
  }

  // =========================================================================
  // 5. 헤더 · 탭 1 · 탭 2 렌더링 및 그리드 포커스/인라인 편집
  // =========================================================================
  function renderHeaderAndMeta() {
    const m = state.ws.meta;
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.mode === m.mode;
      btn.className = `mode-btn px-3 py-1.5 rounded-xl text-xs transition ${
        active ? 'font-extrabold bg-indigo-600 text-white shadow-sm' : 'font-bold bg-slate-100 text-slate-700 hover:bg-slate-200'
      }`;
    });

    const lockBtn = $('lockToggleBtn');
    if (lockBtn) {
      lockBtn.textContent = state.ws.locked ? '🔒 평가 잠금됨' : '🔓 평가 잠금';
      lockBtn.className = state.ws.locked
        ? 'px-2.5 py-1.5 rounded-xl text-xs font-extrabold bg-rose-100 text-rose-800 border border-rose-300'
        : 'px-2.5 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100';
    }

    const isSubject = m.mode === 'subject';
    if ($('subjectConfigBar')) $('subjectConfigBar').classList.toggle('hidden', !isSubject);
    if ($('subjectWrap')) $('subjectWrap').classList.toggle('hidden', !isSubject);
    if ($('gradeSelect')) $('gradeSelect').value = String(m.grade || 3);
    if ($('densitySelect')) $('densitySelect').value = String(m.narrativeDensity || 'standard');

    const wr = global.WritingRules || {};
    const subjSel = $('subjectSelect');
    if (subjSel && isSubject) {
      const list = typeof wr.getSubjectsForGrade === 'function'
        ? wr.getSubjectsForGrade(m.grade || 3)
        : ['국어', '수학', '사회', '도덕', '과학', '체육', '음악', '미술', '영어'];
      const chosen = list.includes(m.subject) ? m.subject : list[0];
      m.subject = chosen;
      subjSel.innerHTML = list.map((s) => `<option value="${escapeHtml(s)}" ${s === chosen ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
    }

    const chipBox = $('itemsChipList');
    if (chipBox && isSubject) {
      const cleanItems = sanitizeEvalItemsList(m.items);
      m.items = cleanItems;
      chipBox.innerHTML = cleanItems.map((it, i) => `
        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
          <span>${escapeHtml(it.name)}</span>
          ${cleanItems.length > 1 ? `<button type="button" data-del-item-idx="${i}" title="항목 삭제" class="del-item-chip-btn text-indigo-500 hover:text-rose-600 font-extrabold">×</button>` : ''}
        </span>
      `).join('');
    }

    if (global.AppFrame) {
      if (typeof global.AppFrame.renderHeaderSheetBadge === 'function') global.AppFrame.renderHeaderSheetBadge(getFrameContext());
      if (typeof global.AppFrame.renderDistribution === 'function') global.AppFrame.renderDistribution(getFrameContext());
      if (typeof global.AppFrame.renderRowDensityButtons === 'function') global.AppFrame.renderRowDensityButtons(getFrameContext());
    }
  }

  function renderTab1() {
    const thead = $('tab1Thead');
    const tbody = $('tab1Tbody');
    if (!thead || !tbody) return;

    const m = state.ws.meta || {};
    const rows = state.ws.tab1Rows || [];
    const isSubject = m.mode === 'subject';
    const items = isSubject ? sanitizeEvalItemsList(m.items) : [];
    if (isSubject) m.items = items;
    const cd = CREATIVE_DEFAULTS;

    const allChecked = rows.length > 0 && rows.every((r) => Boolean(r._checked));
    const rowPadCls = state.rowDensity === 'compact' ? 'py-1' : state.rowDensity === 'wide' ? 'py-2.5' : 'py-1.5';

    let headHtml = `<tr>
      <th class="px-2 py-2 w-9 text-center sticky left-0 z-20 bg-slate-100"><input type="checkbox" id="selectAllTab1Chk" class="accent-indigo-600" ${allChecked ? 'checked' : ''} /></th>
      <th class="px-2 py-2 w-11 text-right sticky left-9 z-20 bg-slate-100">번호</th>
      <th class="px-2 py-2 min-w-[126px] text-left sticky left-[80px] z-20 bg-slate-100 sticky-col-shadow border-r border-slate-200">이름</th>`;

    if (isSubject) {
      items.forEach((it) => {
        headHtml += `<th class="px-2.5 py-2 min-w-[220px] text-left border-r border-slate-200">
          <div class="font-extrabold text-slate-800 truncate" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div>
          <div class="text-[10px] font-semibold text-slate-400">${escapeHtml(it.category || '지식·이해')} · 수준 + 메모</div>
        </th>`;
      });
      headHtml += `<th class="px-2 py-2 min-w-[125px] text-left border-r border-slate-200">개별고정활동</th>`;
    } else if (m.mode === 'creative_auto_club') {
      headHtml += `
        <th class="px-2.5 py-2 min-w-[160px] text-left border-r border-slate-200">자율·자치 활동</th>
        <th class="px-2 py-2 min-w-[118px] text-left border-r border-slate-200">참여도</th>
        <th class="px-2.5 py-2 min-w-[185px] text-left border-r border-slate-200">역할·메모</th>
        <th class="px-2 py-2 min-w-[132px] text-left border-r border-slate-200">동아리명</th>`;
    } else if (m.mode === 'creative_career') {
      headHtml += `
        <th class="px-2.5 py-2 min-w-[155px] text-left border-r border-slate-200">진로 흥미·특기</th>
        <th class="px-2.5 py-2 min-w-[160px] text-left border-r border-slate-200">진로 활동</th>
        <th class="px-2.5 py-2 min-w-[185px] text-left border-r border-slate-200">역할·메모</th>`;
    } else {
      headHtml += `
        <th class="px-2.5 py-2 min-w-[195px] text-left border-r border-slate-200">구체적 행동 사례</th>
        <th class="px-2 py-2 min-w-[128px] text-left border-r border-slate-200">성장·변화 유형</th>
        <th class="px-2.5 py-2 min-w-[180px] text-left border-r border-slate-200">성장·변화 메모</th>`;
    }

    if (state.showGeneralMemoCol) {
      headHtml += `<th class="px-2.5 py-2 min-w-[200px] text-left border-r border-slate-200">
        <div class="font-extrabold text-violet-800">종합 관찰 메모</div>
        <div class="text-[10px] font-semibold text-violet-400">전반적 태도·장문 기록</div>
      </th>`;
    }
    headHtml += `<th class="px-1.5 py-2 w-9 text-center">삭제</th></tr>`;
    thead.innerHTML = headHtml;

    if (!rows.length) {
      const totalCols = isSubject ? items.length + 5 : 7;
      tbody.innerHTML = `<tr><td colspan="${totalCols}" class="px-4 py-8 text-center text-slate-400 font-semibold">학생 행이 없습니다. 상단의 [📋 명단 일괄 붙여넣기], [+ 1명 추가], 또는 [🪄 샘플 학급 채우기]를 눌러 시작해 보세요.</td></tr>`;
      if (global.AppFrame && typeof global.AppFrame.renderDistribution === 'function') global.AppFrame.renderDistribution(getFrameContext());
      return;
    }

    const actPool = Array.isArray(m.activities) ? m.activities.filter(Boolean) : [];
    tbody.innerHTML = rows.map((r, rIdx) => {
      const no = r['번호'] !== undefined && r['번호'] !== '' ? r['번호'] : rIdx + 1;
      r['번호'] = no;
      const rowBg = r._checked ? 'bg-white hover:bg-indigo-50/20' : 'bg-slate-50/60 hover:bg-slate-100/60';
      const stickyBg = r._checked ? 'bg-white' : 'bg-slate-50';

      let html = `<tr data-row-id="${escapeHtml(r._id)}" class="${rowBg} align-top transition-colors">
        <td class="px-1.5 ${rowPadCls} text-center sticky left-0 z-10 ${stickyBg}"><input type="checkbox" class="t1-chk accent-indigo-600 cursor-pointer" ${r._checked ? 'checked' : ''} /></td>
        <td class="px-1.5 ${rowPadCls} text-right sticky left-9 z-10 ${stickyBg} font-bold text-slate-500 tabular-nums">${escapeHtml(no)}</td>
        <td class="px-1.5 ${rowPadCls} sticky left-[80px] z-10 ${stickyBg} sticky-col-shadow border-r border-slate-200">
          <div class="flex items-center gap-1">
            <input type="text" data-field="이름" value="${escapeHtml(r['이름'] || '')}" placeholder="이름" class="t1-nav-input w-full min-w-[70px] border border-slate-200 focus:border-indigo-400 rounded-md px-1.5 py-1 text-xs font-bold text-slate-800 bg-white/90 focus:outline-none" />
            <button type="button" data-detail-row-id="${escapeHtml(r._id)}" title="장문 상세 메모장 열기" class="t1-detail-btn shrink-0 px-1.5 py-0.5 rounded-md bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-[10px] font-extrabold">⤢</button>
          </div>
        </td>`;

      if (isSubject) {
        items.forEach((it) => {
          const curLvl = String(r[it.name] || '').trim() === '하' ? '성장' : String(r[it.name] || '').trim();
          const memoVal = getItemMemo(r, it.name);
          const chipsHtml = LEVEL_CHIPS.map((c) => {
            const act = curLvl === c.value;
            return `<button type="button" data-item-name="${escapeHtml(it.name)}" data-lvl="${c.value}" class="t1-lvl-chip px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold leading-tight transition ${act ? c.activeCls : c.idleCls}">${c.label}</button>`;
          }).join('');
          html += `<td class="px-2 ${rowPadCls} border-r border-slate-200 space-y-1">
            <div class="flex flex-wrap gap-1">${chipsHtml}</div>
            <textarea data-memo-item="${escapeHtml(it.name)}" rows="1" placeholder="관찰 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 focus:border-indigo-400 rounded-md px-2 py-1 text-xs leading-snug bg-white focus:outline-none">${escapeHtml(memoVal)}</textarea>
          </td>`;
        });

        const fixedAct = String(r['개별고정활동'] || '');
        html += `<td class="px-1.5 ${rowPadCls} border-r border-slate-200">
          <button type="button" data-fixed-act-row-id="${escapeHtml(r._id)}" title="클릭하여 수업 활동 여러 개 선택" class="t1-fixed-act-trigger t1-nav-input w-full min-h-[28px] text-left border border-slate-200 hover:border-indigo-300 focus:border-indigo-400 rounded-md px-1.5 py-1 text-xs bg-white focus:outline-none transition">
            ${buildFixedActivityTriggerInnerHtml(r['개별고정활동'])}
          </button>
        </td>`;
      } else if (m.mode === 'creative_auto_club') {
        const partVal = String(r['자율·자치 참여도'] || cd.autonomyLevels[0] || '적극 참여');
        const clubVal = r['동아리명'] !== undefined ? String(r['동아리명']) : (m.clubName || cd.clubName);
        html += `
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="자율·자치 활동" value="${escapeHtml(r['자율·자치 활동'] || '')}" placeholder="자율·자치 활동" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200">
            <select data-field="자율·자치 참여도" class="t1-nav-input w-full border border-slate-200 rounded-md px-1 py-0.5 text-xs font-semibold bg-white">
              ${cd.autonomyLevels.map((lv) => `<option value="${escapeHtml(lv)}" ${partVal === lv ? 'selected' : ''}>${escapeHtml(lv)}</option>`).join('')}
            </select>
          </td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="자율·자치 역할·메모" rows="1" placeholder="역할 및 관찰 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['자율·자치 역할·메모'] || '')}</textarea></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="동아리명" value="${escapeHtml(clubVal)}" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>`;
      } else if (m.mode === 'creative_career') {
        html += `
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="진로 흥미·특기" value="${escapeHtml(r['진로 흥미·특기'] || '')}" placeholder="흥미·특기" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="진로 활동" value="${escapeHtml(r['진로 활동'] || '')}" placeholder="진로 체험·탐색" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="진로 역할·메모" rows="1" placeholder="진로 활동 관찰 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['진로 역할·메모'] || '')}</textarea></td>`;
      } else {
        const gType = String(r['성장·변화 유형'] || cd.growthTypes[0] || '없음');
        html += `
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="구체적 행동 사례" rows="1" placeholder="구체적 행동 사례..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['구체적 행동 사례'] || '')}</textarea></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200">
            <select data-field="성장·변화 유형" class="t1-nav-input w-full border border-slate-200 rounded-md px-1 py-0.5 text-xs font-semibold bg-white">
              ${cd.growthTypes.map((gt) => `<option value="${escapeHtml(gt)}" ${gType === gt ? 'selected' : ''}>${escapeHtml(gt)}</option>`).join('')}
            </select>
          </td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="성장·변화 메모" rows="1" placeholder="성장·변화 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['성장·변화 메모'] || '')}</textarea></td>`;
      }

      if (state.showGeneralMemoCol) {
        html += `<td class="px-2 ${rowPadCls} border-r border-slate-200">
          <textarea data-field="종합관찰메모" rows="1" placeholder="종합 관찰 메모..." class="t1-nav-input auto-ta w-full border border-violet-200 focus:border-violet-400 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white focus:outline-none">${escapeHtml(r['종합관찰메모'] || '')}</textarea>
        </td>`;
      }

      html += `<td class="px-1.5 ${rowPadCls} text-center">
        <button type="button" data-del-row-id="${escapeHtml(r._id)}" title="행 삭제" class="t1-del-row-btn text-slate-400 hover:text-rose-600 font-extrabold px-1 py-0.5 rounded">×</button>
      </td></tr>`;
      return html;
    }).join('');

    resizeAllTab1Textareas();
    if (global.AppFrame && typeof global.AppFrame.renderDistribution === 'function') {
      global.AppFrame.renderDistribution(getFrameContext());
    }
  }

  // 탭 1·2 공통 Tab(옆칸) / Enter(아래칸) / Alt+방향키 이동 및 중앙 스크롤 헬퍼
  function moveGridFocus(containerSelector, itemSelector, currentEl, dir) {
    const host = document.querySelector(containerSelector);
    if (!host || !currentEl) return false;
    const rows = Array.from(host.querySelectorAll('tr'));
    const curTr = currentEl.closest('tr');
    const rIdx = rows.indexOf(curTr);
    if (rIdx === -1) return false;

    const rowControls = Array.from(curTr.querySelectorAll(itemSelector));
    const cIdx = rowControls.indexOf(currentEl);
    if (cIdx === -1) return false;

    let target = null;
    if (dir === 'nextCol') {
      if (cIdx + 1 < rowControls.length) target = rowControls[cIdx + 1];
      else if (rIdx + 1 < rows.length) {
        const nextRowCtrls = rows[rIdx + 1].querySelectorAll(itemSelector);
        target = nextRowCtrls[0] || null;
      }
    } else if (dir === 'prevCol') {
      if (cIdx - 1 >= 0) target = rowControls[cIdx - 1];
      else if (rIdx - 1 >= 0) {
        const prevRowCtrls = rows[rIdx - 1].querySelectorAll(itemSelector);
        target = prevRowCtrls[prevRowCtrls.length - 1] || null;
      }
    } else if (dir === 'downRow') {
      for (let nr = rIdx + 1; nr < rows.length; nr++) {
        const cand = rows[nr].querySelectorAll(itemSelector)[cIdx];
        if (cand) { target = cand; break; }
      }
    } else if (dir === 'upRow') {
      for (let pr = rIdx - 1; pr >= 0; pr--) {
        const cand = rows[pr].querySelectorAll(itemSelector)[cIdx];
        if (cand) { target = cand; break; }
      }
    }

    if (target) {
      target.focus();
      if (typeof target.setSelectionRange === 'function' && target.type !== 'select-one') {
        const len = String(target.value || '').length;
        try { target.setSelectionRange(len, len); } catch (_) {}
      }
      const scrollBox = target.closest('.sheet-scroll-box');
      const targetRow = target.closest('tr');
      if (scrollBox && targetRow) {
        const theadHeight = scrollBox.querySelector('thead') ? scrollBox.querySelector('thead').offsetHeight : 0;
        const visibleHeight = Math.max(80, scrollBox.clientHeight - theadHeight);
        const desiredTop = targetRow.offsetTop - theadHeight - (visibleHeight - targetRow.offsetHeight) / 2;
        scrollBox.scrollTo({
          top: Math.max(0, desiredTop),
          behavior: 'smooth'
        });
      } else {
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
      return true;
    }
    return false;
  }

  function commitInlineEdit(rowId, newVal, moveDir = null) {
    const idx = state.ws.tab2Rows.findIndex((r) => r._id === rowId);
    if (idx === -1) return;
    const r2 = state.ws.tab2Rows[idx];
    const trimmed = String(newVal == null ? '' : newVal).trim();
    r2['최종 출력본(교사 수정)'] = trimmed;
    r2['글자수'] = trimmed.length;
    r2['나이스 바이트'] = calcNeisBytes(trimmed);
    r2['최종 수정일시'] = nowKst();
    state.inlineEditId = null;
    revalidateAllTab2Rows(true);
    renderTab2();
    markDirtyAndScheduleSync(false);

    if (moveDir) {
      setTimeout(() => {
        const nextEl = $('tab2Tbody') && $('tab2Tbody').querySelector(`[data-t2-final-id="${rowId}"]`);
        if (nextEl) {
          if (moveDir === 'next') moveGridFocus('#tab2Tbody', '[data-t2-final-id]', nextEl, 'nextCol');
          else if (moveDir === 'prev') moveGridFocus('#tab2Tbody', '[data-t2-final-id]', nextEl, 'prevCol');
          else if (moveDir === 'down') moveGridFocus('#tab2Tbody', '[data-t2-final-id]', nextEl, 'downRow');
        }
      }, 0);
    }
  }

  /**
   * 탭 2에서 실제 평가문이 작성되어 있고 6중 검증 결과 '위반' 또는 '보완'인 행 목록 추출
   */
  function getTab2IssueRows(rows) {
    return (rows || []).filter((r2) => {
      const disp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim();
      const st = r2._guardDetail && r2._guardDetail.status;
      return Boolean(disp) && (st === 'fail' || st === 'warn');
    });
  }

  /**
   * 탭 2 상단 검증 상태 요약 배지 및 빠른 점프 버튼 갱신 (행 숨김 없음)
   */
  function renderTab2GuardSummaryBar(rows) {
    const badgesEl = $('tab2GuardSummaryBadges');
    const jumpBtn = $('jumpNextIssueBtn');
    const list = Array.isArray(rows) ? rows : [];

    let passCount = 0;
    let warnCount = 0;
    let failCount = 0;
    let waitCount = 0;

    list.forEach((r2) => {
      const disp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim();
      if (!disp || !r2._guardDetail) {
        waitCount++;
        return;
      }
      if (r2._guardDetail.status === 'pass') passCount++;
      else if (r2._guardDetail.status === 'warn') warnCount++;
      else failCount++;
    });

    const issueCount = warnCount + failCount;
    if (tab2IssueJumpCursor >= issueCount) {
      tab2IssueJumpCursor = -1;
    }

    if (badgesEl) {
      if (!list.length) {
        badgesEl.innerHTML = '<span class="text-slate-500">표시할 학생이 없습니다</span>';
      } else {
        const failBadgeCls = failCount > 0
          ? 'bg-rose-100 text-rose-800 border-rose-200'
          : 'bg-slate-100 text-slate-400 border-slate-200';
        const warnBadgeCls = warnCount > 0
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : 'bg-slate-100 text-slate-400 border-slate-200';

        badgesEl.innerHTML = `
          <span class="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">전체 ${list.length}명</span>
          <span class="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800">✅ 통과 ${passCount}</span>
          <span class="px-2 py-0.5 rounded-full border ${warnBadgeCls}">⚠️ 보완 ${warnCount}</span>
          <span class="px-2 py-0.5 rounded-full border ${failBadgeCls}">❌ 위반 ${failCount}</span>
          ${waitCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-500">⏳ 대기 ${waitCount}</span>` : ''}
        `;
      }
    }

    if (jumpBtn) {
      jumpBtn.disabled = issueCount === 0;
      if (issueCount === 0) {
        jumpBtn.textContent = list.length > 0 && waitCount === 0
          ? '✅ 모든 학생 통과'
          : '⚠️ 보완·위반 없음';
      } else {
        jumpBtn.textContent = `⚠️ 다음 보완·위반으로 이동 (${issueCount}명)`;
      }
    }
  }

  /**
   * 탭 2에서 행을 숨기지 않고 다음 보완·위반 학생 행으로 부드럽게 중앙 스크롤 점프
   */
  function jumpToNextTab2Issue() {
    const issueRows = getTab2IssueRows(state.ws.tab2Rows || []);
    if (!issueRows.length) {
      showToast('✅ 이동할 보완·위반 학생이 없습니다.', 'success');
      return;
    }

    tab2IssueJumpCursor = (tab2IssueJumpCursor + 1) % issueRows.length;
    const targetRowData = issueRows[tab2IssueJumpCursor];
    const tbody = $('tab2Tbody');
    const scrollBox = $('tab2ScrollBox');
    if (!tbody || !targetRowData) return;

    // CSS 속성 이스케이프 문제를 피하기 위해 dataset 비교로 행 탐색
    const tr = Array.from(tbody.querySelectorAll('tr[data-t2-row-id]')).find(
      (el) => el.dataset.t2RowId === targetRowData._id
    );
    if (!tr) return;

    if (scrollBox) {
      const thead = scrollBox.querySelector('thead');
      const theadHeight = thead ? thead.offsetHeight : 0;
      const visibleHeight = Math.max(80, scrollBox.clientHeight - theadHeight);
      const desiredTop = tr.offsetTop - theadHeight - (visibleHeight - tr.offsetHeight) / 2;
      scrollBox.scrollTo({
        top: Math.max(0, desiredTop),
        behavior: 'smooth'
      });
    } else {
      tr.scrollIntoView({ block: 'center', inline: 'nearest' });
    }

    // 이동 대상 행 1.4초 하이라이트 강조
    tbody.querySelectorAll('tr.tab2-jump-flash').forEach((el) => el.classList.remove('tab2-jump-flash'));
    void tr.offsetWidth;
    tr.classList.add('tab2-jump-flash');
    if (tab2JumpFlashTimer) clearTimeout(tab2JumpFlashTimer);
    tab2JumpFlashTimer = setTimeout(() => {
      tr.classList.remove('tab2-jump-flash');
      tab2JumpFlashTimer = null;
    }, 1400);

    const jumpBtn = $('jumpNextIssueBtn');
    if (jumpBtn) {
      jumpBtn.textContent = `⚠️ 다음 보완·위반 (${tab2IssueJumpCursor + 1}/${issueRows.length} · ${targetRowData['번호']}번 ${targetRowData['이름'] || ''})`;
    }
  }

  function renderTab2() {
    const tbody = $('tab2Tbody');
    if (!tbody) return;
    syncTab2RowsFromTab1();
    const rows = state.ws.tab2Rows || [];

    const allChecked = (state.ws.tab1Rows || []).length > 0 && (state.ws.tab1Rows || []).every((r) => Boolean(r._checked));
    if ($('selectAllTab2Chk')) $('selectAllTab2Chk').checked = allChecked;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400 font-semibold">표시할 학생 데이터가 없습니다. 탭 1에서 학생을 먼저 추가해 주세요.</td></tr>`;
      renderTab2GuardSummaryBar([]);
      return;
    }

    const PH = global.PhaseH || {};
    tbody.innerHTML = rows.map((r2, idx) => {
      const r1 = state.ws.tab1Rows[idx] || {};
      const checked = Boolean(r1._checked);
      const summaryRaw = String(r2['입력요약'] || '').trim();
      const aiTxt = String(r2['AI 중간 결과값'] || '').trim();
      const finalTxt = String(r2['최종 출력본(교사 수정)'] || '');
      const dispTxt = finalTxt || aiTxt;
      const bytes = calcNeisBytes(dispTxt);
      const g = r2._guardDetail || { status: 'fail', statusLabel: '대기', similarityLabel: '-', errors: [], warnings: [], issues: [] };

      const isSummaryExp = Boolean(tab2ExpandedCells[`${r2._id}::summary`]);
      const isAiExp = Boolean(tab2ExpandedCells[`${r2._id}::ai`]);

      const badgeCls = g.status === 'pass'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
        : g.status === 'warn'
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : 'bg-rose-100 text-rose-800 border-rose-200';

      const isEditing = state.inlineEditId === r2._id;
      const finalCellHtml = isEditing
        ? `<div class="space-y-1">
            <textarea data-t2-edit-id="${escapeHtml(r2._id)}" rows="2" class="t2-inline-ta w-full border-2 border-indigo-500 rounded-xl p-2 text-xs leading-snug bg-white focus:outline-none">${escapeHtml(finalTxt || aiTxt)}</textarea>
            <div class="flex items-center justify-between text-[10px] text-slate-500">
              <span>Enter: 저장·아래칸 · Tab: 옆칸 · Esc/바깥 더블클릭: 저장·종료</span>
              <button type="button" data-t2-save-id="${escapeHtml(r2._id)}" class="t2-inline-save px-2 py-0.5 rounded bg-indigo-600 text-white font-extrabold">저장</button>
            </div>
          </div>`
        : `<div data-t2-final-id="${escapeHtml(r2._id)}" tabindex="0" title="더블클릭 또는 Enter로 수정" class="t2-final-cell min-h-[34px] p-1.5 rounded-lg hover:bg-indigo-50/50 cursor-text text-xs leading-snug text-slate-800 whitespace-pre-wrap">${
            dispTxt
              ? escapeHtml(dispTxt)
              : '<span class="text-slate-400">아직 작성된 평가문이 없습니다. (더블클릭하여 직접 입력 가능)</span>'
          }</div>`;

      const aiToFinalBtn = aiTxt
        ? `<button type="button" data-t2-promote-id="${escapeHtml(r2._id)}" class="t2-promote-btn px-2 py-0.5 rounded bg-slate-100 hover:bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">→ 최종본으로 옮기기</button>`
        : '';

      const actionPanelHtml = typeof PH.renderActionableDiagnostics === 'function'
        ? PH.renderActionableDiagnostics(r2, g)
        : (typeof PH.renderAlwaysOnPolishBar === 'function' ? PH.renderAlwaysOnPolishBar(r2) : '');

      const diffHtml = typeof PH.renderInlineDiffCard === 'function'
        ? PH.renderInlineDiffCard(r2._id, state.pendingRepairDiffs[r2._id], state.repairUndoMap[r2._id] !== undefined)
        : '';

      return `<tr data-t2-row-id="${escapeHtml(r2._id)}" class="align-top hover:bg-slate-50/60">
        <td class="px-1.5 py-1.5 text-center sticky left-0 z-10 bg-white"><input type="checkbox" data-t2-chk-id="${escapeHtml(r2._id)}" class="t2-row-chk accent-indigo-600 cursor-pointer" ${checked ? 'checked' : ''} /></td>
        <td class="px-1.5 py-1.5 text-right sticky left-9 z-10 bg-white font-bold text-slate-500 tabular-nums">${escapeHtml(r2['번호'])}</td>
        <td class="px-2 py-1.5 sticky left-[80px] z-10 bg-white sticky-col-shadow border-r border-slate-200 font-extrabold text-slate-800 truncate">${escapeHtml(r2['이름'] || '(이름 없음)')}</td>
        <td class="px-2.5 py-1.5 border-r border-slate-200 text-[11px] text-slate-600">
          <div class="tab2-clamp-box ${isSummaryExp ? 'is-expanded' : ''}">${escapeHtml(summaryRaw || '-')}</div>
          ${summaryRaw.length > 68 ? `<button type="button" data-expand-key="${escapeHtml(r2._id)}::summary" class="btn-tab2-expand mt-1 text-[10px] font-extrabold text-indigo-600 hover:underline">${isSummaryExp ? '▲ 접기' : '▼ 전체보기'}</button>` : ''}
        </td>
        <td class="col-ai-result px-2.5 py-1.5 border-r border-slate-200 text-xs text-slate-700">
          <div class="tab2-clamp-box whitespace-pre-wrap ${isAiExp ? 'is-expanded' : ''}">${escapeHtml(aiTxt || '-')}</div>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            ${aiTxt.length > 72 ? `<button type="button" data-expand-key="${escapeHtml(r2._id)}::ai" class="btn-tab2-expand text-[10px] font-extrabold text-indigo-600 hover:underline">${isAiExp ? '▲ 접기' : '▼ 전체보기'}</button>` : ''}
            ${aiToFinalBtn}
          </div>
        </td>
        <td class="px-2.5 py-1.5 border-r border-slate-200">
          ${finalCellHtml}
          <div class="mt-0.5 flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
            <span>${dispTxt.length}자 · ${bytes}B</span>
            <span>${escapeHtml(r2['최종 수정일시'] || '')}</span>
          </div>
          ${diffHtml}
        </td>
        <td class="px-2.5 py-1.5">
          <div class="flex flex-wrap items-center gap-1">
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${badgeCls}">${escapeHtml(g.statusLabel)}</span>
            <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">${escapeHtml(g.similarityLabel || '-')}</span>
          </div>
          ${actionPanelHtml}
        </td>
      </tr>`;
    }).join('');

    renderTab2GuardSummaryBar(rows);
  }

  function switchView(tabName) {
    closeFixedActPopover();
    state.activeTab = tabName;
    const t1 = $('tab1Section');
    const t2 = $('tab2Section');
    const bk = $('frameBackupTabMount');
    if (t1) t1.classList.toggle('hidden', tabName !== 'tab1');
    if (t2) t2.classList.toggle('hidden', tabName !== 'tab2');
    if (bk) bk.classList.toggle('hidden', tabName !== 'backup');

    const b1 = $('switchTab1Btn');
    const b2 = $('switchTab2Btn');
    const bBk = $('switchBackupBtn');
    if (b1) b1.className = `px-3 py-1.5 rounded-xl text-xs font-extrabold transition ${tabName === 'tab1' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;
    if (b2) b2.className = `px-3 py-1.5 rounded-xl text-xs font-extrabold transition ${tabName === 'tab2' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;
    if (bBk) bBk.className = `px-3 py-1.5 rounded-xl text-xs font-extrabold transition ${tabName === 'backup' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;

    if (tabName === 'tab1') {
      renderTab1();
    } else if (tabName === 'tab2') {
      revalidateAllTab2Rows(false);
      renderTab2();
    } else if (tabName === 'backup' && global.AppFrame && typeof global.AppFrame.renderBackupTab === 'function') {
      global.AppFrame.renderBackupTab(getFrameContext());
    }
    if (global.FindReplace && typeof global.FindReplace.refresh === 'function') {
      global.FindReplace.refresh();
    }
  }

  function addStudentRow() {
    if (guardLocked('학생 추가')) return;
    const nextNo = (state.ws.tab1Rows || []).length + 1;
    state.ws.tab1Rows.push({
      _id: `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      _checked: true,
      '번호': nextNo,
      '이름': '',
      '개별고정활동': '',
      '자율·자치 참여도': CREATIVE_DEFAULTS.autonomyLevels[0] || '적극 참여',
      '동아리명': state.ws.meta.clubName || CREATIVE_DEFAULTS.clubName,
      '성장·변화 유형': CREATIVE_DEFAULTS.growthTypes[0] || '없음',
      '종합관찰메모': ''
    });
    renderTab1();
    markDirtyAndScheduleSync(false);
  }

  // =========================================================================
  // 6. 전체 이벤트 바인딩 및 앱 초기화(init)
  // =========================================================================
  function bindEvents() {
    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    bindTableWheelScroll('tab1ScrollBox');
    bindTableWheelScroll('tab2ScrollBox');

    on('switchTab1Btn', 'click', () => switchView('tab1'));
    on('switchTab2Btn', 'click', () => switchView('tab2'));
    on('switchBackupBtn', 'click', () => switchView('backup'));
    on('goTab2QuickBtn', 'click', () => switchView('tab2'));

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (guardLocked('모드 변경')) return;
        state.ws.meta.mode = btn.dataset.mode || 'subject';
        renderHeaderAndMeta();
        renderTab1();
        markDirtyAndScheduleSync(false);
      });
    });

    on('lockToggleBtn', 'click', () => {
      state.ws.locked = !state.ws.locked;
      renderHeaderAndMeta();
      markDirtyAndScheduleSync(false);
      showToast(state.ws.locked ? '🔒 평가를 잠갔습니다.' : '🔓 평가 잠금을 해제했습니다.', 'info');
    });

    on('gradeSelect', 'change', (e) => {
      if (guardLocked('학년 변경')) { e.target.value = String(state.ws.meta.grade || 3); return; }
      state.ws.meta.grade = Number(e.target.value) || 3;
      renderHeaderAndMeta();
      markDirtyAndScheduleSync(false);
    });

    on('subjectSelect', 'change', (e) => {
      if (guardLocked('과목 변경')) { e.target.value = String(state.ws.meta.subject || '국어'); return; }
      state.ws.meta.subject = e.target.value;
      renderHeaderAndMeta();
      markDirtyAndScheduleSync(false);
    });

    on('densitySelect', 'change', (e) => {
      if (guardLocked('서술 밀도 변경')) { e.target.value = String(state.ws.meta.narrativeDensity || 'standard'); return; }
      state.ws.meta.narrativeDensity = e.target.value || 'standard';
      markDirtyAndScheduleSync(false);
    });

    on('addItemBtn', 'click', () => {
      if (guardLocked('평가항목 추가')) return;
      const inp = $('newItemInput');
      const name = inp ? inp.value.trim() : '';
      if (!name) return showToast('추가할 평가항목명을 입력해 주세요.', 'warn');
      if (!isValidEvalItemName(name)) return showToast('메타·제어 열 이름은 평가항목으로 추가할 수 없습니다.', 'warn');
      if ((state.ws.meta.items || []).some((it) => it.name === name)) {
        return showToast('이미 같은 이름의 평가항목이 있습니다.', 'warn');
      }
      const cats = ['지식·이해', '과정·기능', '가치·태도'];
      state.ws.meta.items.push({
        id: `it_${Date.now()}`,
        name,
        category: cats[state.ws.meta.items.length % cats.length]
      });
      if (inp) inp.value = '';
      renderHeaderAndMeta();
      renderTab1();
      markDirtyAndScheduleSync(false);
    });

    on('newItemInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if ($('addItemBtn')) $('addItemBtn').click();
      }
    });

    on('itemsChipList', 'click', (e) => {
      const btn = e.target.closest('.del-item-chip-btn');
      if (!btn) return;
      if (guardLocked('평가항목 삭제')) return;
      if ((state.ws.meta.items || []).length <= 1) {
        return showToast('평가항목은 최소 1개 이상 필요합니다.', 'warn');
      }
      state.ws.meta.items.splice(Number(btn.dataset.delItemIdx), 1);
      renderHeaderAndMeta();
      renderTab1();
      markDirtyAndScheduleSync(false);
    });

    on('toggleGeneralMemoColChk', 'change', (e) => {
      state.showGeneralMemoCol = e.target.checked;
      renderTab1();
      saveLocal();
    });

    on('addStudentRowBtn', 'click', addStudentRow);
    on('addSampleRowsBtn', 'click', () => {
      const btn = $('fillFiveSampleBtn');
      if (btn) btn.click();
      else addStudentRow();
    });

    // 탭 1 헤더 전체선택 체크박스 이벤트 위임 (재렌더링 후에도 안정 동작)
    on('tab1Thead', 'change', (e) => {
      const chk = e.target && e.target.id === 'selectAllTab1Chk' ? e.target : null;
      if (!chk) return;
      const checked = chk.checked;
      (state.ws.tab1Rows || []).forEach((r) => { r._checked = checked; });
      renderTab1();
    });

    // 탭 1 본문 이벤트 위임 (4색 칩, 메모·필드 입력, 장문 상세 ⤢, 행 삭제 ×, 키보드 이동)
    on('tab1Tbody', 'click', (e) => {
      const chip = e.target.closest('.t1-lvl-chip');
      if (chip) {
        if (guardLocked('성취 수준 선택')) return;
        const tr = chip.closest('tr');
        const row = (state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
        if (!row) return;
        const itemName = chip.dataset.itemName;
        const lvl = chip.dataset.lvl;
        row[itemName] = String(row[itemName] || '') === lvl ? '' : lvl;
        renderTab1();
        markDirtyAndScheduleSync(false);
        return;
      }

      const detailBtn = e.target.closest('.t1-detail-btn');
      if (detailBtn && global.AppFrame && typeof global.AppFrame.openDetailMemoModal === 'function') {
        global.AppFrame.openDetailMemoModal(getFrameContext(), detailBtn.dataset.detailRowId);
        return;
      }

      const removeChipBtn = e.target.closest('.t1-remove-fixed-chip');
      if (removeChipBtn) {
        e.stopPropagation();
        if (guardLocked('개별고정활동 해제')) return;
        const tr = removeChipBtn.closest('tr');
        const row = tr && (state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
        if (!row) return;
        const targetAct = removeChipBtn.dataset.removeFixedAct || '';
        const nextList = parseFixedActivities(row['개별고정활동']).filter((x) => x !== targetAct);
        row['개별고정활동'] = formatFixedActivities(nextList);
        syncFixedActCellAndPopoverHeader(row);
        if (fixedActPopoverState.rowId === row._id && $('fixedActPopover') && !$('fixedActPopover').classList.contains('hidden')) {
          $('fixedActPopover').querySelectorAll('.fixed-act-pop-chk').forEach((chk) => {
            chk.checked = nextList.includes(chk.dataset.actName || '');
          });
        }
        markDirtyAndScheduleSync(false);
        return;
      }

      const fixedTrigger = e.target.closest('.t1-fixed-act-trigger');
      if (fixedTrigger) {
        openFixedActPopover(fixedTrigger.dataset.fixedActRowId, fixedTrigger);
        return;
      }

      const delBtn = e.target.closest('.t1-del-row-btn');
      if (delBtn && global.AppFrame && typeof global.AppFrame.deleteStudentRow === 'function') {
        global.AppFrame.deleteStudentRow(getFrameContext(), delBtn.dataset.delRowId);
      }
    });

    on('tab1Tbody', 'input', (e) => {
      if (state.ws.locked) return;
      const tr = e.target.closest('tr');
      if (!tr) return;
      const row = (state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
      if (!row) return;

      const memoItem = e.target.dataset.memoItem;
      if (memoItem) {
        setItemMemo(row, memoItem, e.target.value);
        autoResizeTa(e.target);
        markDirtyAndScheduleSync(false);
        return;
      }

      const field = e.target.dataset.field;
      if (field) {
        row[field] = e.target.value;
        if (e.target.classList.contains('auto-ta')) autoResizeTa(e.target);
        markDirtyAndScheduleSync(false);
      }
    });

    on('tab1Tbody', 'change', (e) => {
      if (state.ws.locked) return;
      const tr = e.target.closest('tr');
      if (!tr) return;
      const row = (state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
      if (!row) return;
      const field = e.target.dataset.field;
      if (field) {
        row[field] = e.target.value;
        markDirtyAndScheduleSync(false);
      }
    });

    on('tab1Tbody', 'keydown', (e) => {
      const ctrl = e.target.closest('.t1-nav-input');
      if (!ctrl) return;
      if (e.altKey) {
        if (e.key === 'ArrowRight') { e.preventDefault(); moveGridFocus('#tab1Tbody', '.t1-nav-input', ctrl, 'nextCol'); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); moveGridFocus('#tab1Tbody', '.t1-nav-input', ctrl, 'prevCol'); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); moveGridFocus('#tab1Tbody', '.t1-nav-input', ctrl, 'downRow'); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); moveGridFocus('#tab1Tbody', '.t1-nav-input', ctrl, 'upRow'); return; }
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        moveGridFocus('#tab1Tbody', '.t1-nav-input', ctrl, e.shiftKey ? 'prevCol' : 'nextCol');
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        moveGridFocus('#tab1Tbody', '.t1-nav-input', ctrl, 'downRow');
      }
    });

    // 탭 2 상단 액션 버튼
    on('genSelectedAiBtn', 'click', () => {
      if (!global.AiEngine || typeof global.AiEngine.runBatchGeneration !== 'function') return;
      global.AiEngine.runBatchGeneration({
        state,
        guardLocked,
        showToast,
        setProgress,
        collectStudentMemos,
        buildRowInputSummary,
        callGasApi,
        nowKst,
        renderTab2,
        markDirtyAndScheduleSync
      }, true);
    });

    on('abortAiGenBtn', 'click', () => {
      state.abortAiRequested = true;
      showToast('⏹️ AI 작업 중단을 요청했습니다...', 'warn');
    });

    on('revalidateAllBtn', 'click', () => {
      revalidateAllTab2Rows(false);
      showToast('🛡️ 6중 재검증을 완료했습니다.', 'success');
    });

    on('autoRepairAllBtn', 'click', () => {
      if (!global.PhaseH || typeof global.PhaseH.runAutoRepairAll !== 'function') return;
      global.PhaseH.runAutoRepairAll(getRepairContext());
    });

    on('clearSelectedResultsBtn', 'click', () => {
      if (guardLocked('결과 지우기')) return;
      let cleared = 0;
      (state.ws.tab1Rows || []).forEach((r1, idx) => {
        if (r1._checked && state.ws.tab2Rows[idx]) {
          state.ws.tab2Rows[idx]['AI 중간 결과값'] = '';
          state.ws.tab2Rows[idx]['최종 출력본(교사 수정)'] = '';
          state.ws.tab2Rows[idx]['글자수'] = 0;
          state.ws.tab2Rows[idx]['나이스 바이트'] = 0;
          state.ws.tab2Rows[idx]['최종 수정일시'] = '';
          cleared++;
        }
      });
      revalidateAllTab2Rows(true);
      renderTab2();
      markDirtyAndScheduleSync(false);
      showToast(`🗑️ 선택 학생 ${cleared}명의 결과를 지웠습니다.`, 'info');
    });

    on('copyNeisAllBtn', 'click', copyNeisAll);
    on('exportExcelBtn', 'click', exportExcel);
    on('jumpNextIssueBtn', 'click', jumpToNextTab2Issue);

    on('selectAllTab2Chk', 'change', (e) => {
      const checked = e.target.checked;
      (state.ws.tab1Rows || []).forEach((r) => { r._checked = checked; });
      renderTab2();
    });

    on('tab2Tbody', 'change', (e) => {
      const chk = e.target.closest('.t2-row-chk');
      if (!chk) return;
      const r1 = (state.ws.tab1Rows || []).find((x) => x._id === chk.dataset.t2ChkId);
      if (r1) {
        r1._checked = chk.checked;
        if (global.AppFrame && typeof global.AppFrame.refreshBatchBar === 'function') {
          global.AppFrame.refreshBatchBar(getFrameContext());
        }
      }
    });

    on('tab2Tbody', 'dblclick', (e) => {
      const cell = e.target.closest('.t2-final-cell');
      if (!cell) return;
      if (guardLocked('최종 출력본 수정')) return;
      state.inlineEditId = cell.dataset.t2FinalId;
      renderTab2();
      setTimeout(() => {
        const ta = $('tab2Tbody') && $('tab2Tbody').querySelector(`[data-t2-edit-id="${state.inlineEditId}"]`);
        if (ta) { ta.focus(); const len = ta.value.length; ta.setSelectionRange(len, len); }
      }, 0);
    });

    on('tab2Tbody', 'keydown', (e) => {
      const finalCell = e.target.closest('.t2-final-cell');
      if (finalCell) {
        if (e.key === 'Tab') {
          e.preventDefault();
          moveGridFocus('#tab2Tbody', '.t2-final-cell', finalCell, e.shiftKey ? 'prevCol' : 'nextCol');
        } else if (e.key === 'Enter') {
          e.preventDefault();
          moveGridFocus('#tab2Tbody', '.t2-final-cell', finalCell, 'downRow');
        }
        return;
      }

      const editTa = e.target.closest('.t2-inline-ta');
      if (!editTa) return;
      const rowId = editTa.dataset.t2EditId;
      if (e.key === 'Escape') {
        e.preventDefault();
        commitInlineEdit(rowId, editTa.value, null);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        commitInlineEdit(rowId, editTa.value, e.shiftKey ? 'prev' : 'next');
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        commitInlineEdit(rowId, editTa.value, 'down');
      }
    });

    on('tab2Tbody', 'click', (e) => {
      const saveBtn = e.target.closest('.t2-inline-save');
      if (saveBtn) {
        const rowId = saveBtn.dataset.t2SaveId;
        const ta = $('tab2Tbody') && $('tab2Tbody').querySelector(`[data-t2-edit-id="${rowId}"]`);
        commitInlineEdit(rowId, ta ? ta.value : '', null);
        return;
      }

      const promoteBtn = e.target.closest('.t2-promote-btn');
      if (promoteBtn) {
        if (guardLocked('최종본 반영')) return;
        const rowId = promoteBtn.dataset.t2PromoteId;
        const r2 = (state.ws.tab2Rows || []).find((x) => x._id === rowId);
        if (!r2) return;
        const aiTxt = String(r2['AI 중간 결과값'] || '').trim();
        if (!aiTxt) return;
        commitInlineEdit(rowId, aiTxt, null);
        showToast('↩ AI 중간 결과값을 최종 출력본으로 옮겼습니다.', 'info');
        return;
      }

      const PH = global.PhaseH;
      if (!PH) return;
      const repairCtx = getRepairContext();

      const polishBtn = e.target.closest('.btn-h-polish');
      if (polishBtn && typeof PH.runAiPolishMode === 'function') {
        PH.runAiPolishMode(repairCtx, polishBtn.dataset.rowId, polishBtn.dataset.polishMode || 'refine');
        return;
      }

      const quickBtn = e.target.closest('.btn-h-quickfix');
      if (quickBtn && typeof PH.runRuleQuickFix === 'function') {
        PH.runRuleQuickFix(repairCtx, quickBtn.dataset.rowId, quickBtn.dataset.issueId);
        return;
      }

      const aiBtn = e.target.closest('.btn-h-airepair');
      if (aiBtn && typeof PH.runAiTargetedRepair === 'function') {
        PH.runAiTargetedRepair(repairCtx, aiBtn.dataset.rowId, aiBtn.dataset.issueId, false);
        return;
      }

      const rowBtn = e.target.closest('.btn-h-rowrepair');
      if (rowBtn && typeof PH.runRowHybridRepair === 'function') {
        PH.runRowHybridRepair(repairCtx, rowBtn.dataset.rowId, false);
        return;
      }

      const applyDiffBtn = e.target.closest('.btn-h-apply-diff');
      if (applyDiffBtn && typeof PH.applyPendingDiff === 'function') {
        PH.applyPendingDiff(repairCtx, applyDiffBtn.dataset.rowId);
        return;
      }

      const cancelDiffBtn = e.target.closest('.btn-h-cancel-diff');
      if (cancelDiffBtn && typeof PH.cancelPendingDiff === 'function') {
        PH.cancelPendingDiff(repairCtx, cancelDiffBtn.dataset.rowId);
        return;
      }

      const undoBtn = e.target.closest('.btn-h-undo-repair');
      if (undoBtn && typeof PH.undoLastRepair === 'function') {
        PH.undoLastRepair(repairCtx, undoBtn.dataset.rowId);
      }
    });

    // 탭 2 인라인 편집 중 입력칸 바깥 빈 영역 더블클릭 시 자동 저장 후 종료
    document.addEventListener('dblclick', (e) => {
      if (!state.inlineEditId) return;
      if (e.target.closest('.t2-inline-ta') || e.target.closest('.t2-final-cell') || e.target.closest('.t2-inline-save')) {
        return;
      }
      const activeId = state.inlineEditId;
      const ta = $('tab2Tbody') && $('tab2Tbody').querySelector(`[data-t2-edit-id="${activeId}"]`);
      commitInlineEdit(activeId, ta ? ta.value : '', null);
    });

    // 개별고정활동 다중 선택 팝오버 바깥 클릭 · Esc · 스크롤 · 리사이즈 시 안전 닫기
    document.addEventListener('mousedown', (e) => {
      if (!fixedActPopoverState.rowId) return;
      if (e.target.closest('#fixedActPopover') || e.target.closest('.t1-fixed-act-trigger')) return;
      closeFixedActPopover();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && fixedActPopoverState.rowId) {
        e.preventDefault();
        const prevTrigger = fixedActPopoverState.triggerEl;
        closeFixedActPopover();
        if (prevTrigger && typeof prevTrigger.focus === 'function') prevTrigger.focus();
      }
    });
    on('tab1ScrollBox', 'scroll', closeFixedActPopover);
    global.addEventListener('resize', closeFixedActPopover);

    // GAS · AI 연결 모달
    on('openConnModalBtn', 'click', () => {
      if ($('connGasUrlInput')) $('connGasUrlInput').value = state.conn.gasUrl || '';
      if ($('connTokenInput')) $('connTokenInput').value = state.conn.token || '';
      if ($('connAiEngineSelect')) $('connAiEngineSelect').value = state.conn.aiEngine || 'gemini_gas';
      if ($('connApiKeyInput')) $('connApiKeyInput').value = state.conn.apiKey || '';
      if ($('connModal')) $('connModal').classList.remove('hidden');
    });
    on('closeConnModalBtn', 'click', () => {
      if ($('connModal')) $('connModal').classList.add('hidden');
    });
    on('saveConnBtn', 'click', async () => {
      state.conn.gasUrl = $('connGasUrlInput') ? $('connGasUrlInput').value.trim() : '';
      state.conn.token = $('connTokenInput') ? $('connTokenInput').value.trim() : '';
      state.conn.aiEngine = ($('connAiEngineSelect') && $('connAiEngineSelect').value) || 'gemini_gas';
      state.conn.apiKey = $('connApiKeyInput') ? $('connApiKeyInput').value.trim() : '';
      saveLocal();
      if ($('connModal')) $('connModal').classList.add('hidden');
      if (global.SheetsSync && state.conn.gasUrl) {
        await global.SheetsSync.ping(getSyncContext(), { silent: false });
      } else {
        showToast('🔑 연결 설정을 로컬에 저장했습니다.', 'success');
      }
    });
    on('testConnBtn', 'click', async () => {
      state.conn.gasUrl = $('connGasUrlInput') ? $('connGasUrlInput').value.trim() : '';
      state.conn.token = $('connTokenInput') ? $('connTokenInput').value.trim() : '';
      state.conn.aiEngine = ($('connAiEngineSelect') && $('connAiEngineSelect').value) || 'gemini_gas';
      state.conn.apiKey = $('connApiKeyInput') ? $('connApiKeyInput').value.trim() : '';
      saveLocal();
      if (global.SheetsSync) {
        await global.SheetsSync.ping(getSyncContext(), { silent: false });
      }
    });

    // 미저장 구글시트 변경분 또는 AI 생성 진행 중 브라우저 닫기·새로고침 보호
    global.addEventListener('beforeunload', (e) => {
      const hasUnsaved = Boolean(
        global.SheetsSync &&
        typeof global.SheetsSync.hasUnsavedChanges === 'function' &&
        global.SheetsSync.hasUnsavedChanges()
      );
      if (hasUnsaved || state.isGeneratingAi) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  function init() {
    loadLocal();
    if ($('toggleGeneralMemoColChk')) {
      $('toggleGeneralMemoColChk').checked = Boolean(state.showGeneralMemoCol);
    }
    if (global.AppFrame && typeof global.AppFrame.mount === 'function') {
      global.AppFrame.mount(getFrameContext);
    }
    renderHeaderAndMeta();
    renderTab1();
    bindEvents();
    initTab2LayoutControls();
    if (global.AppFrame && typeof global.AppFrame.bindEvents === 'function') {
      global.AppFrame.bindEvents(getFrameContext);
    }
    if (global.FindReplace && typeof global.FindReplace.init === 'function') {
      global.FindReplace.init(getFrameContext);
    }
    if (global.NeisHelper && typeof global.NeisHelper.bindEvents === 'function') {
      global.NeisHelper.bindEvents(getFrameContext);
    }
    if (global.SheetsSync) {
      if (typeof global.SheetsSync.bindModalEvents === 'function') {
        global.SheetsSync.bindModalEvents(getSyncContext);
      }
      global.SheetsSync.refreshBadgeFromState();
      if (state.conn.gasUrl) {
        global.SheetsSync.ping(getSyncContext(), { silent: true });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
