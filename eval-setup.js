/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 평가 설정 마법사 독립 모듈 (eval-setup.js)
 *
 * [역할]
 * - 평가 설정·새 시트 마법사 모달(#evalSetupModal) 전담 (frame.js에서 독립 분리)
 * - 상단 2탭 전환: [📝 현재 시트 수정] ↔ [✨ 새 평가 만들기] (1번 학급 정보 유지, 2~4번 즉시 정돈)
 * - 2~4번 일괄 비우기 · 섹션별 개별 비우기 · 과목 변경 1클릭 비우기 배너 · [↩ 되돌리기] 안전망
 * - 2022 개정 교육과정 공백 포함 공식 영역명('수와 연산', '도형과 측정' 등) 정확한 칩 토글 지원
 * - 평가항목 순서 변경(⋮⋮ 드래그 앤 드롭 · ▲/▼ 이동 버튼) 및 원클릭 정렬(📚 영역순 · 🔤 가나다순)
 * - 새 시트 생성 시 3단 데이터 격리·초기화, 이전 시트 자동 마감(Flush), 실패 시 롤백, 탭 1 자동 전환
 */
(function (global) {
  'use strict';

  const FALLBACK_CREATIVE_DEFAULTS = {
    clubName: '창의탐구동아리',
    clubActivityDesc: '주제 탐구 및 협력 활동 참여',
    autonomyLevels: ['적극 참여', '성실 참여', '참여'],
    careerLevels: ['적극 탐색', '성실 탐색', '탐색'],
    behaviorChips: ['협동심', '배려', '책임감', '성실성'],
    growthTypes: ['없음', '태도 변화', '관계 개선', '자기주도 성장']
  };

  const ITEM_CATEGORIES = Object.freeze(['지식·이해', '과정·기능', '가치·태도']);

  const CATEGORY_SORT_ORDER = Object.freeze({
    '지식·이해': 0,
    '과정·기능': 1,
    '가치·태도': 2
  });

  const NEW_SHEET_DATA_MODE_LABELS = Object.freeze({
    roster_only: '👥 명단만 유지 · 이전 평가·AI 결과 초기화',
    empty: '📄 완전히 빈 시트로 시작 (명단 포함 전체 비우기)',
    clone_current: '📋 현재 화면 입력·결과 그대로 복제'
  });

  const MAX_UNDO_STACK = 15;

  // 모달 세션 내부 상태
  const setupState = {
    activeTab: 'edit',       // 'edit' (현재 시트 수정) | 'new' (새 평가 만들기)
    lastSubject: '',         // 과목 변경 감지용 직전 과목명
    items: [],               // 가변 평가항목 초안 [{ id, oldName, name, category }]
    activities: [],          // 수업 활동 풀 초안 [string]
    editTabCache: null,      // 탭 전환 시 현재 시트 수정 초안 임시 보관
    newTabCache: null,       // 탭 전환 시 새 평가 만들기 초안 임시 보관
    undoStack: [],           // 비우기·정렬·순서변경 되돌리기 스택
    dragFromIdx: -1          // 드래그 앤 드롭 시작 인덱스
  };

  let boundEvents = false;
  let ctxResolver = null;

  // =========================================================================
  // 1. 공용 헬퍼
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') return ctxOrGetter();
    if (ctxOrGetter) return ctxOrGetter;
    return typeof ctxResolver === 'function' ? ctxResolver() : null;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getWR() {
    return global.WritingRules || {};
  }

  function getCreativeDefaults(ctx) {
    if (ctx && ctx.CREATIVE_DEFAULTS) return ctx.CREATIVE_DEFAULTS;
    const wr = getWR();
    return wr.CREATIVE_DEFAULTS || FALLBACK_CREATIVE_DEFAULTS;
  }

  function getModeLabelInfo(mode) {
    const map = {
      subject: { icon: '📘', label: '교과 수행평가', cls: 'bg-indigo-100 text-indigo-800' },
      creative_auto_club: { icon: '🌱', label: '창체(자율·동아리)', cls: 'bg-emerald-100 text-emerald-800' },
      creative_career: { icon: '🧭', label: '창체(진로)', cls: 'bg-sky-100 text-sky-800' },
      behavior: { icon: '💛', label: '행동특성·종합의견', cls: 'bg-amber-100 text-amber-800' }
    };
    return map[mode] || map.subject;
  }

  function cloneItems(list) {
    return (Array.isArray(list) ? list : []).map((it, idx) => ({
      id: (it && it.id) || `it_${Date.now()}_${idx}`,
      oldName: (it && it.oldName) || '',
      name: (it && it.name) || '',
      category: (it && it.category) || '지식·이해'
    }));
  }

  function createBlankItem(idx = 0) {
    return {
      id: `it_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      oldName: '',
      name: '',
      category: ITEM_CATEGORIES[idx % ITEM_CATEGORIES.length]
    };
  }

  function createEmptyStudentRow(ctx, no, name, seq = 0) {
    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    const cd = getCreativeDefaults(ctx);
    return {
      _id: `stu_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 7)}`,
      _checked: true,
      '번호': no,
      '이름': name,
      '개별고정활동': '',
      '자율·자치 참여도': cd.autonomyLevels[0] || '적극 참여',
      '동아리명': m.clubName || cd.clubName,
      '성장·변화 유형': cd.growthTypes[0] || '없음',
      '종합관찰메모': ''
    };
  }

  // =========================================================================
  // 2. 공백 포함 2022 개정 영역명 칩 토큰 파서 ('수와 연산', '도형과 측정' 보호)
  // =========================================================================
  function parseDomainTokens(rawStr, knownDomains = []) {
    const src = String(rawStr || '').trim();
    if (!src) return [];

    // 쉼표(,)가 포함되어 있으면 쉼표 기준으로 정확히 분리
    if (src.includes(',')) {
      return Array.from(new Set(
        src.split(',').map((s) => s.trim()).filter(Boolean)
      ));
    }

    // 쉼표가 없는 경우: 전체 문자열이 공식 영역명과 정확히 일치하면 그대로 1개 토큰으로 유지
    if (knownDomains.includes(src)) {
      return [src];
    }

    // 과거 공백 구분 입력('문법 문학' 등)과 공백 포함 영역명('수와 연산 도형과 측정') 모두 안전 분해
    const matched = [];
    let rest = src;
    const sortedKnown = [...knownDomains].sort((a, b) => b.length - a.length);

    sortedKnown.forEach((dom) => {
      if (dom && rest.includes(dom)) {
        matched.push(dom);
        rest = rest.split(dom).join(' ').replace(/\s+/g, ' ').trim();
      }
    });

    if (matched.length > 0) {
      if (rest) {
        rest.split(/\s+/).filter(Boolean).forEach((tok) => matched.push(tok));
      }
      return Array.from(new Set(matched));
    }

    return [src];
  }

  // =========================================================================
  // 3. 스냅샷 · 되돌리기(Undo) · 탭별 초안 캐시 관리
  // =========================================================================
  function captureDraftSnapshot(label = '') {
    return {
      label,
      shortTitle: $('setupShortTitleInput') ? $('setupShortTitleInput').value : '',
      subject: $('setupSubjectSelect') ? $('setupSubjectSelect').value : '',
      domain: $('setupDomainInput') ? $('setupDomainInput').value : '',
      achievementStandard: $('setupAchievementTa') ? $('setupAchievementTa').value : '',
      evalCriteria: $('setupEvalCriteriaInput') ? $('setupEvalCriteriaInput').value : '',
      clubName: $('setupClubNameInput') ? $('setupClubNameInput').value : '',
      clubActivityDesc: $('setupClubDescInput') ? $('setupClubDescInput').value : '',
      items: cloneItems(setupState.items),
      activities: [...setupState.activities]
    };
  }

  function applyDraftSnapshot(snap, ctx, options = {}) {
    if (!snap) return;
    if ($('setupShortTitleInput')) $('setupShortTitleInput').value = snap.shortTitle || '';
    if ($('setupDomainInput')) $('setupDomainInput').value = snap.domain || '';
    if ($('setupAchievementTa')) $('setupAchievementTa').value = snap.achievementStandard || '';
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = snap.evalCriteria || '';
    if ($('setupClubNameInput')) $('setupClubNameInput').value = snap.clubName || '';
    if ($('setupClubDescInput')) $('setupClubDescInput').value = snap.clubActivityDesc || '';

    setupState.items = cloneItems(snap.items);
    if (!setupState.items.length) setupState.items = [createBlankItem(0)];
    setupState.activities = Array.isArray(snap.activities) ? [...snap.activities] : [];

    const keepSubject = Boolean(options.keepCurrentSubject);
    const subjToUse = keepSubject
      ? ($('setupSubjectSelect') ? $('setupSubjectSelect').value : snap.subject)
      : (snap.subject || ($('setupSubjectSelect') ? $('setupSubjectSelect').value : ''));

    renderSetupSubjectsAndDomains(subjToUse);
    setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : subjToUse;
    renderSetupItemsList();
    renderSetupActivitiesChips();
    updateSetupTabPreview(ctx);
  }

  function pushUndoSnapshot(label) {
    setupState.undoStack.push(captureDraftSnapshot(label));
    if (setupState.undoStack.length > MAX_UNDO_STACK) {
      setupState.undoStack.shift();
    }
    updateUndoButton();
  }

  function updateUndoButton() {
    const btn = $('setupUndoBtn');
    if (!btn) return;
    const count = setupState.undoStack.length;
    btn.disabled = count === 0;
    btn.classList.toggle('hidden', count === 0);
    btn.textContent = count > 1 ? `↩ 되돌리기 (${count})` : '↩ 되돌리기';
  }

  function hasNonEmptySection2to4(ctx) {
    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    if (m.mode !== 'subject') {
      const c1 = $('setupClubNameInput') ? $('setupClubNameInput').value.trim() : '';
      const c2 = $('setupClubDescInput') ? $('setupClubDescInput').value.trim() : '';
      return Boolean(c1 || c2);
    }
    const dom = $('setupDomainInput') ? $('setupDomainInput').value.trim() : '';
    const ach = $('setupAchievementTa') ? $('setupAchievementTa').value.trim() : '';
    const crit = $('setupEvalCriteriaInput') ? $('setupEvalCriteriaInput').value.trim() : '';
    const hasItems = setupState.items.some((it) => String(it.name || '').trim());
    const hasActs = setupState.activities.length > 0;
    return Boolean(dom || ach || crit || hasItems || hasActs);
  }

  function hideSubjectChangeBanner() {
    const banner = $('setupSubjectChangeBanner');
    if (banner) banner.classList.add('hidden');
  }

  function showSubjectChangeBanner(nextSubject) {
    const banner = $('setupSubjectChangeBanner');
    const txt = $('setupSubjectChangeText');
    if (!banner || !txt) return;
    txt.innerHTML = `과목이 <strong class="text-indigo-900">${escapeHtml(nextSubject)}</strong>(으)로 변경되었습니다. 이전 과목의 2~4번 내용(영역·성취기준·항목·활동)을 비울까요?`;
    banner.classList.remove('hidden');
  }

  // =========================================================================
  // 4. 모달 HTML 템플릿 빌더 (안 A 2탭 · 비우기 · 정렬 · 3단 데이터 격리)
  // =========================================================================
  function buildEvalSetupModalHtml() {
    return `
  <div id="evalSetupModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
      <!-- 헤더 -->
      <div class="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-white">
        <div class="space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <span id="setupModeBadge" class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[11px] font-extrabold">📘 교과 수행평가</span>
            <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">🛡️ 바깥 클릭·ESC 닫힘 방지</span>
          </div>
          <h2 class="text-base sm:text-lg font-extrabold text-slate-900">평가 설정 · 2022 개정 영역 · 가변 항목 · 활동 풀</h2>
        </div>
        <button type="button" id="closeEvalSetupModalBtn" class="px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800">✕ 닫기</button>
      </div>

      <!-- 상단 2탭 전환 바 (안 A) + 일괄 비우기 & 되돌리기 -->
      <div class="px-6 py-2.5 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div class="inline-flex items-center p-1 rounded-2xl bg-slate-200/75 gap-1">
          <button type="button" id="setupTabEditBtn" data-setup-tab="edit" class="setup-mode-tab px-3.5 py-1.5 rounded-xl font-extrabold bg-white text-indigo-700 shadow-sm transition">📝 현재 시트 수정</button>
          <button type="button" id="setupTabNewBtn" data-setup-tab="new" class="setup-mode-tab px-3.5 py-1.5 rounded-xl font-bold text-slate-600 hover:text-slate-900 transition">✨ 새 평가 만들기</button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" id="setupUndoBtn" disabled class="hidden px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-extrabold transition">↩ 되돌리기</button>
          <button type="button" id="setupClearAll2to4Btn" title="1번 학급 정보는 유지하고 2~4번 내용만 한 번에 비웁니다" class="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold transition">🧹 2~4번 일괄 비우기</button>
        </div>
      </div>

      <!-- 본문 스크롤 영역 -->
      <div class="p-6 overflow-y-auto space-y-6 text-xs flex-1">
        <!-- 탭 모드 안내 띠 -->
        <div id="setupTabGuideBar" class="p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 text-[11px] font-bold text-indigo-900 flex flex-wrap items-center justify-between gap-2">
          <span id="setupTabGuideText">📝 현재 열려 있는 시트의 평가 설정을 수정합니다. 기존 학생 입력과 평가항목 변경 이관이 유지됩니다.</span>
        </div>

        <!-- 1. 기본 학급 정보 (고정 유지 영역) -->
        <section class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-800">1. 기본 학급 정보 <span class="ml-1 text-[11px] font-semibold text-slate-400">(일괄 비우기 시에도 유지됨)</span></h3>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div class="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white">
              <select id="setupYearSelect" class="flex-1 px-3 py-2.5 font-extrabold text-slate-800 bg-white focus:outline-none">
                <option value="2025">2025</option>
                <option value="2026">2026</option>
                <option value="2027">2027</option>
                <option value="2028">2028</option>
              </select>
              <span class="px-2.5 py-2.5 bg-slate-50 border-l border-slate-200 text-[11px] font-bold text-slate-500">학년도</span>
            </div>
            <div class="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white">
              <select id="setupSemesterSelect" class="flex-1 px-3 py-2.5 font-extrabold text-slate-800 bg-white focus:outline-none">
                <option value="1">1</option>
                <option value="2">2</option>
              </select>
              <span class="px-2.5 py-2.5 bg-slate-50 border-l border-slate-200 text-[11px] font-bold text-slate-500">학기</span>
            </div>
            <div class="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white">
              <select id="setupGradeSelect" class="flex-1 px-3 py-2.5 font-extrabold text-slate-800 bg-white focus:outline-none">
                <option value="1">1</option><option value="2">2</option><option value="3">3</option>
                <option value="4">4</option><option value="5">5</option><option value="6">6</option>
              </select>
              <span class="px-2.5 py-2.5 bg-slate-50 border-l border-slate-200 text-[11px] font-bold text-slate-500">학년</span>
            </div>
            <div class="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white">
              <input id="setupClassInput" type="number" min="1" max="30" value="1" class="w-full px-3 py-2.5 font-extrabold text-slate-800 bg-white focus:outline-none" />
              <span class="px-2.5 py-2.5 bg-slate-50 border-l border-slate-200 text-[11px] font-bold text-slate-500">반</span>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
            <div class="sm:col-span-5">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">단축 시트 제목 (비우면 자동 생성)</label>
              <input id="setupShortTitleInput" type="text" placeholder="예: 문법 문항, 수와 연산, 1학기 행발" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800" />
            </div>
            <div class="sm:col-span-7 p-3 rounded-2xl bg-indigo-50/80 border border-indigo-100 space-y-1">
              <div class="flex flex-wrap items-center gap-2 text-[11px]">
                <span class="font-bold text-indigo-700">📄 탭 1:</span>
                <span id="setupTabPreviewA" class="font-extrabold text-indigo-950">1-A. 평가</span>
                <span class="text-slate-300">|</span>
                <span class="font-bold text-violet-700">✨ 탭 2:</span>
                <span id="setupTabPreviewB" class="font-extrabold text-violet-950">1-B. 평가</span>
              </div>
              <p id="setupMetaSummaryHint" class="text-[10px] text-slate-500">학년도·학기·학년·반·성취기준·활동 풀은 숨김 시트(_APP_META)에 안전하게 함께 보관됩니다.</p>
            </div>
          </div>
        </section>

        <!-- 2. 과목 · 2022 개정 공식 영역 · 성취기준 -->
        <section id="setupSubjectSection" class="space-y-3 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-800">2. 과목 · 2022 개정 공식 영역 · 성취기준</h3>
            <button type="button" id="setupClearSec2Btn" class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 2번 비우기</button>
          </div>

          <!-- 과목 변경 시 1클릭 비우기 안내 배너 -->
          <div id="setupSubjectChangeBanner" class="hidden p-3 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex items-center gap-1.5 text-amber-900 font-bold">
              <span>💡</span>
              <span id="setupSubjectChangeText">과목이 변경되었습니다. 이전 과목의 2~4번 내용을 비울까요?</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" id="setupSubjectBannerClearBtn" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-extrabold">🧹 2~4번 비우기</button>
              <button type="button" id="setupSubjectBannerKeepBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold">유지</button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div class="sm:col-span-4">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">과목 (학년군 자동 필터)</label>
              <select id="setupSubjectSelect" class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-extrabold text-slate-800 bg-white"></select>
            </div>
            <div class="sm:col-span-8">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">평가영역 (아래 칩 클릭 또는 쉼표로 구분 입력)</label>
              <input id="setupDomainInput" type="text" placeholder="예: 수와 연산, 도형과 측정" class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-bold text-slate-800" />
            </div>
          </div>

          <div id="setupDomainChips" class="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-wrap gap-1.5"></div>

          <div class="space-y-2">
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">성취기준 (선택 · AI 생성 프롬프트에 자동 반영)</label>
              <textarea id="setupAchievementTa" rows="2" placeholder="예: [2국04-02] 소리와 표기가 다를 수 있음을 알고 단어를 바르게 읽고 쓴다." class="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs leading-relaxed"></textarea>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">평가기준 핵심 요약 (선택)</label>
              <input id="setupEvalCriteriaInput" type="text" placeholder="예: 겹받침이 있는 낱말을 바르게 읽고 쓰기" class="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs" />
            </div>
          </div>
        </section>

        <!-- 2(창체·행발 전용) -->
        <section id="setupCreativeSection" class="hidden space-y-3 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-800">2. 창체 · 행발 기본 설정</h3>
            <button type="button" id="setupClearCreativeBtn" class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 비우기</button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">기본 동아리명 (자율·동아리 모드용)</label>
              <input id="setupClubNameInput" type="text" placeholder="예: 창의탐구동아리" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">동아리 기본 활동 설명</label>
              <input id="setupClubDescInput" type="text" placeholder="예: 주제 탐구 및 협력 활동 참여" class="w-full border border-slate-300 rounded-xl px-3 py-2" />
            </div>
          </div>
        </section>

        <!-- 3. 가변 평가항목 (드래그·▲▼ 순서 변경 + 영역순·가나다순 정렬) -->
        <section id="setupItemsSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-800">3. 가변 평가항목 (1~N개 · 드래그 또는 화살표로 순서 변경)</h3>
              <p class="text-[11px] text-slate-500">A번(첫 항목)을 가장 핵심 평가항목으로 올려두면 탭 1 열 배치와 AI 서술 흐름이 깔끔하게 정렬됩니다.</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" id="setupSortCategoryBtn" title="지식·이해 → 과정·기능 → 가치·태도 순으로 자동 정렬" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-slate-700 text-[11px] font-bold transition">📚 영역순</button>
              <button type="button" id="setupSortAlphaBtn" title="평가항목명 가나다순 정렬 (다시 누르면 역순)" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-slate-700 text-[11px] font-bold transition">🔤 가나다순</button>
              <button type="button" id="setupClearSec3Btn" title="기존 항목을 지우고 빈 A 항목 1개만 남김" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 항목 초기화</button>
              <button type="button" id="setupAddItemBtn" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-extrabold transition">+ 항목 추가</button>
            </div>
          </div>
          <div id="setupItemsList" class="space-y-2"></div>
        </section>

        <!-- 4. 수업 활동 풀 -->
        <section id="setupActivitiesSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-800">4. 수업 활동 풀 (AI 생성 시 학생별 자동 분산 배정)</h3>
              <p class="text-[11px] text-slate-500">쉼표(,)로 여러 활동을 한 번에 추가할 수 있습니다. (예: 동화책 읽기, 낱말 카드 놀이, 짝 받아쓰기)</p>
            </div>
            <button type="button" id="setupClearSec4Btn" class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 활동 비우기</button>
          </div>
          <div class="flex gap-2">
            <input id="setupNewActivityInput" type="text" placeholder="수업 활동명 입력 (쉼표로 여러 개 구분 가능)" class="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs" />
            <button type="button" id="setupAddActivityBtn" class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold whitespace-nowrap">+ 활동 추가</button>
          </div>
          <div id="setupActivitiesChips" class="flex flex-wrap gap-1.5 min-h-[28px]"></div>
        </section>

        <!-- 5. 새 시트 생성 시 데이터 준비 방식 (새 평가 만들기 탭에서 강조 표시) -->
        <section id="setupDataIsolationSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-800">5. 새 시트 생성 시 데이터 준비 방식</h3>
            <span class="text-[11px] text-slate-500 font-semibold">[현재 시트에 설정만 적용] 버튼에는 영향을 주지 않습니다.</span>
          </div>

          <div id="setupLocalDataHint" class="hidden p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
            💡 아직 구글시트에 연동되지 않은 로컬 입력 자료가 있습니다. 지금 화면의 자료를 그대로 새 시트에 저장하려면 <strong>3번(복제)</strong>을 선택해 주세요.
          </div>

          <div class="grid grid-cols-1 gap-2">
            <label class="flex items-start gap-2.5 p-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 hover:bg-indigo-50 cursor-pointer transition">
              <input type="radio" name="setupNewSheetDataMode" value="roster_only" checked class="mt-0.5 accent-indigo-600" />
              <div class="space-y-0.5">
                <div class="font-extrabold text-slate-900">1. 👥 명단(번호·이름)만 유지하고 이전 평가·AI 결과 초기화 <span class="ml-1 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px]">기본 추천</span></div>
                <div class="text-[11px] text-slate-600">같은 반에서 다른 과목·새 평가를 시작할 때 권장합니다. 이전 성취도·관찰메모·AI 결과·최종 출력본을 모두 비워 섞임을 원천 차단합니다.</div>
              </div>
            </label>

            <label class="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition">
              <input type="radio" name="setupNewSheetDataMode" value="empty" class="mt-0.5 accent-indigo-600" />
              <div class="space-y-0.5">
                <div class="font-extrabold text-slate-900">2. 📄 완전히 빈 시트로 시작 (명단 포함 전체 비우기)</div>
                <div class="text-[11px] text-slate-600">학생 행을 0명으로 비운 백지 시트를 만듭니다. 새 학기나 다른 학급 명단을 새로 붙여넣을 때 적합합니다.</div>
              </div>
            </label>

            <label class="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition">
              <input type="radio" name="setupNewSheetDataMode" value="clone_current" class="mt-0.5 accent-indigo-600" />
              <div class="space-y-0.5">
                <div class="font-extrabold text-slate-900">3. 📋 현재 화면의 입력·결과 그대로 복제해 새 시트로 저장</div>
                <div class="text-[11px] text-slate-600">로컬에서 먼저 작업해 둔 입력·AI 결과를 처음으로 구글시트에 저장하거나 현재 시트를 복제 백업할 때 사용합니다.</div>
              </div>
            </label>
          </div>
        </section>
      </div>

      <!-- 하단 푸터 -->
      <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
        <div id="setupDataModeFooterHint" class="text-[11px] font-extrabold text-indigo-700">
          새 시트 방식: 👥 명단만 유지 · 이전 평가·AI 결과 초기화
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="cancelEvalSetupBtn" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold">취소</button>
          <button type="button" id="applyEvalSetupLocalBtn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">💾 현재 시트에 설정만 적용</button>
          <button type="button" id="confirmEvalSetupCreateBtn" class="px-5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold">✅ 확인 및 새 시트 만들기</button>
        </div>
      </div>
    </div>
  </div>`;
  }

  // =========================================================================
  // 5. 탭 전환 UI · 미리보기 · 영역 칩 · 항목 리스트 · 활동 풀 렌더링
  // =========================================================================
  function getSelectedNewSheetDataMode() {
    const checked = document.querySelector('input[name="setupNewSheetDataMode"]:checked');
    return (checked && checked.value) || 'roster_only';
  }

  function setSelectedNewSheetDataMode(mode) {
    const target = document.querySelector(`input[name="setupNewSheetDataMode"][value="${mode}"]`);
    if (target) target.checked = true;
    updateSetupDataModeFooterHint();
  }

  function updateSetupDataModeFooterHint() {
    const el = $('setupDataModeFooterHint');
    if (!el) return;
    if (setupState.activeTab === 'edit') {
      el.textContent = '📝 현재 시트 수정 모드 · 기존 학생 데이터와 항목명 이관이 보존됩니다.';
      return;
    }
    const mode = getSelectedNewSheetDataMode();
    el.textContent = `새 시트 방식: ${NEW_SHEET_DATA_MODE_LABELS[mode] || NEW_SHEET_DATA_MODE_LABELS.roster_only}`;
  }

  function renderSetupTabModeUI() {
    const isNew = setupState.activeTab === 'new';
    const editTabBtn = $('setupTabEditBtn');
    const newTabBtn = $('setupTabNewBtn');
    const guideBar = $('setupTabGuideBar');
    const guideText = $('setupTabGuideText');
    const sec5 = $('setupDataIsolationSection');
    const applyBtn = $('applyEvalSetupLocalBtn');
    const createBtn = $('confirmEvalSetupCreateBtn');

    if (editTabBtn) {
      editTabBtn.className = `setup-mode-tab px-3.5 py-1.5 rounded-xl transition ${
        !isNew ? 'font-extrabold bg-white text-indigo-700 shadow-sm' : 'font-bold text-slate-600 hover:text-slate-900'
      }`;
    }
    if (newTabBtn) {
      newTabBtn.className = `setup-mode-tab px-3.5 py-1.5 rounded-xl transition ${
        isNew ? 'font-extrabold bg-indigo-600 text-white shadow-sm' : 'font-bold text-slate-600 hover:text-slate-900'
      }`;
    }
    if (guideBar && guideText) {
      if (isNew) {
        guideBar.className = 'p-2.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-[11px] font-bold text-emerald-900 flex flex-wrap items-center justify-between gap-2';
        guideText.textContent = '✨ 새 평가 만들기 모드입니다. 1번 학급 정보는 유지되고 2~4번이 깔끔하게 비워졌습니다. 새 과목·평가항목을 입력해 새 시트를 만들어 보세요.';
      } else {
        guideBar.className = 'p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 text-[11px] font-bold text-indigo-900 flex flex-wrap items-center justify-between gap-2';
        guideText.textContent = '📝 현재 열려 있는 시트의 설정을 수정합니다. 항목 순서를 바꾸거나 오타를 고쳐도 기존 학생 점수와 메모가 그대로 보존됩니다.';
      }
    }

    if (sec5) sec5.classList.toggle('hidden', !isNew);

    if (applyBtn && createBtn) {
      if (isNew) {
        applyBtn.className = 'px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold';
        createBtn.className = 'px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm';
      } else {
        applyBtn.className = 'px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm';
        createBtn.className = 'px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold';
      }
    }

    updateSetupDataModeFooterHint();
  }

  function switchSetupTab(targetTab, ctx) {
    if (targetTab !== 'edit' && targetTab !== 'new') return;
    if (setupState.activeTab === targetTab) return;

    hideSubjectChangeBanner();

    if (targetTab === 'new') {
      // 현재 시트 수정 초안을 안전하게 보관
      setupState.editTabCache = captureDraftSnapshot('현재 시트 초안');
      setupState.activeTab = 'new';

      if (setupState.newTabCache) {
        applyDraftSnapshot(setupState.newTabCache, ctx);
      } else {
        // 처음 '새 평가 만들기' 탭 진입 시 1번(학급)·과목은 유지하고 2~4번 깔끔하게 비움
        const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
        applyDraftSnapshot({
          shortTitle: '',
          subject: curSubj,
          domain: '',
          achievementStandard: '',
          evalCriteria: '',
          clubName: '',
          clubActivityDesc: '',
          items: [createBlankItem(0)],
          activities: []
        }, ctx, { keepCurrentSubject: true });
      }
    } else {
      // 새 평가 작성 중이던 초안도 임시 보관하여 실수 전환 방지
      setupState.newTabCache = captureDraftSnapshot('새 평가 초안');
      setupState.activeTab = 'edit';

      if (setupState.editTabCache) {
        applyDraftSnapshot(setupState.editTabCache, ctx);
      }
    }

    renderSetupTabModeUI();
  }

  function hasMeaningfulWorkspaceContent(ctx) {
    const ws = ctx && ctx.state && ctx.state.ws;
    if (!ws) return false;
    const rows1 = Array.isArray(ws.tab1Rows) ? ws.tab1Rows : [];
    const rows2 = Array.isArray(ws.tab2Rows) ? ws.tab2Rows : [];
    const hasTab2Text = rows2.some((r) =>
      String(r['AI 중간 결과값'] || '').trim() || String(r['최종 출력본(교사 수정)'] || '').trim()
    );
    if (hasTab2Text) return true;
    const items = (ws.meta && Array.isArray(ws.meta.items)) ? ws.meta.items : [];
    return rows1.some((r) => {
      if (String(r['종합관찰메모'] || '').trim()) return true;
      return items.some((it) => {
        const lv = String(r[it.name] || '').trim();
        const memo = typeof ctx.getItemMemo === 'function' ? ctx.getItemMemo(r, it.name).trim() : '';
        return Boolean(lv || memo);
      });
    });
  }

  function updateSetupLocalDataHint(ctx) {
    const hintEl = $('setupLocalDataHint');
    if (!hintEl) return;
    const isLinked = Boolean(global.SheetsSync && typeof global.SheetsSync.isLinked === 'function' && global.SheetsSync.isLinked());
    const showHint = !isLinked && hasMeaningfulWorkspaceContent(ctx);
    hintEl.classList.toggle('hidden', !showHint);
  }

  function computeSetupShortTitle(ctx) {
    const manual = $('setupShortTitleInput') ? $('setupShortTitleInput').value.trim() : '';
    if (manual) return manual;

    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    if (m.mode === 'creative_auto_club') return '창체 자율동아리';
    if (m.mode === 'creative_career') return '창체 진로';
    if (m.mode === 'behavior') return '행동특성 종합의견';

    const subj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : (m.subject || '교과');
    const dom = $('setupDomainInput') ? $('setupDomainInput').value.trim() : '';
    const firstItem = (setupState.items && setupState.items[0] && setupState.items[0].name)
      ? setupState.items[0].name.trim().slice(0, 12)
      : '';
    return [subj, dom || firstItem || '수행평가'].filter(Boolean).join(' ').slice(0, 26);
  }

  function updateSetupTabPreview(ctx) {
    const nextNo = (global.SheetsSync && global.SheetsSync.getState)
      ? (global.SheetsSync.getState().nextPairNo || 1)
      : 1;
    const shortTitle = computeSetupShortTitle(ctx);
    const prevA = $('setupTabPreviewA');
    const prevB = $('setupTabPreviewB');
    if (prevA) prevA.textContent = `${nextNo}-A. ${shortTitle}`;
    if (prevB) prevB.textContent = `${nextNo}-B. ${shortTitle}`;
  }

  function renderSetupSubjectsAndDomains(preferredSubject) {
    const wr = getWR();
    const grade = Number($('setupGradeSelect') ? $('setupGradeSelect').value : 3) || 3;
    const subjects = typeof wr.getSubjectsForGrade === 'function'
      ? wr.getSubjectsForGrade(grade)
      : ['국어', '수학', '사회', '과학'];

    const subjSel = $('setupSubjectSelect');
    if (!subjSel) return;

    const chosen = subjects.includes(preferredSubject) ? preferredSubject : subjects[0];
    subjSel.innerHTML = subjects.map((s) =>
      `<option value="${escapeHtml(s)}" ${s === chosen ? 'selected' : ''}>${escapeHtml(s)}</option>`
    ).join('');

    const domains = typeof wr.getDomainsForSubjectAndGrade === 'function'
      ? wr.getDomainsForSubjectAndGrade(chosen, grade)
      : [];
    const curTokens = parseDomainTokens($('setupDomainInput') ? $('setupDomainInput').value : '', domains);

    const chipsBox = $('setupDomainChips');
    if (chipsBox) {
      if (!domains.length) {
        chipsBox.innerHTML = '<span class="text-[11px] text-slate-400">선택한 과목의 공식 영역이 없습니다. 위 입력칸에 직접 입력해 주세요.</span>';
      } else {
        chipsBox.innerHTML = domains.map((d) => {
          const active = curTokens.includes(d);
          const cls = active
            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
            : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50 hover:border-indigo-300';
          return `<button type="button" data-domain-chip="${escapeHtml(d)}" class="setup-domain-chip px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${cls}">${active ? '✓ ' : '+ '}${escapeHtml(d)}</button>`;
        }).join('');
      }
    }
  }

  function renderSetupItemsList() {
    const listEl = $('setupItemsList');
    if (!listEl) return;
    const total = setupState.items.length;

    listEl.innerHTML = setupState.items.map((it, idx) => {
      const letter = String.fromCharCode(65 + (idx % 26));
      const isFirst = idx === 0;
      const isLast = idx === total - 1;
      return `<div data-item-row-idx="${idx}" draggable="false" class="setup-item-row flex flex-wrap sm:flex-nowrap items-center gap-1.5 p-2 rounded-2xl border border-slate-200 bg-slate-50/70 transition-all">
        <span data-drag-handle="${idx}" title="잡고 위아래로 드래그하여 순서 변경" class="setup-item-drag-handle select-none cursor-grab active:cursor-grabbing px-1.5 py-1 text-slate-400 hover:text-indigo-600 font-black text-sm leading-none shrink-0">⋮⋮</span>
        <span class="w-7 h-7 rounded-xl bg-indigo-100 text-indigo-800 font-black flex items-center justify-center shrink-0">${letter}</span>
        <input type="text" data-setup-item-idx="${idx}" value="${escapeHtml(it.name || '')}" placeholder="평가항목 내용 입력 (예: 두 자리 수의 덧셈의 계산 원리)" class="setup-item-name flex-1 min-w-[180px] border border-slate-300 rounded-xl px-3 py-2 bg-white font-bold text-slate-800 focus:border-indigo-400 focus:outline-none" />
        <select data-setup-cat-idx="${idx}" class="setup-item-cat border border-slate-300 rounded-xl px-2.5 py-2 bg-white font-bold text-slate-700 shrink-0">
          ${ITEM_CATEGORIES.map((c) => `<option value="${c}" ${it.category === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <div class="inline-flex items-center gap-0.5 shrink-0">
          <button type="button" data-move-item-up="${idx}" ${isFirst ? 'disabled' : ''} title="위로 이동" class="setup-item-up w-7 h-8 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-30 disabled:hover:bg-white text-slate-600 text-[10px] font-black transition">▲</button>
          <button type="button" data-move-item-down="${idx}" ${isLast ? 'disabled' : ''} title="아래로 이동" class="setup-item-down w-7 h-8 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-30 disabled:hover:bg-white text-slate-600 text-[10px] font-black transition">▼</button>
        </div>
        <button type="button" data-del-setup-item="${idx}" title="항목 삭제" class="setup-item-del w-7 h-8 rounded-lg text-rose-500 hover:bg-rose-50 font-extrabold shrink-0 transition">×</button>
      </div>`;
    }).join('');
  }

  function renderSetupActivitiesChips() {
    const box = $('setupActivitiesChips');
    if (!box) return;
    if (!setupState.activities.length) {
      box.innerHTML = '<span class="text-[11px] text-slate-400">등록된 수업 활동이 없습니다. 활동을 추가하면 AI 생성 시 학생별로 자동 분산 배정됩니다.</span>';
      return;
    }
    box.innerHTML = setupState.activities.map((act, idx) => `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
        <span>${escapeHtml(act)}</span>
        <button type="button" data-del-setup-act="${idx}" class="setup-act-del text-emerald-600 hover:text-rose-600 font-extrabold">×</button>
      </span>
    `).join('');
  }

  // =========================================================================
  // 6. 비우기 · 평가항목 이동 · 정렬 액션
  // =========================================================================
  function clearSection2to4All(ctx, reasonLabel = '2~4번 일괄 비우기') {
    pushUndoSnapshot(reasonLabel);
    hideSubjectChangeBanner();

    if ($('setupShortTitleInput')) $('setupShortTitleInput').value = '';
    if ($('setupDomainInput')) $('setupDomainInput').value = '';
    if ($('setupAchievementTa')) $('setupAchievementTa').value = '';
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = '';
    if ($('setupClubNameInput')) $('setupClubNameInput').value = '';
    if ($('setupClubDescInput')) $('setupClubDescInput').value = '';

    setupState.items = [createBlankItem(0)];
    setupState.activities = [];

    const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
    renderSetupSubjectsAndDomains(curSubj);
    renderSetupItemsList();
    renderSetupActivitiesChips();
    updateSetupTabPreview(ctx);

    if (ctx && ctx.showToast) {
      ctx.showToast('🧹 1번 학급 정보는 유지하고 2~4번 내용을 깔끔하게 비웠습니다. (실수 시 [↩ 되돌리기])', 'info');
    }
  }

  function clearSection2Only(ctx) {
    pushUndoSnapshot('2번 영역·성취기준 비우기');
    hideSubjectChangeBanner();
    if ($('setupDomainInput')) $('setupDomainInput').value = '';
    if ($('setupAchievementTa')) $('setupAchievementTa').value = '';
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = '';
    const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
    renderSetupSubjectsAndDomains(curSubj);
    updateSetupTabPreview(ctx);
    if (ctx && ctx.showToast) ctx.showToast('🧹 2번(영역·성취기준·평가기준)을 비웠습니다.', 'info');
  }

  function clearSection3ItemsOnly(ctx) {
    pushUndoSnapshot('3번 평가항목 초기화');
    setupState.items = [createBlankItem(0)];
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
    const firstInp = $('setupItemsList') && $('setupItemsList').querySelector('.setup-item-name');
    if (firstInp) firstInp.focus();
    if (ctx && ctx.showToast) ctx.showToast('🧹 평가항목을 초기화했습니다. A 항목부터 새로 입력해 주세요.', 'info');
  }

  function clearSection4ActivitiesOnly(ctx) {
    if (!setupState.activities.length) return;
    pushUndoSnapshot('4번 수업 활동 비우기');
    setupState.activities = [];
    renderSetupActivitiesChips();
    if (ctx && ctx.showToast) ctx.showToast('🧹 수업 활동 풀을 모두 비웠습니다.', 'info');
  }

  function moveSetupItem(fromIdx, toIdx, ctx) {
    const len = setupState.items.length;
    if (fromIdx < 0 || fromIdx >= len || toIdx < 0 || toIdx >= len || fromIdx === toIdx) return;
    pushUndoSnapshot('평가항목 순서 이동');
    const [moved] = setupState.items.splice(fromIdx, 1);
    setupState.items.splice(toIdx, 0, moved);
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
  }

  function sortSetupItemsByCategory(ctx) {
    if (setupState.items.length <= 1) return;
    pushUndoSnapshot('영역순 정렬');
    const indexed = setupState.items.map((it, i) => ({ it, i }));
    indexed.sort((a, b) => {
      const aEmpty = !String(a.it.name || '').trim();
      const bEmpty = !String(b.it.name || '').trim();
      if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
      const oa = Object.prototype.hasOwnProperty.call(CATEGORY_SORT_ORDER, a.it.category) ? CATEGORY_SORT_ORDER[a.it.category] : 3;
      const ob = Object.prototype.hasOwnProperty.call(CATEGORY_SORT_ORDER, b.it.category) ? CATEGORY_SORT_ORDER[b.it.category] : 3;
      if (oa !== ob) return oa - ob;
      return a.i - b.i;
    });
    setupState.items = indexed.map((x) => x.it);
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
    if (ctx && ctx.showToast) ctx.showToast('📚 지식·이해 → 과정·기능 → 가치·태도 순으로 정렬했습니다.', 'info');
  }

  function sortSetupItemsAlphabetically(ctx) {
    if (setupState.items.length <= 1) return;
    pushUndoSnapshot('가나다순 정렬');

    const nonEmpty = setupState.items.filter((it) => String(it.name || '').trim());
    const empties = setupState.items.filter((it) => !String(it.name || '').trim());

    // 이미 가나다 오름차순이면 내림차순으로 전환
    let isAlreadyAsc = true;
    for (let i = 1; i < nonEmpty.length; i++) {
      if (nonEmpty[i - 1].name.trim().localeCompare(nonEmpty[i].name.trim(), 'ko') > 0) {
        isAlreadyAsc = false;
        break;
      }
    }

    const dir = isAlreadyAsc ? -1 : 1;
    nonEmpty.sort((a, b) => dir * a.name.trim().localeCompare(b.name.trim(), 'ko'));
    setupState.items = [...nonEmpty, ...empties];
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
    if (ctx && ctx.showToast) {
      ctx.showToast(dir === 1 ? '🔤 평가항목을 가나다순으로 정렬했습니다.' : '🔤 평가항목을 가나다 역순으로 정렬했습니다.', 'info');
    }
  }

  function undoLastSetupAction(ctx) {
    if (!setupState.undoStack.length) return;
    const snap = setupState.undoStack.pop();
    updateUndoButton();
    hideSubjectChangeBanner();
    applyDraftSnapshot(snap, ctx);
    if (ctx && ctx.showToast) {
      ctx.showToast(`↩ '${snap.label || '직전 작업'}' 이전 상태로 되돌렸습니다.`, 'info');
    }
  }

  // =========================================================================
  // 7. 모달 열기 · 유효성 검증 · 메타 반영 · 새 시트 생성/격리
  // =========================================================================
  function openEvalSetupModal(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (!$('evalSetupModal')) mount(ctx);

    const m = ctx.state.ws.meta || {};
    const info = getModeLabelInfo(m.mode);
    const badge = $('setupModeBadge');
    if (badge) {
      badge.className = `inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${info.cls}`;
      badge.textContent = `${info.icon} ${info.label}`;
    }

    // 모달 세션 상태 초기화
    setupState.activeTab = 'edit';
    setupState.editTabCache = null;
    setupState.newTabCache = null;
    setupState.undoStack = [];
    setupState.dragFromIdx = -1;
    updateUndoButton();
    hideSubjectChangeBanner();

    if ($('setupYearSelect')) $('setupYearSelect').value = String(m.year || new Date().getFullYear());
    if ($('setupSemesterSelect')) $('setupSemesterSelect').value = String(m.semester || 2);
    if ($('setupGradeSelect')) $('setupGradeSelect').value = String(m.grade || 3);
    if ($('setupClassInput')) $('setupClassInput').value = String(m.classNo || 1);
    if ($('setupShortTitleInput')) $('setupShortTitleInput').value = String(m.shortTitle || '');
    if ($('setupDomainInput')) $('setupDomainInput').value = String(m.domain || '');
    if ($('setupAchievementTa')) $('setupAchievementTa').value = String(m.achievementStandard || '');
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = String(m.evalCriteria || '');

    const cd = getCreativeDefaults(ctx);
    if ($('setupClubNameInput')) $('setupClubNameInput').value = String(m.clubName || cd.clubName);
    if ($('setupClubDescInput')) $('setupClubDescInput').value = String(m.clubActivityDesc || cd.clubActivityDesc);

    const isSubj = m.mode === 'subject';
    if ($('setupSubjectSection')) $('setupSubjectSection').classList.toggle('hidden', !isSubj);
    if ($('setupItemsSection')) $('setupItemsSection').classList.toggle('hidden', !isSubj);
    if ($('setupActivitiesSection')) $('setupActivitiesSection').classList.toggle('hidden', !isSubj);
    if ($('setupCreativeSection')) $('setupCreativeSection').classList.toggle('hidden', isSubj);

    setupState.items = (Array.isArray(m.items) && m.items.length
      ? m.items
      : [{ id: 'it_1', name: '평가항목 1', category: '지식·이해' }]
    ).map((it, idx) => ({
      id: it.id || `it_${Date.now()}_${idx}`,
      oldName: it.name || '',
      name: it.name || '',
      category: it.category || '지식·이해'
    }));

    setupState.activities = Array.isArray(m.activities) ? [...m.activities] : [];

    // 새 시트 데이터 준비 방식 안전 기본값(명단만 유지 · 이전 평가 초기화)
    setSelectedNewSheetDataMode('roster_only');
    updateSetupLocalDataHint(ctx);

    renderSetupSubjectsAndDomains(m.subject || '국어');
    setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : (m.subject || '국어');
    renderSetupItemsList();
    renderSetupActivitiesChips();
    renderSetupTabModeUI();
    updateSetupTabPreview(ctx);

    if ($('evalSetupModal')) $('evalSetupModal').classList.remove('hidden');

    // GAS가 연결되어 있으면 최신 다음 순번(nextPairNo) 조용히 동기화
    if (global.SheetsSync && ctx.state.conn && ctx.state.conn.gasUrl) {
      const syncCtx = typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : ctx;
      global.SheetsSync.ping(syncCtx, { silent: true }).then((res) => {
        if (res && res.ok) updateSetupTabPreview(ctx);
      });
    }
  }

  function validateEvalSetupDraft(ctx) {
    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    if (m.mode === 'subject') {
      const cleanedItems = setupState.items
        .map((it) => ({ ...it, name: String(it.name || '').trim() }))
        .filter((it) => it.name);
      if (!cleanedItems.length) {
        if (ctx.showToast) ctx.showToast('평가항목 이름을 최소 1개 이상 입력해 주세요.', 'warn');
        const firstInp = $('setupItemsList') && $('setupItemsList').querySelector('.setup-item-name');
        if (firstInp) firstInp.focus();
        return false;
      }
      // 중복 항목명 확인
      const seen = new Set();
      for (let i = 0; i < cleanedItems.length; i++) {
        if (seen.has(cleanedItems[i].name)) {
          if (ctx.showToast) ctx.showToast(`중복된 평가항목명('${cleanedItems[i].name}')이 있습니다. 구분되게 입력해 주세요.`, 'warn');
          return false;
        }
        seen.add(cleanedItems[i].name);
      }
    }
    return true;
  }

  function applyEvalSetupDraftToMeta(ctx, options = {}) {
    const migrateItems = options.migrateItems !== false;
    const skipRender = Boolean(options.skipRender);
    const ws = ctx.state.ws;
    const m = ws.meta;

    if (!validateEvalSetupDraft(ctx)) return false;

    m.year = Number($('setupYearSelect') ? $('setupYearSelect').value : m.year) || new Date().getFullYear();
    m.semester = Number($('setupSemesterSelect') ? $('setupSemesterSelect').value : m.semester) || 2;
    m.grade = Number($('setupGradeSelect') ? $('setupGradeSelect').value : m.grade) || 3;
    m.classNo = Math.max(1, Number($('setupClassInput') ? $('setupClassInput').value : m.classNo) || 1);
    m.shortTitle = $('setupShortTitleInput') ? $('setupShortTitleInput').value.trim() : '';

    if (m.mode === 'subject') {
      const cleanedItems = setupState.items
        .map((it) => ({ ...it, name: String(it.name || '').trim() }))
        .filter((it) => it.name);

      // 현재 시트 수정(또는 복제) 시에만 항목명 변경에 따른 기존 학생 성취도·메모 이관 수행
      if (migrateItems) {
        cleanedItems.forEach((it) => {
          if (it.oldName && it.oldName !== it.name) {
            (ws.tab1Rows || []).forEach((row) => {
              if (Object.prototype.hasOwnProperty.call(row, it.oldName) && !Object.prototype.hasOwnProperty.call(row, it.name)) {
                row[it.name] = row[it.oldName];
                delete row[it.oldName];
              }
              const oldMemoKey = `${it.oldName}_메모`;
              const newMemoKey = `${it.name}_메모`;
              if (Object.prototype.hasOwnProperty.call(row, oldMemoKey) && !Object.prototype.hasOwnProperty.call(row, newMemoKey)) {
                row[newMemoKey] = row[oldMemoKey];
                delete row[oldMemoKey];
              }
            });
          }
        });
      }

      m.subject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : m.subject;
      m.domain = $('setupDomainInput') ? $('setupDomainInput').value.trim() : '';
      m.achievementStandard = $('setupAchievementTa') ? $('setupAchievementTa').value.trim() : '';
      m.evalCriteria = $('setupEvalCriteriaInput') ? $('setupEvalCriteriaInput').value.trim() : '';
      m.items = cleanedItems.map((it) => ({ id: it.id, name: it.name, category: it.category || '지식·이해' }));
      m.activities = [...setupState.activities];
    } else {
      const cd = getCreativeDefaults(ctx);
      m.clubName = ($('setupClubNameInput') ? $('setupClubNameInput').value.trim() : '') || cd.clubName;
      m.clubActivityDesc = ($('setupClubDescInput') ? $('setupClubDescInput').value.trim() : '') || cd.clubActivityDesc;
    }

    if (!skipRender) {
      if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
    }
    return true;
  }

  /**
   * 새 시트 준비 모드(roster_only | empty | clone_current)에 따라 브라우저 메모리를 안전하게 격리·초기화
   */
  function resetWorkspaceRowsForNewSheet(ctx, dataMode) {
    const ws = ctx.state.ws;
    const prevRows = Array.isArray(ws.tab1Rows) ? ws.tab1Rows : [];
    let keptRosterCount = prevRows.length;

    if (dataMode === 'roster_only') {
      ws.tab1Rows = prevRows.map((r, idx) => {
        const no = r['번호'] !== undefined && r['번호'] !== '' ? r['번호'] : idx + 1;
        const name = String(r['이름'] || '').trim();
        return createEmptyStudentRow(ctx, no, name, idx);
      });
      ws.tab2Rows = [];
      keptRosterCount = ws.tab1Rows.length;
    } else if (dataMode === 'empty') {
      ws.tab1Rows = [];
      ws.tab2Rows = [];
      keptRosterCount = 0;
    }

    ws.locked = false;
    if (typeof ctx.state.workspaceEpoch === 'number') {
      ctx.state.workspaceEpoch += 1;
    }
    ctx.state.inlineEditId = null;
    if (ctx.state.pendingRepairDiffs) ctx.state.pendingRepairDiffs = {};
    if (ctx.state.repairUndoMap) ctx.state.repairUndoMap = {};

    if (global.AppFrame && typeof global.AppFrame.resetBatchUndoState === 'function') {
      global.AppFrame.resetBatchUndoState();
    }

    return keptRosterCount;
  }

  function switchToTab1AfterNewSheet(ctx) {
    const tab1Btn = $('switchTab1Btn');
    if (tab1Btn) {
      tab1Btn.click();
    } else if (ctx && typeof ctx.renderTab1 === 'function') {
      ctx.renderTab1();
    }
  }

  // =========================================================================
  // 8. DOM 마운트 및 이벤트 바인딩 (1회 안전 등록)
  // =========================================================================
  function mount(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    if ($('evalSetupModal')) return;
    const mountHost = $('frameModalsMount') || document.body;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildEvalSetupModalHtml().trim();
    if (wrapper.firstElementChild) {
      mountHost.appendChild(wrapper.firstElementChild);
    }
  }

  function bindEvents(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    mount(ctxResolver);
    if (boundEvents) return;
    boundEvents = true;

    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    // 모달 열기 / 닫기
    on('openEvalSetupModalBtn', 'click', () => openEvalSetupModal(resolveCtx()));
    on('closeEvalSetupModalBtn', 'click', () => {
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
    });
    on('cancelEvalSetupBtn', 'click', () => {
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
    });

    // 상단 2탭 전환 (현재 시트 수정 ↔ 새 평가 만들기)
    on('setupTabEditBtn', 'click', () => switchSetupTab('edit', resolveCtx()));
    on('setupTabNewBtn', 'click', () => switchSetupTab('new', resolveCtx()));

    // 비우기 & 되돌리기
    on('setupClearAll2to4Btn', 'click', () => clearSection2to4All(resolveCtx(), '2~4번 일괄 비우기'));
    on('setupUndoBtn', 'click', () => undoLastSetupAction(resolveCtx()));
    on('setupClearSec2Btn', 'click', () => clearSection2Only(resolveCtx()));
    on('setupClearCreativeBtn', 'click', () => {
      pushUndoSnapshot('창체·행발 설정 비우기');
      if ($('setupClubNameInput')) $('setupClubNameInput').value = '';
      if ($('setupClubDescInput')) $('setupClubDescInput').value = '';
      const ctx = resolveCtx();
      if (ctx && ctx.showToast) ctx.showToast('🧹 창체·행발 설정 입력칸을 비웠습니다.', 'info');
    });
    on('setupClearSec3Btn', 'click', () => clearSection3ItemsOnly(resolveCtx()));
    on('setupClearSec4Btn', 'click', () => clearSection4ActivitiesOnly(resolveCtx()));

    // 과목 변경 안내 배너 버튼
    on('setupSubjectBannerClearBtn', 'click', () => clearSection2to4All(resolveCtx(), '과목 변경 후 2~4번 비우기'));
    on('setupSubjectBannerKeepBtn', 'click', () => hideSubjectChangeBanner());

    // 5번 데이터 준비 방식 라디오 변경
    on('setupDataIsolationSection', 'change', (e) => {
      if (e.target && e.target.name === 'setupNewSheetDataMode') {
        updateSetupDataModeFooterHint();
      }
    });

    // 1번 기본 학급 정보 변경 -> 시트명 미리보기 갱신
    ['setupYearSelect', 'setupSemesterSelect', 'setupClassInput', 'setupShortTitleInput'].forEach((id) => {
      on(id, 'input', () => updateSetupTabPreview(resolveCtx()));
      on(id, 'change', () => updateSetupTabPreview(resolveCtx()));
    });

    on('setupGradeSelect', 'change', () => {
      const prevSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
      renderSetupSubjectsAndDomains(prevSubj);
      setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
      updateSetupTabPreview(resolveCtx());
    });

    on('setupSubjectSelect', 'change', () => {
      const ctx = resolveCtx();
      const nextSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
      const changed = Boolean(setupState.lastSubject && nextSubj && setupState.lastSubject !== nextSubj);
      setupState.lastSubject = nextSubj;
      renderSetupSubjectsAndDomains(nextSubj);
      updateSetupTabPreview(ctx);
      if (changed && hasNonEmptySection2to4(ctx)) {
        showSubjectChangeBanner(nextSubj);
      } else {
        hideSubjectChangeBanner();
      }
    });

    on('setupDomainInput', 'input', () => {
      renderSetupSubjectsAndDomains($('setupSubjectSelect') ? $('setupSubjectSelect').value : '');
      updateSetupTabPreview(resolveCtx());
    });

    // 2022 개정 영역 칩 토글 (공백 포함 영역명 완벽 지원)
    on('setupDomainChips', 'click', (e) => {
      const btn = e.target.closest('.setup-domain-chip');
      if (!btn || !$('setupDomainInput')) return;
      const wr = getWR();
      const grade = Number($('setupGradeSelect') ? $('setupGradeSelect').value : 3) || 3;
      const subj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
      const knownDomains = typeof wr.getDomainsForSubjectAndGrade === 'function'
        ? wr.getDomainsForSubjectAndGrade(subj, grade)
        : [];
      const chipVal = btn.dataset.domainChip;
      const tokens = parseDomainTokens($('setupDomainInput').value, knownDomains);
      const idx = tokens.indexOf(chipVal);
      if (idx >= 0) tokens.splice(idx, 1);
      else tokens.push(chipVal);
      $('setupDomainInput').value = tokens.join(', ');
      renderSetupSubjectsAndDomains(subj);
      updateSetupTabPreview(resolveCtx());
    });

    // 3번 평가항목 추가 · 정렬 · 수정 · 이동(▲/▼) · 삭제
    on('setupSortCategoryBtn', 'click', () => sortSetupItemsByCategory(resolveCtx()));
    on('setupSortAlphaBtn', 'click', () => sortSetupItemsAlphabetically(resolveCtx()));

    on('setupAddItemBtn', 'click', () => {
      setupState.items.push(createBlankItem(setupState.items.length));
      renderSetupItemsList();
      const inputs = $('setupItemsList') ? $('setupItemsList').querySelectorAll('.setup-item-name') : [];
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    on('setupItemsList', 'input', (e) => {
      const inp = e.target.closest('.setup-item-name');
      if (!inp) return;
      const idx = Number(inp.dataset.setupItemIdx);
      if (setupState.items[idx]) {
        setupState.items[idx].name = inp.value;
        updateSetupTabPreview(resolveCtx());
      }
    });

    on('setupItemsList', 'change', (e) => {
      const sel = e.target.closest('.setup-item-cat');
      if (!sel) return;
      const idx = Number(sel.dataset.setupCatIdx);
      if (setupState.items[idx]) setupState.items[idx].category = sel.value;
    });

    on('setupItemsList', 'click', (e) => {
      const ctx = resolveCtx();

      const upBtn = e.target.closest('.setup-item-up');
      if (upBtn) {
        const idx = Number(upBtn.dataset.moveItemUp);
        moveSetupItem(idx, idx - 1, ctx);
        return;
      }

      const downBtn = e.target.closest('.setup-item-down');
      if (downBtn) {
        const idx = Number(downBtn.dataset.moveItemDown);
        moveSetupItem(idx, idx + 1, ctx);
        return;
      }

      const delBtn = e.target.closest('.setup-item-del');
      if (delBtn) {
        if (setupState.items.length <= 1) {
          if (ctx && ctx.showToast) ctx.showToast('평가항목은 최소 1개 이상 필요합니다.', 'warn');
          return;
        }
        pushUndoSnapshot('평가항목 삭제');
        setupState.items.splice(Number(delBtn.dataset.delSetupItem), 1);
        renderSetupItemsList();
        updateSetupTabPreview(ctx);
      }
    });

    // 3번 평가항목 ⋮⋮ 핸들 전용 드래그 앤 드롭 (입력칸 텍스트 드래그 방해 방지)
    on('setupItemsList', 'mousedown', (e) => {
      const handle = e.target.closest('.setup-item-drag-handle');
      if (!handle) return;
      const row = handle.closest('.setup-item-row');
      if (row) row.setAttribute('draggable', 'true');
    });

    const resetDraggableRows = () => {
      const listEl = $('setupItemsList');
      if (!listEl) return;
      listEl.querySelectorAll('.setup-item-row').forEach((row) => {
        row.setAttribute('draggable', 'false');
        row.classList.remove('opacity-50', 'ring-2', 'ring-indigo-300', 'border-t-2', 'border-b-2', 'border-t-indigo-500', 'border-b-indigo-500');
      });
    };

    on('setupItemsList', 'mouseup', resetDraggableRows);

    on('setupItemsList', 'dragstart', (e) => {
      const row = e.target.closest('.setup-item-row');
      if (!row || row.getAttribute('draggable') !== 'true') {
        e.preventDefault();
        return;
      }
      setupState.dragFromIdx = Number(row.dataset.itemRowIdx);
      row.classList.add('opacity-50', 'ring-2', 'ring-indigo-300');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(setupState.dragFromIdx)); } catch (_) {}
      }
    });

    on('setupItemsList', 'dragover', (e) => {
      if (setupState.dragFromIdx < 0) return;
      const targetRow = e.target.closest('.setup-item-row');
      if (!targetRow) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

      const listEl = $('setupItemsList');
      if (listEl) {
        listEl.querySelectorAll('.setup-item-row').forEach((r) => {
          r.classList.remove('border-t-2', 'border-b-2', 'border-t-indigo-500', 'border-b-indigo-500');
        });
      }

      const rect = targetRow.getBoundingClientRect();
      const isUpper = e.clientY < rect.top + rect.height / 2;
      targetRow.classList.add(isUpper ? 'border-t-2' : 'border-b-2', isUpper ? 'border-t-indigo-500' : 'border-b-indigo-500');
    });

    on('setupItemsList', 'drop', (e) => {
      if (setupState.dragFromIdx < 0) return;
      const targetRow = e.target.closest('.setup-item-row');
      if (!targetRow) return;
      e.preventDefault();

      const fromIdx = setupState.dragFromIdx;
      const rawTargetIdx = Number(targetRow.dataset.itemRowIdx);
      const rect = targetRow.getBoundingClientRect();
      const isUpper = e.clientY < rect.top + rect.height / 2;
      let toIdx = isUpper ? rawTargetIdx : rawTargetIdx + 1;
      if (fromIdx < toIdx) toIdx -= 1;

      setupState.dragFromIdx = -1;
      resetDraggableRows();
      if (fromIdx !== toIdx) {
        moveSetupItem(fromIdx, toIdx, resolveCtx());
      }
    });

    on('setupItemsList', 'dragend', () => {
      setupState.dragFromIdx = -1;
      resetDraggableRows();
    });

    // 4번 수업 활동 풀 추가 / 삭제
    function addSetupActivitiesFromInput() {
      const inp = $('setupNewActivityInput');
      if (!inp) return;
      const raw = inp.value.trim();
      if (!raw) return;
      raw.split(',').map((s) => s.trim()).filter(Boolean).forEach((act) => {
        if (!setupState.activities.includes(act)) setupState.activities.push(act);
      });
      inp.value = '';
      renderSetupActivitiesChips();
    }

    on('setupAddActivityBtn', 'click', addSetupActivitiesFromInput);
    on('setupNewActivityInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addSetupActivitiesFromInput();
      }
    });
    on('setupActivitiesChips', 'click', (e) => {
      const del = e.target.closest('.setup-act-del');
      if (!del) return;
      pushUndoSnapshot('수업 활동 삭제');
      setupState.activities.splice(Number(del.dataset.delSetupAct), 1);
      renderSetupActivitiesChips();
    });

    // [💾 현재 시트에 설정만 적용] — 현재 열려 있는 시트 수정용 (기존 데이터 및 항목명 이관 유지)
    on('applyEvalSetupLocalBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('평가 설정 변경')) return;
      if (!applyEvalSetupDraftToMeta(ctx, { migrateItems: true, skipRender: false })) return;
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast('✅ 평가 설정 및 항목 순서를 현재 시트에 반영했습니다.', 'success');
    });

    // [✅ 확인 및 새 시트 만들기] — 이전 시트 안전 마감 + 선택 방식에 따른 완전 격리·초기화 + 탭 1 자동 전환
    on('confirmEvalSetupCreateBtn', 'click', async () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (!validateEvalSetupDraft(ctx)) return;

      const shortTitle = computeSetupShortTitle(ctx);
      const dataMode = getSelectedNewSheetDataMode();
      const hasGas = Boolean(global.SheetsSync && ctx.state.conn && ctx.state.conn.gasUrl);

      if (!hasGas && typeof ctx.guardLocked === 'function' && ctx.guardLocked('새 평가 시작')) return;

      const btn = $('confirmEvalSetupCreateBtn');
      const prevBtnText = btn ? btn.textContent : '✅ 확인 및 새 시트 만들기';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '☁️ 새 시트 준비 중...';
      }

      const prevWsSnapshot = JSON.stringify(ctx.state.ws);
      try {
        const syncCtx = typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : ctx;

        // 1) 직전 연동 시트에 미저장 변경분이 있으면 먼저 안전 저장(Flush)
        if (hasGas && typeof global.SheetsSync.hasUnsavedChanges === 'function' && global.SheetsSync.hasUnsavedChanges()) {
          await global.SheetsSync.saveNow(syncCtx, { silent: true });
        }

        // 2) 새 평가 메타 적용 (복제 모드일 때만 항목명 이관 허용)
        if (!applyEvalSetupDraftToMeta(ctx, { migrateItems: dataMode === 'clone_current', skipRender: true })) {
          return;
        }

        // 3) 선택 모드에 따라 메모리 격리·초기화 수행
        const keptRosterCount = resetWorkspaceRowsForNewSheet(ctx, dataMode);

        // 4) GAS 미연결 시 로컬 워크스페이스에 즉시 반영
        if (!hasGas) {
          if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
          if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
          if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
          switchToTab1AfterNewSheet(ctx);
          if (typeof ctx.saveLocal === 'function') ctx.saveLocal();

          if (ctx.showToast) {
            const msg = dataMode === 'roster_only'
              ? `✨ 새 평가(${shortTitle})를 준비했습니다. 명단 ${keptRosterCount}명만 유지하고 이전 평가·AI 결과를 초기화했습니다.`
              : dataMode === 'empty'
                ? `✨ 새 빈 평가(${shortTitle})를 준비했습니다. (명단·평가 전체 초기화)`
                : `✨ 현재 입력·결과를 유지해 새 평가(${shortTitle}) 설정을 적용했습니다.`;
            ctx.showToast(msg, 'success');
          }
          return;
        }

        // 5) 정제된 메모리 상태로 구글시트 새 페어(N-A / N-B) 생성
        const res = await global.SheetsSync.createPair(syncCtx, {
          title: shortTitle,
          seedCurrentRows: dataMode !== 'empty',
          skipFlushPrev: true
        });

        if (res && res.ok) {
          if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
          if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
          if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
          switchToTab1AfterNewSheet(ctx);
          if (global.AppFrame && typeof global.AppFrame.renderHeaderSheetBadge === 'function') {
            global.AppFrame.renderHeaderSheetBadge(ctx);
          }
          if (typeof ctx.saveLocal === 'function') ctx.saveLocal();

          if (ctx.showToast) {
            const msg = dataMode === 'roster_only'
              ? `✨ 새 시트 [${res.nameA}] 준비 완료! 명단 ${keptRosterCount}명만 유지하고 이전 평가·AI 결과를 모두 초기화했습니다.`
              : dataMode === 'empty'
                ? `✨ 새 빈 시트 [${res.nameA}] 준비 완료! (명단·평가 전체 초기화)`
                : `✨ 현재 데이터를 복제해 새 시트 [${res.nameA}]를 준비했습니다.`;
            ctx.showToast(msg, 'success');
          }
        } else {
          // 생성 실패 시 이전 워크스페이스 상태 완전 복구
          ctx.state.ws = JSON.parse(prevWsSnapshot);
          if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
          if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
          if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
        }
      } catch (err) {
        ctx.state.ws = JSON.parse(prevWsSnapshot);
        if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
        if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
        if (ctx.showToast) ctx.showToast(`새 시트 준비 중 오류: ${(err && err.message) || err}`, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = prevBtnText;
        }
      }
    });
  }

  global.EvalSetup = {
    mount,
    bindEvents,
    openEvalSetupModal
  };
})(window);
