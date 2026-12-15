/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 메인 앱 컨트롤러 (app.js)
 *
 * [역할]
 * - 전역 상태(state) 관리 및 각 모듈 컨텍스트(getSyncContext / getFrameContext / getRepairContext / getTab1Context / getTab2Context) 제공
 * - 상단 모드·학년·과목·서술밀도·평가항목 바(renderHeaderAndMeta) 및 뷰 전환(switchView) 제어
 * - 탭 1(Tab1Table) · 탭 2(Tab2Review) · Frame · EvalSetup · FindReplace · NeisHelper · SheetsSync 통합 연결
 * - window.ApiIO(통신·저장·복사·엑셀), 공용 그리드 이동(moveGridFocus), 연결 모달 및 닫기 보호 관리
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
        creativeArea: 'autonomy',
        creativeSubConfigs: {},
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
        clubName: '',
        clubActivityDesc: ''
      },
      tab1Rows: [],
      tab2Rows: []
    }
  };

  function normalizeWorkspaceMode(rawMode) {
    const m = String(rawMode || 'subject').trim();
    if (m === 'creative' || m === 'creative_auto_club' || m === 'creative_career') return 'creative';
    if (m === 'behavior') return 'behavior';
    return 'subject';
  }

  function inferCreativeAreaFromMeta(meta) {
    const m = meta || {};
    if (m.creativeArea === 'autonomy' || m.creativeArea === 'club' || m.creativeArea === 'career') {
      return m.creativeArea;
    }
    if (m.mode === 'creative_career') return 'career';
    return 'autonomy';
  }

  function normalizeLoadedWorkspaceMeta() {
    if (!state.ws || !state.ws.meta) return;
    const m = state.ws.meta;
    const rawMode = String(m.mode || 'subject').trim();
    m.mode = normalizeWorkspaceMode(rawMode);
    if (m.mode === 'creative') {
      m.creativeArea = inferCreativeAreaFromMeta({ ...m, mode: rawMode });
    } else if (!m.creativeArea) {
      m.creativeArea = 'autonomy';
    }
  }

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
      normalizeLoadedWorkspaceMeta();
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
  // 3. 테이블 휠 스크롤 보호 (탭 1 · 탭 2 공용)
  // =========================================================================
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

  function getTab1Context() {
    return {
      state,
      CREATIVE_DEFAULTS,
      showToast,
      guardLocked,
      markDirtyAndScheduleSync,
      getSyncContext,
      saveLocal,
      getFrameContext,
      getItemMemo,
      setItemMemo,
      sanitizeEvalItemsList,
      moveGridFocus
    };
  }

  function getTab2Context() {
    return {
      state,
      calcNeisBytes,
      nowKst,
      showToast,
      guardLocked,
      markDirtyAndScheduleSync,
      getSyncContext,
      saveLocal,
      getFrameContext,
      getRepairContext,
      moveGridFocus,
      revalidateAllTab2Rows,
      syncTab2RowsFromTab1,
      setProgress,
      collectStudentMemos,
      buildRowInputSummary,
      callGasApi,
      copyNeisAll,
      exportExcel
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
    if (global.AiEngine && typeof global.AiEngine.collectStudentMemos === 'function') {
      return global.AiEngine.collectStudentMemos(ws, r1);
    }
    const m = (ws && ws.meta) || {};
    const normMode = normalizeWorkspaceMode(m.mode);
    const out = [];
    if (!r1) return out;
    if (normMode === 'subject') {
      sanitizeEvalItemsList(m.items).forEach((it) => {
        const txt = getItemMemo(r1, it.name).trim();
        if (txt) out.push({ label: `${it.name} 메모`, text: txt });
      });
      const actMemo = String(r1['개별고정활동_메모'] || '').trim();
      if (actMemo) {
        out.push({ label: '수업 활동 관찰 메모', text: actMemo });
      }
    } else {
      sanitizeEvalItemsList(m.items).forEach((it) => {
        const txt = getItemMemo(r1, it.name).trim();
        if (txt) out.push({ label: `${it.name} 관찰`, text: txt });
      });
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
    const normMode = normalizeWorkspaceMode(m.mode);
    if (!r1) return '';
    if (normMode === 'subject') {
      const parts = sanitizeEvalItemsList(m.items).map((it) => {
        const memo = getItemMemo(r1, it.name).trim();
        return `${it.name}:${r1[it.name] || '미입력'}${memo ? `(${memo})` : ''}`;
      });
      const fixedAct = String(r1['개별고정활동'] || '').trim();
      const fixedActMemo = String(r1['개별고정활동_메모'] || '').trim();
      if (fixedAct && fixedAct !== '(자동 배정)') {
        parts.push(`활동:${fixedAct}${fixedActMemo ? `(${fixedActMemo})` : ''}`);
      } else if (fixedActMemo) {
        parts.push(`활동메모:${fixedActMemo}`);
      }
      if (String(r1['종합관찰메모'] || '').trim()) parts.push(`종합:${String(r1['종합관찰메모']).trim()}`);
      return parts.join(' | ');
    }
    const parts = [];
    sanitizeEvalItemsList(m.items).forEach((it) => {
      const lvl = String(r1[it.name] || '').trim();
      const memo = getItemMemo(r1, it.name).trim();
      if (!lvl && !memo) return;
      if (lvl && memo) parts.push(`${it.name}:${lvl}(${memo})`);
      else if (memo) parts.push(`${it.name}(${memo})`);
      else if (lvl) parts.push(`${it.name}:${lvl}`);
    });
    if (String(r1['종합관찰메모'] || '').trim()) parts.push(`종합:${String(r1['종합관찰메모']).trim()}`);
    return parts.length ? parts.join(' | ') : '관찰 기록 없음';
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
  // 5. 시트 섞임 방지 전환 가드 · 헤더 · 탭 위임 렌더링 · 그리드 포커스 · 뷰 전환
  // =========================================================================
  function hasEnteredEvalContent() {
    const ws = state.ws;
    if (!ws) return false;
    const rows1 = Array.isArray(ws.tab1Rows) ? ws.tab1Rows : [];
    const rows2 = Array.isArray(ws.tab2Rows) ? ws.tab2Rows : [];

    const hasTab2Output = rows2.some((r2) =>
      String(r2['AI 중간 결과값'] || '').trim() ||
      String(r2['최종 출력본(교사 수정)'] || '').trim()
    );
    if (hasTab2Output) return true;

    const items = sanitizeEvalItemsList((ws.meta && ws.meta.items) || []);
    return rows1.some((r1) => {
      if (String(r1['종합관찰메모'] || '').trim()) return true;
      if (String(r1['개별고정활동'] || '').trim() || String(r1['개별고정활동_메모'] || '').trim()) return true;
      return items.some((it) => {
        const lvl = String(r1[it.name] || '').trim();
        const memo = getItemMemo(r1, it.name).trim();
        return Boolean(lvl || memo);
      });
    });
  }

  function shouldGuardModeOrAreaSwitch() {
    const isLinked = Boolean(
      global.SheetsSync &&
      typeof global.SheetsSync.isLinked === 'function' &&
      global.SheetsSync.isLinked()
    );
    return isLinked || hasEnteredEvalContent();
  }

  function getDefaultItemsForMode(mode, creativeArea = 'autonomy') {
    const normMode = normalizeWorkspaceMode(mode);
    if (normMode === 'creative') {
      const spec = typeof WR.getCreativeAreaSpec === 'function'
        ? WR.getCreativeAreaSpec(creativeArea)
        : null;
      if (spec && Array.isArray(spec.defaultItems) && spec.defaultItems.length) {
        return spec.defaultItems.map((it, idx) => ({
          id: it.id || `it_${creativeArea}_${idx + 1}`,
          name: it.name,
          category: it.category || '과정·기능'
        }));
      }
      return [
        { id: 'it_autonomy_1', name: '학급 자치·역할 수행', category: '가치·태도' },
        { id: 'it_autonomy_2', name: '학급 행사·계기교육 참여', category: '과정·기능' }
      ];
    }
    if (normMode === 'behavior') {
      const behDefaults = Array.isArray(WR.BEHAVIOR_DEFAULT_ITEMS) && WR.BEHAVIOR_DEFAULT_ITEMS.length
        ? WR.BEHAVIOR_DEFAULT_ITEMS
        : [
            { id: 'it_beh_1', name: '기본 생활 습관', category: '가치·태도' },
            { id: 'it_beh_2', name: '수업 태도·발표', category: '과정·기능' },
            { id: 'it_beh_3', name: '교우 관계·배려', category: '가치·태도' }
          ];
      return behDefaults.map((it, idx) => ({
        id: it.id || `it_beh_${idx + 1}`,
        name: it.name,
        category: it.category || '가치·태도'
      }));
    }
    return [
      { id: 'it_1', name: '듣기·말하기', category: '과정·기능' },
      { id: 'it_2', name: '읽기·쓰기', category: '지식·이해' }
    ];
  }

  function syncCreativeSubConfigItems(meta) {
    if (!meta || normalizeWorkspaceMode(meta.mode) !== 'creative') return;
    const area = inferCreativeAreaFromMeta(meta);
    if (!meta.creativeSubConfigs || typeof meta.creativeSubConfigs !== 'object') {
      meta.creativeSubConfigs = {};
    }
    const prev = meta.creativeSubConfigs[area] || {};
    meta.creativeSubConfigs[area] = {
      ...prev,
      items: sanitizeEvalItemsList(meta.items)
    };
  }

  function openNewEvalModalWithGuard(targetMode, targetCreativeArea) {
    const isLinked = Boolean(
      global.SheetsSync &&
      typeof global.SheetsSync.isLinked === 'function' &&
      global.SheetsSync.isLinked()
    );
    if (global.EvalSetup && typeof global.EvalSetup.openEvalSetupModal === 'function') {
      global.EvalSetup.openEvalSetupModal(getFrameContext(), {
        startInNewTab: true,
        targetMode,
        targetCreativeArea
      });
    } else if (global.AppFrame && typeof global.AppFrame.openEvalSetupModal === 'function') {
      global.AppFrame.openEvalSetupModal(getFrameContext());
    }
    showToast(
      isLinked
        ? '🛡️ 기존 연동 시트와 섞이지 않도록 [✨ 새 평가 만들기] 창을 열었습니다. 새 시트를 생성해 시작해 주세요.'
        : '🛡️ 기존 입력 자료 보호를 위해 [✨ 새 평가 만들기] 창을 열었습니다. 데이터 준비 방식을 선택해 주세요.',
      'info'
    );
  }

  function handleModeSwitch(rawTargetMode) {
    const targetMode = normalizeWorkspaceMode(rawTargetMode);
    const m = state.ws.meta;
    const currentMode = normalizeWorkspaceMode(m.mode);
    if (targetMode === currentMode) return;

    if (shouldGuardModeOrAreaSwitch()) {
      openNewEvalModalWithGuard(
        targetMode,
        targetMode === 'creative' ? (m.creativeArea || 'autonomy') : undefined
      );
      return;
    }

    if (guardLocked('모드 변경')) return;

    m.mode = targetMode;
    if (targetMode === 'creative') {
      const area = inferCreativeAreaFromMeta(m);
      m.creativeArea = area;
      const subCfg = m.creativeSubConfigs && m.creativeSubConfigs[area];
      const subItems = subCfg && Array.isArray(subCfg.items) ? sanitizeEvalItemsList(subCfg.items) : [];
      m.items = subItems.length ? subItems : getDefaultItemsForMode('creative', area);
      syncCreativeSubConfigItems(m);
    } else {
      m.items = getDefaultItemsForMode(targetMode);
    }

    renderHeaderAndMeta();
    renderTab1();
    markDirtyAndScheduleSync(false);
  }

  function handleCreativeAreaSwitch(targetArea) {
    if (targetArea !== 'autonomy' && targetArea !== 'club' && targetArea !== 'career') return;
    const m = state.ws.meta;
    if (normalizeWorkspaceMode(m.mode) !== 'creative') return;
    const currentArea = inferCreativeAreaFromMeta(m);
    if (targetArea === currentArea) return;

    if (shouldGuardModeOrAreaSwitch()) {
      openNewEvalModalWithGuard('creative', targetArea);
      return;
    }

    if (guardLocked('창체 영역 변경')) return;

    syncCreativeSubConfigItems(m);
    m.creativeArea = targetArea;
    const nextSubCfg = m.creativeSubConfigs && m.creativeSubConfigs[targetArea];
    const nextItems = nextSubCfg && Array.isArray(nextSubCfg.items) ? sanitizeEvalItemsList(nextSubCfg.items) : [];
    m.items = nextItems.length ? nextItems : getDefaultItemsForMode('creative', targetArea);
    syncCreativeSubConfigItems(m);

    renderHeaderAndMeta();
    renderTab1();
    markDirtyAndScheduleSync(false);
  }

  function renderHeaderAndMeta() {
    const m = state.ws.meta;
    const normMode = normalizeWorkspaceMode(m.mode);
    m.mode = normMode;

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = normalizeWorkspaceMode(btn.dataset.mode) === normMode;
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

    const isSubject = normMode === 'subject';
    const isCreative = normMode === 'creative';

    if ($('subjectConfigBar')) $('subjectConfigBar').classList.remove('hidden');
    if ($('subjectWrap')) $('subjectWrap').classList.toggle('hidden', !isSubject);
    if ($('creativeAreaQuickBar')) $('creativeAreaQuickBar').classList.toggle('hidden', !isCreative);

    if (isCreative) {
      const activeArea = inferCreativeAreaFromMeta(m);
      m.creativeArea = activeArea;
      document.querySelectorAll('.quick-creative-area-btn').forEach((btn) => {
        const act = btn.dataset.quickCreativeArea === activeArea;
        btn.className = `quick-creative-area-btn px-2 py-1 rounded-lg text-[11px] transition ${
          act
            ? 'font-extrabold bg-emerald-600 text-white shadow-sm'
            : 'font-bold bg-slate-100 text-slate-700 hover:bg-slate-200'
        }`;
      });
    }

    const itemsLabelEl = $('itemsBarLabel');
    if (itemsLabelEl) {
      itemsLabelEl.textContent = normMode === 'creative'
        ? '활동·항목:'
        : normMode === 'behavior'
          ? '관찰항목:'
          : '평가항목:';
    }

    const newItemInp = $('newItemInput');
    if (newItemInp) {
      newItemInp.placeholder = normMode === 'creative'
        ? '새 활동·항목명 입력'
        : normMode === 'behavior'
          ? '새 관찰항목명 입력'
          : '새 평가항목명 입력';
    }

    if ($('gradeSelect')) $('gradeSelect').value = String(m.grade || 3);
    if ($('densitySelect')) $('densitySelect').value = String(m.narrativeDensity || 'standard');

    const subjSel = $('subjectSelect');
    if (subjSel && isSubject) {
      const list = typeof WR.getSubjectsForGrade === 'function'
        ? WR.getSubjectsForGrade(m.grade || 3)
        : ['국어', '수학', '사회', '도덕', '과학', '체육', '음악', '미술', '영어'];
      const chosen = list.includes(m.subject) ? m.subject : list[0];
      m.subject = chosen;
      subjSel.innerHTML = list.map((s) => `<option value="${escapeHtml(s)}" ${s === chosen ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
    }

    const chipBox = $('itemsChipList');
    if (chipBox) {
      const cleanItems = (global.Tab1Table && typeof global.Tab1Table.getEffectiveTab1Items === 'function')
        ? global.Tab1Table.getEffectiveTab1Items(getTab1Context(), m)
        : sanitizeEvalItemsList(m.items);
      m.items = cleanItems;
      const chipStyle = normMode === 'creative'
        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
        : normMode === 'behavior'
          ? 'bg-amber-50 border-amber-200 text-amber-800'
          : 'bg-indigo-50 border-indigo-200 text-indigo-800';
      const delBtnStyle = normMode === 'creative'
        ? 'text-emerald-600 hover:text-rose-600'
        : normMode === 'behavior'
          ? 'text-amber-600 hover:text-rose-600'
          : 'text-indigo-500 hover:text-rose-600';
      chipBox.innerHTML = cleanItems.map((it, i) => `
        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold ${chipStyle}">
          <span>${escapeHtml(it.name)}</span>
          ${cleanItems.length > 1 ? `<button type="button" data-del-item-idx="${i}" title="항목 삭제" class="del-item-chip-btn font-extrabold ${delBtnStyle}">×</button>` : ''}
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
    if (global.Tab1Table && typeof global.Tab1Table.renderTab1 === 'function') {
      global.Tab1Table.renderTab1(getTab1Context());
    }
  }

  function renderTab2() {
    if (global.Tab2Review && typeof global.Tab2Review.renderTab2 === 'function') {
      global.Tab2Review.renderTab2(getTab2Context());
    }
  }

  function addStudentRow() {
    if (global.Tab1Table && typeof global.Tab1Table.addStudentRow === 'function') {
      global.Tab1Table.addStudentRow(getTab1Context());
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

  function switchView(tabName) {
    if (global.Tab1Table && typeof global.Tab1Table.closeFixedActPopover === 'function') {
      global.Tab1Table.closeFixedActPopover();
    }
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

  // =========================================================================
  // 6. 상단 공용 이벤트 바인딩 및 앱 초기화(init)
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
        handleModeSwitch(btn.dataset.mode || 'subject');
      });
    });

    document.querySelectorAll('.quick-creative-area-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleCreativeAreaSwitch(btn.dataset.quickCreativeArea || 'autonomy');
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
      if (guardLocked('항목 추가')) return;
      const inp = $('newItemInput');
      const name = inp ? inp.value.trim() : '';
      if (!name) return showToast('추가할 항목명을 입력해 주세요.', 'warn');
      if (!isValidEvalItemName(name)) return showToast('메타·제어 열 이름은 항목으로 추가할 수 없습니다.', 'warn');
      if ((state.ws.meta.items || []).some((it) => it.name === name)) {
        return showToast('이미 같은 이름의 항목이 있습니다.', 'warn');
      }
      const cats = ['지식·이해', '과정·기능', '가치·태도'];
      state.ws.meta.items.push({
        id: `it_${Date.now()}`,
        name,
        category: cats[state.ws.meta.items.length % cats.length]
      });
      syncCreativeSubConfigItems(state.ws.meta);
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
      if (guardLocked('항목 삭제')) return;
      if ((state.ws.meta.items || []).length <= 1) {
        return showToast('항목은 최소 1개 이상 필요합니다.', 'warn');
      }
      state.ws.meta.items.splice(Number(btn.dataset.delItemIdx), 1);
      syncCreativeSubConfigItems(state.ws.meta);
      renderHeaderAndMeta();
      renderTab1();
      markDirtyAndScheduleSync(false);
    });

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
    if (global.Tab1Table && typeof global.Tab1Table.bindEvents === 'function') {
      global.Tab1Table.bindEvents(getTab1Context);
    }
    if (global.Tab2Review && typeof global.Tab2Review.bindEvents === 'function') {
      global.Tab2Review.bindEvents(getTab2Context);
    }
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
