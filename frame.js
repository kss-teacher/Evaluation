/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 프레임·모달·시각화 모듈 (frame.js)
 *
 * [역할 - 4-1 ~ 4-5단계 통합]
 * - 4-1: 평가 설정 마법사 모달(#evalSetupModal), 새 시트 데이터 격리·초기화, 헤더 시트명 배지, 3색 분포 바, 행 높이 제어
 * - 4-3: 일괄 선택·원클릭 일괄 적용 툴바(#frameBatchBarMount), Shift+클릭 범위 선택, 되돌리기
 * - 4-4: 명단 일괄 붙여넣기, 우리 반 명단 저장/불러오기, 샘플 5명, 장문 상세 메모장(⤢), 행 삭제
 * - 4-5: 백업·가이드 탭(#frameBackupTabMount) — JSON 백업/미리보기 복원 & 단축키·연동 가이드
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

  const ROSTER_STORAGE_KEY = 'ELEM_ASSESS_SAVED_ROSTER_V1';

  const BATCH_LEVEL_CHIPS = [
    { value: '상', label: '상', activeCls: 'bg-indigo-600 text-white border-indigo-600 shadow-sm', idleCls: 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50' },
    { value: '중', label: '중', activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-sm', idleCls: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50' },
    { value: '성장', label: '🌱 성장', activeCls: 'bg-amber-500 text-white border-amber-500 shadow-sm', idleCls: 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50' },
    { value: '지원', label: '💛 지원', activeCls: 'bg-rose-500 text-white border-rose-500 shadow-sm', idleCls: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50' }
  ];

  const NEW_SHEET_DATA_MODE_LABELS = Object.freeze({
    roster_only: '👥 명단만 유지 · 이전 평가·AI 결과 초기화',
    empty: '📄 완전히 빈 시트로 시작 (명단 포함 전체 비우기)',
    clone_current: '📋 현재 화면 입력·결과 그대로 복제'
  });

  const setupDraft = {
    items: [],
    activities: []
  };

  const batchState = {
    selectedLevel: '상',
    undoStack: [],
    lastCheckedIdx: -1
  };

  const detailMemoState = {
    currentRowId: null
  };

  const backupState = {
    pendingImportData: null,
    pendingFileName: ''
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

  function normalizeLevelVal(v) {
    const s = String(v || '').trim();
    if (s === '하') return '성장';
    return s;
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

  // =========================================================================
  // 2. 평가 설정 마법사 모달 (4-1단계 + 새 시트 이전 데이터 격리·초기화)
  // =========================================================================
  function buildEvalSetupModalHtml() {
    return `
  <div id="evalSetupModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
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

      <div class="p-6 overflow-y-auto space-y-6 text-xs flex-1">
        <section class="space-y-3">
          <h3 class="text-sm font-extrabold text-slate-800">1. 기본 학급 정보</h3>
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
              <input id="setupShortTitleInput" type="text" placeholder="예: 문법 문항, 분수의 나눗셈, 1학기 행발" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800" />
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

        <section id="setupSubjectSection" class="space-y-3 pt-2 border-t border-slate-100">
          <h3 class="text-sm font-extrabold text-slate-800">2. 과목 · 2022 개정 공식 영역 · 성취기준</h3>
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div class="sm:col-span-4">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">과목 (학년군 자동 필터)</label>
              <select id="setupSubjectSelect" class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-extrabold text-slate-800 bg-white"></select>
            </div>
            <div class="sm:col-span-8">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">평가영역 (아래 칩 클릭 또는 직접 입력)</label>
              <input id="setupDomainInput" type="text" placeholder="예: 문법 문학" class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-bold text-slate-800" />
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

        <section id="setupCreativeSection" class="hidden space-y-3 pt-2 border-t border-slate-100">
          <h3 class="text-sm font-extrabold text-slate-800">2. 창체 · 행발 기본 설정</h3>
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

        <section id="setupItemsSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-800">3. 가변 평가항목 (1~N개 · 긴 계획서 문장도 AI가 자동 압축)</h3>
            <button type="button" id="setupAddItemBtn" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-extrabold">+ 항목 추가</button>
          </div>
          <div id="setupItemsList" class="space-y-2"></div>
        </section>

        <section id="setupActivitiesSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div>
            <h3 class="text-sm font-extrabold text-slate-800">4. 수업 활동 풀 (AI 생성 시 학생별 자동 분산 배정)</h3>
            <p class="text-[11px] text-slate-500">쉼표(,)로 여러 활동을 한 번에 추가할 수 있습니다. (예: 동화책 읽기, 낱말 카드 놀이, 짝 받아쓰기)</p>
          </div>
          <div class="flex gap-2">
            <input id="setupNewActivityInput" type="text" placeholder="수업 활동명 입력 (쉼표로 여러 개 구분 가능)" class="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs" />
            <button type="button" id="setupAddActivityBtn" class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold whitespace-nowrap">+ 활동 추가</button>
          </div>
          <div id="setupActivitiesChips" class="flex flex-wrap gap-1.5 min-h-[28px]"></div>
        </section>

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

      <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
        <div id="setupDataModeFooterHint" class="text-[11px] font-extrabold text-indigo-700">
          새 시트 방식: 👥 명단만 유지 · 이전 평가·AI 결과 초기화
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="cancelEvalSetupBtn" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold">취소</button>
          <button type="button" id="applyEvalSetupLocalBtn" class="px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold">현재 시트에 설정만 적용</button>
          <button type="button" id="confirmEvalSetupCreateBtn" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">✅ 확인 및 새 시트 만들기</button>
        </div>
      </div>
    </div>
  </div>`;
  }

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
    const mode = getSelectedNewSheetDataMode();
    el.textContent = `새 시트 방식: ${NEW_SHEET_DATA_MODE_LABELS[mode] || NEW_SHEET_DATA_MODE_LABELS.roster_only}`;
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
    const firstItem = (setupDraft.items && setupDraft.items[0] && setupDraft.items[0].name)
      ? setupDraft.items[0].name.trim().slice(0, 12)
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
    const curTokens = ($('setupDomainInput') ? $('setupDomainInput').value : '')
      .trim().split(/\s+/).filter(Boolean);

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
    const cats = ['지식·이해', '과정·기능', '가치·태도'];

    listEl.innerHTML = setupDraft.items.map((it, idx) => {
      const letter = String.fromCharCode(65 + (idx % 26));
      return `<div class="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-2xl border border-slate-200 bg-slate-50/60">
        <span class="w-7 h-7 rounded-xl bg-indigo-100 text-indigo-800 font-black flex items-center justify-center shrink-0">${letter}</span>
        <input type="text" data-setup-item-idx="${idx}" value="${escapeHtml(it.name || '')}" placeholder="평가항목 내용 입력 (예: 한글의 자음과 모음을 바르게 읽고 쓴다.)" class="setup-item-name flex-1 min-w-[200px] border border-slate-300 rounded-xl px-3 py-2 bg-white font-bold text-slate-800" />
        <select data-setup-cat-idx="${idx}" class="setup-item-cat border border-slate-300 rounded-xl px-2.5 py-2 bg-white font-bold text-slate-700">
          ${cats.map((c) => `<option value="${c}" ${it.category === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <button type="button" data-del-setup-item="${idx}" title="항목 삭제" class="setup-item-del w-8 h-8 rounded-xl text-rose-500 hover:bg-rose-50 font-extrabold shrink-0">×</button>
      </div>`;
    }).join('');
  }

  function renderSetupActivitiesChips() {
    const box = $('setupActivitiesChips');
    if (!box) return;
    if (!setupDraft.activities.length) {
      box.innerHTML = '<span class="text-[11px] text-slate-400">등록된 수업 활동이 없습니다. 활동을 추가하면 AI 생성 시 학생별로 자동 분산 배정됩니다.</span>';
      return;
    }
    box.innerHTML = setupDraft.activities.map((act, idx) => `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
        <span>${escapeHtml(act)}</span>
        <button type="button" data-del-setup-act="${idx}" class="setup-act-del text-emerald-600 hover:text-rose-600 font-extrabold">×</button>
      </span>
    `).join('');
  }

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

    setupDraft.items = (Array.isArray(m.items) && m.items.length
      ? m.items
      : [{ id: 'it_1', name: '평가항목 1', category: '지식·이해' }]
    ).map((it, idx) => ({
      id: it.id || `it_${Date.now()}_${idx}`,
      oldName: it.name || '',
      name: it.name || '',
      category: it.category || '지식·이해'
    }));

    setupDraft.activities = Array.isArray(m.activities) ? [...m.activities] : [];

    // 모달을 열 때마다 안전 기본값(명단만 유지 · 이전 평가 초기화)으로 재설정
    setSelectedNewSheetDataMode('roster_only');
    updateSetupLocalDataHint(ctx);

    renderSetupSubjectsAndDomains(m.subject || '국어');
    renderSetupItemsList();
    renderSetupActivitiesChips();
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
      const cleanedItems = setupDraft.items
        .map((it) => ({ ...it, name: String(it.name || '').trim() }))
        .filter((it) => it.name);
      if (!cleanedItems.length) {
        if (ctx.showToast) ctx.showToast('평가항목 이름을 최소 1개 이상 입력해 주세요.', 'warn');
        return false;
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
      const cleanedItems = setupDraft.items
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
      m.activities = [...setupDraft.activities];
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
   * 새 시트 준비 모드(roster_only | empty | clone_current)에 따라 브라우저 메모리를 깨끗하게 격리·초기화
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

    // 새 평가 시트는 잠금 해제 및 이전 비동기·교정·편집 임시 상태 완전 격리
    ws.locked = false;
    if (typeof ctx.state.workspaceEpoch === 'number') {
      ctx.state.workspaceEpoch += 1;
    }
    ctx.state.inlineEditId = null;
    if (ctx.state.pendingRepairDiffs) ctx.state.pendingRepairDiffs = {};
    if (ctx.state.repairUndoMap) ctx.state.repairUndoMap = {};
    batchState.undoStack = [];
    batchState.lastCheckedIdx = -1;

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
  // 3. 상단 헤더 시트명 배지 · 3색 성취도 분포 바 · 행 높이 제어 (3단계 이관)
  // =========================================================================
  function renderHeaderSheetBadge(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const el = $('headerSheetTitleBadge');
    if (!ctx || !ctx.state || !el) return;

    const m = (ctx.state.ws && ctx.state.ws.meta) || {};
    const link = global.SheetsSync && global.SheetsSync.getState ? global.SheetsSync.getState() : null;

    if (link && link.sheetIdA) {
      const titlePart = link.nameA || `${link.pairNo || ''}-A. ${link.title || ''}`;
      el.textContent = `${m.year || ''} ${m.semester || ''}학기 ${m.grade || ''}학년 ${m.classNo || 1}반 · [${titlePart}]`;
      el.className = 'inline-flex items-center px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-extrabold max-w-[360px] truncate';
    } else {
      const subjLabel = m.mode === 'subject'
        ? `${m.subject || '교과'}${m.domain ? ' ' + m.domain : ''}`
        : getModeLabelInfo(m.mode).label;
      el.textContent = `${m.year || ''} ${m.semester || ''}학기 ${m.grade || ''}학년 ${m.classNo || 1}반 · ${subjLabel}`;
      el.className = 'inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-bold max-w-[360px] truncate';
    }
    refreshBatchBar(ctx);
  }

  function renderDistribution(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;

    const rows = ctx.state.ws.tab1Rows || [];
    const m = ctx.state.ws.meta || {};
    const sumEl = $('distributionSummary');
    const barWrap = $('distributionBarWrap');
    if (!sumEl || !barWrap) return;

    if (m.mode !== 'subject') {
      barWrap.classList.add('hidden');
      const info = getModeLabelInfo(m.mode);
      sumEl.innerHTML = `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">총 ${rows.length}명</span><span class="px-2 py-0.5 rounded-full ${info.cls}">${info.icon} ${info.label}</span>`;
      refreshBatchBar(ctx);
      return;
    }

    barWrap.classList.remove('hidden');
    const items = m.items || [];
    let cHigh = 0;
    let cMid = 0;
    let cGrowth = 0;
    let cSupport = 0;

    rows.forEach((r) => {
      items.forEach((it) => {
        const v = normalizeLevelVal(r[it.name]);
        if (v === '상') cHigh++;
        else if (v === '중') cMid++;
        else if (v === '성장') cGrowth++;
        else if (v === '지원') cSupport++;
      });
    });

    const total = cHigh + cMid + cGrowth + cSupport;
    const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
    const lowTotal = cGrowth + cSupport;

    sumEl.innerHTML = `
      <span class="text-slate-600">총 ${rows.length}명</span>
      <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">상 ${cHigh}(${pct(cHigh)}%)</span>
      <span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">중 ${cMid}(${pct(cMid)}%)</span>
      <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">성장·지원 ${lowTotal}(${pct(lowTotal)}%)</span>
    `;

    const setBarW = (id, count) => {
      const bar = $(id);
      if (bar) bar.style.width = total ? `${(count / total) * 100}%` : '0%';
    };
    setBarW('distBarHigh', cHigh);
    setBarW('distBarMid', cMid);
    setBarW('distBarGrowth', cGrowth);
    setBarW('distBarSupport', cSupport);

    refreshBatchBar(ctx);
  }

  function renderRowDensityButtons(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const cur = (ctx && ctx.state && ctx.state.rowDensity) || 'normal';
    document.querySelectorAll('.row-density-btn').forEach((btn) => {
      const act = btn.dataset.density === cur;
      btn.className = `row-density-btn px-2 py-0.5 rounded-lg leading-tight transition ${act ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'text-slate-600 hover:text-slate-800'}`;
    });
  }

  // =========================================================================
  // 4. 일괄 선택 · 원클릭 일괄 적용 툴바 (4-3단계)
  // =========================================================================
  function buildBatchBarHtml() {
    return `
    <div id="frameBatchBar" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" id="batchSelectAllBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-extrabold text-slate-700">☑ 전체선택 (<span id="batchSelectedCount">0</span>명)</button>
          <button type="button" id="batchSelectEmptyBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-bold text-slate-700">미입력만 선택</button>
          <button type="button" id="batchInvertSelBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-bold text-slate-700">선택 반전</button>
          <button type="button" id="batchClearSelBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-bold text-slate-500">선택 해제</button>
          <span class="text-[11px] text-slate-400 hidden sm:inline">· Shift+클릭 범위 선택 · ⤢ 클릭 시 장문 상세 메모장</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-800 cursor-pointer">
            <input type="checkbox" id="batchFillEmptyOnlyChk" checked class="accent-emerald-600" />
            <span>🛡️ 빈 칸만 채우기</span>
          </label>
          <label class="inline-flex items-center gap-1.5 font-bold text-slate-600 cursor-pointer">
            <input type="checkbox" id="batchUncheckAfterChk" checked class="accent-indigo-600" />
            <span>적용 후 체크 해제</span>
          </label>
          <button type="button" id="batchUndoBtn" disabled class="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 text-amber-800 font-bold">↩ 일괄적용 되돌리기</button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
        <div class="flex flex-wrap items-center gap-2 flex-1">
          <select id="batchTargetColSelect" class="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-white font-extrabold text-slate-800 min-w-[160px]"></select>
          <div id="batchLevelChipsWrap" class="inline-flex flex-wrap items-center gap-1"></div>
          <input id="batchCommonMemoInput" type="text" placeholder="공통 메모(선택 · 비우면 수준만 반영)" class="flex-1 min-w-[180px] border border-slate-300 rounded-xl px-3 py-1.5 bg-white text-xs" />
        </div>
        <button type="button" id="batchApplyNowBtn" class="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm whitespace-nowrap">✓ 선택 학생 일괄적용</button>
      </div>
    </div>`;
  }

  function renderBatchLevelChips() {
    const wrap = $('batchLevelChipsWrap');
    if (!wrap) return;
    wrap.innerHTML = BATCH_LEVEL_CHIPS.map((c) => {
      const act = batchState.selectedLevel === c.value;
      return `<button type="button" data-batch-lvl="${c.value}" class="batch-lvl-chip px-2.5 py-1 rounded-lg border text-[11px] font-extrabold transition ${act ? c.activeCls : c.idleCls}">${c.label}</button>`;
    }).join('');
  }

  function refreshBatchBar(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !$('frameBatchBar')) return;
    const rows = ctx.state.ws.tab1Rows || [];
    const m = ctx.state.ws.meta || {};
    const checkedCnt = rows.filter((r) => r._checked).length;

    const cntEl = $('batchSelectedCount');
    if (cntEl) cntEl.textContent = String(checkedCnt);

    const undoBtn = $('batchUndoBtn');
    if (undoBtn) {
      undoBtn.disabled = batchState.undoStack.length === 0;
      undoBtn.textContent = batchState.undoStack.length
        ? `↩ 일괄적용 되돌리기 (${batchState.undoStack.length})`
        : '↩ 일괄적용 되돌리기';
    }

    const sel = $('batchTargetColSelect');
    if (sel) {
      const prevVal = sel.value;
      const opts = [];
      if (m.mode === 'subject') {
        opts.push({ v: '__ALL_ITEMS__', l: '전체 항목 일괄' });
        (m.items || []).forEach((it) => opts.push({ v: `ITEM::${it.name}`, l: `항목: ${it.name}` }));
      } else if (m.mode === 'creative_auto_club') {
        opts.push({ v: 'FIELD::자율·자치 활동', l: '자율·자치 활동' });
        opts.push({ v: 'FIELD::동아리명', l: '동아리명' });
      } else if (m.mode === 'creative_career') {
        opts.push({ v: 'FIELD::진로 활동', l: '진로 활동' });
      } else {
        opts.push({ v: 'FIELD::구체적 행동 사례', l: '구체적 행동 사례' });
      }
      opts.push({ v: 'FIELD::종합관찰메모', l: '종합 관찰 메모' });

      sel.innerHTML = opts.map((o) => `<option value="${escapeHtml(o.v)}">${escapeHtml(o.l)}</option>`).join('');
      if (opts.some((o) => o.v === prevVal)) sel.value = prevVal;
    }

    const lvlWrap = $('batchLevelChipsWrap');
    if (lvlWrap) lvlWrap.classList.toggle('hidden', m.mode !== 'subject');
    renderBatchLevelChips();
  }

  function applyBatchToSelected(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('일괄 적용')) return;
    const rows = ctx.state.ws.tab1Rows || [];
    const targets = rows.filter((r) => r._checked);
    if (!targets.length) {
      if (ctx.showToast) ctx.showToast('일괄 적용할 학생을 먼저 선택해 주세요.', 'warn');
      return;
    }

    const targetCol = $('batchTargetColSelect') ? $('batchTargetColSelect').value : '__ALL_ITEMS__';
    const fillEmptyOnly = $('batchFillEmptyOnlyChk') ? $('batchFillEmptyOnlyChk').checked : true;
    const uncheckAfter = $('batchUncheckAfterChk') ? $('batchUncheckAfterChk').checked : true;
    const commonMemo = $('batchCommonMemoInput') ? $('batchCommonMemoInput').value.trim() : '';
    const m = ctx.state.ws.meta || {};

    batchState.undoStack.push(JSON.stringify(rows));
    if (batchState.undoStack.length > 10) batchState.undoStack.shift();

    let updatedCells = 0;
    targets.forEach((r) => {
      if (targetCol === '__ALL_ITEMS__' && m.mode === 'subject') {
        (m.items || []).forEach((it) => {
          if (batchState.selectedLevel && (!fillEmptyOnly || !String(r[it.name] || '').trim())) {
            r[it.name] = batchState.selectedLevel;
            updatedCells++;
          }
          if (commonMemo && typeof ctx.getItemMemo === 'function' && typeof ctx.setItemMemo === 'function') {
            if (!fillEmptyOnly || !ctx.getItemMemo(r, it.name).trim()) {
              ctx.setItemMemo(r, it.name, commonMemo);
              updatedCells++;
            }
          }
        });
      } else if (targetCol.startsWith('ITEM::')) {
        const itemName = targetCol.slice(6);
        if (batchState.selectedLevel && (!fillEmptyOnly || !String(r[itemName] || '').trim())) {
          r[itemName] = batchState.selectedLevel;
          updatedCells++;
        }
        if (commonMemo && typeof ctx.getItemMemo === 'function' && typeof ctx.setItemMemo === 'function') {
          if (!fillEmptyOnly || !ctx.getItemMemo(r, itemName).trim()) {
            ctx.setItemMemo(r, itemName, commonMemo);
            updatedCells++;
          }
        }
      } else if (targetCol.startsWith('FIELD::')) {
        const field = targetCol.slice(7);
        if (commonMemo && (!fillEmptyOnly || !String(r[field] || '').trim())) {
          r[field] = commonMemo;
          updatedCells++;
        }
      }
      if (uncheckAfter) r._checked = false;
    });

    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    refreshBatchBar(ctx);
    if (ctx.showToast) {
      ctx.showToast(`✓ ${targets.length}명 대상 일괄 적용 완료 (${updatedCells}개 칸 반영)`, 'success');
    }
  }

  function undoBatchApply(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws || !batchState.undoStack.length) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('일괄 적용 되돌리기')) return;
    try {
      const snap = batchState.undoStack.pop();
      ctx.state.ws.tab1Rows = JSON.parse(snap);
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      refreshBatchBar(ctx);
      if (ctx.showToast) ctx.showToast('↩ 직전 일괄 적용을 되돌렸습니다.', 'info');
    } catch (_) {}
  }

  // =========================================================================
  // 5. 명단 관리 도구 & 장문 상세 메모장(⤢) & 행 삭제 (4-4단계)
  // =========================================================================
  function buildRosterBarHtml() {
    return `
      <button type="button" id="openRosterPasteBtn" class="px-3 py-1.5 rounded-xl font-extrabold bg-slate-900 hover:bg-slate-800 text-white shadow-sm">📋 명단 일괄 붙여넣기</button>
      <button type="button" id="openSavedRosterBtn" class="px-3 py-1.5 rounded-xl font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200">👥 우리 반 명단</button>
      <button type="button" id="fillFiveSampleBtn" class="px-3 py-1.5 rounded-xl font-bold bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200">✨ 샘플 5명 채우기</button>
    `;
  }

  function buildRosterPasteModalHtml() {
    return `
  <div id="rosterPasteModal" class="hidden fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
    <div class="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3.5 shadow-xl border border-slate-200 text-xs">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">📋 명단 일괄 붙여넣기 (엑셀 · 나이스 · 한글)</h2>
        <button type="button" id="closeRosterPasteModalBtn" class="text-slate-400 hover:text-slate-700 font-bold">✕</button>
      </div>
      <p class="text-[11px] text-slate-500">한 줄에 한 명씩 붙여넣어 주세요. <code class="bg-slate-100 px-1 rounded">1 강지유</code>, <code class="bg-slate-100 px-1 rounded">1	강지유</code>, 또는 이름만 입력해도 자동 인식됩니다.</p>
      <textarea id="rosterPasteTa" rows="8" placeholder="1 강지유&#10;2 권지안&#10;3 김도운" class="w-full border border-slate-300 rounded-xl p-3 text-xs leading-relaxed font-medium"></textarea>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span id="rosterPastePreviewCount" class="font-extrabold text-indigo-700">인식된 학생: 0명</span>
        <label class="inline-flex items-center gap-1.5 font-bold text-slate-600 cursor-pointer">
          <input type="checkbox" id="rosterSaveDefaultChk" checked class="accent-indigo-600" />
          <span>우리 반 기본 명단으로 함께 저장</span>
        </label>
      </div>
      <div class="flex flex-wrap justify-end gap-2 pt-1">
        <button type="button" id="cancelRosterPasteBtn" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold">취소</button>
        <button type="button" id="appendRosterPasteBtn" class="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold">+ 뒤에 추가</button>
        <button type="button" id="replaceRosterPasteBtn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold">✓ 명단 교체 반영</button>
      </div>
    </div>
  </div>`;
  }

  function buildSavedRosterModalHtml() {
    return `
  <div id="savedRosterModal" class="hidden fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
    <div class="bg-white rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-xl border border-slate-200 text-xs">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">👥 우리 반 명단 저장 · 불러오기</h2>
        <button type="button" id="closeSavedRosterModalBtn" class="text-slate-400 hover:text-slate-700 font-bold">✕</button>
      </div>
      <div id="savedRosterPreviewBox" class="p-3 rounded-xl bg-slate-50 border border-slate-200 max-h-52 overflow-y-auto text-[11px] text-slate-600"></div>
      <div class="flex flex-wrap justify-between gap-2 pt-1">
        <button type="button" id="saveCurrentToRosterBtn" class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold">💾 현재 표 명단 저장</button>
        <div class="flex gap-2">
          <button type="button" id="loadSavedRosterAppendBtn" class="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">+ 추가</button>
          <button type="button" id="loadSavedRosterReplaceBtn" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold">📂 불러오기(교체)</button>
        </div>
      </div>
    </div>
  </div>`;
  }

  function buildDetailMemoModalHtml() {
    return `
  <div id="detailMemoModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
      <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70">
        <div class="flex items-center gap-2">
          <span class="px-2.5 py-1 rounded-full bg-indigo-600 text-white text-xs font-extrabold" id="detailMemoStudentTitle">1번 학생</span>
          <span class="text-[11px] text-slate-500 font-semibold">장문 관찰 메모 · 실시간 자동 반영</span>
        </div>
        <div class="flex items-center gap-1.5 text-xs">
          <button type="button" id="detailMemoPrevBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-bold">◀ 이전</button>
          <button type="button" id="detailMemoNextBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-bold">다음 ▶</button>
          <button type="button" id="closeDetailMemoModalBtn" class="px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-200 font-extrabold">✕</button>
        </div>
      </div>
      <div id="detailMemoBody" class="p-5 overflow-y-auto space-y-4 text-xs flex-1"></div>
      <div class="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
        <button type="button" id="doneDetailMemoBtn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">✓ 닫기</button>
      </div>
    </div>
  </div>`;
  }

  function parseRosterText(raw) {
    const lines = String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = [];
    lines.forEach((line, idx) => {
      const m = line.match(/^(\d+)[.\)\s\t,-]+(.+)$/);
      if (m) {
        out.push({ no: Number(m[1]) || idx + 1, name: m[2].trim() });
      } else {
        const cleaned = line.replace(/\t+/g, ' ').trim();
        if (cleaned) out.push({ no: idx + 1, name: cleaned });
      }
    });
    return out;
  }

  function createEmptyStudentRow(ctx, no, name, seq = 0) {
    const m = (ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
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

  function loadSavedRosterList() {
    try {
      const raw = localStorage.getItem(ROSTER_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveRosterList(list) {
    try {
      localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(list || []));
    } catch (_) {}
  }

  function renderSavedRosterModal() {
    const box = $('savedRosterPreviewBox');
    if (!box) return;
    const list = loadSavedRosterList();
    if (!list.length) {
      box.innerHTML = '<div class="text-slate-400">저장된 우리 반 명단이 아직 없습니다. [💾 현재 표 명단 저장]을 눌러 보관해 보세요.</div>';
      return;
    }
    box.innerHTML = `<div class="font-extrabold text-indigo-800 mb-1.5">저장된 명단 (${list.length}명)</div>` +
      `<div class="flex flex-wrap gap-1.5">${list.map((s) => `<span class="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700">${escapeHtml(s.no)}. ${escapeHtml(s.name)}</span>`).join('')}</div>`;
  }

  function fillFiveSampleRows(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('샘플 5명 채우기')) return;
    const m = ctx.state.ws.meta || {};
    const items = m.items || [];
    const samples = [
      { no: 1, name: '강지유', lvs: ['중', '중', '상'], memos: ['받침 규칙을 익혀 가며 꾸준히 연습함', '', ''], gen: '발표 태도가 차분하고 성실함' },
      { no: 2, name: '권지안', lvs: ['중', '상', '성장'], memos: ['모음 ㅐ와 ㅔ를 구분하는 연습을 꾸준히 함', '', ''], gen: '질문하며 적극적으로 탐구함' },
      { no: 3, name: '김도운', lvs: ['성장', '지원', '상'], memos: ['', '받침이 들어간 낱말을 천천히 소리 내어 읽음', ''], gen: '받아쓰기에 흥미가 높고 성실히 참여함' },
      { no: 4, name: '김별하', lvs: ['성장', '성장', '상'], memos: ['학기 초에 비해 낱말 읽기 속도가 눈에 띄게 향상됨', '', ''], gen: '꾸준한 노력으로 성장이 돋보임' },
      { no: 5, name: '김은우', lvs: ['상', '상', '상'], memos: ['', '', ''], gen: '한글 규칙에 대한 이해도가 높고 친구를 잘 도움' }
    ];

    ctx.state.ws.tab1Rows = samples.map((s, idx) => {
      const row = createEmptyStudentRow(ctx, s.no, s.name, idx);
      row['종합관찰메모'] = s.gen;
      items.forEach((it, i) => {
        row[it.name] = s.lvs[i % s.lvs.length];
        if (s.memos[i] && typeof ctx.setItemMemo === 'function') {
          ctx.setItemMemo(row, it.name, s.memos[i]);
        }
      });
      return row;
    });

    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    if (ctx.showToast) ctx.showToast('✨ 샘플 학생 5명을 채웠습니다.', 'success');
  }

  function renderDetailMemoContent(ctx) {
    const body = $('detailMemoBody');
    const title = $('detailMemoStudentTitle');
    if (!body || !ctx || !ctx.state || !ctx.state.ws) return;
    const rows = ctx.state.ws.tab1Rows || [];
    const idx = rows.findIndex((r) => r._id === detailMemoState.currentRowId);
    if (idx === -1) return;

    const r = rows[idx];
    const m = ctx.state.ws.meta || {};
    if (title) title.textContent = `${r['번호'] || idx + 1}번 ${r['이름'] || '(이름 없음)'}`;
    if ($('detailMemoPrevBtn')) $('detailMemoPrevBtn').disabled = idx <= 0;
    if ($('detailMemoNextBtn')) $('detailMemoNextBtn').disabled = idx >= rows.length - 1;

    let html = '';
    if (m.mode === 'subject') {
      (m.items || []).forEach((it) => {
        const curLvl = normalizeLevelVal(r[it.name]);
        const curMemo = typeof ctx.getItemMemo === 'function' ? ctx.getItemMemo(r, it.name) : '';
        html += `<div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="font-extrabold text-slate-800">${escapeHtml(it.name)}</div>
            <div class="inline-flex flex-wrap gap-1">
              ${BATCH_LEVEL_CHIPS.map((c) => {
                const act = curLvl === c.value;
                return `<button type="button" data-dm-item="${escapeHtml(it.name)}" data-dm-lvl="${c.value}" class="dm-lvl-btn px-2 py-0.5 rounded-lg border text-[11px] font-extrabold transition ${act ? c.activeCls : c.idleCls}">${c.label}</button>`;
              }).join('')}
            </div>
          </div>
          <textarea data-dm-memo-item="${escapeHtml(it.name)}" rows="2" placeholder="이 항목에 대한 구체적인 관찰 내용을 자유롭게 기록하세요..." class="dm-memo-ta w-full border border-slate-300 rounded-xl p-2 bg-white text-xs leading-snug">${escapeHtml(curMemo)}</textarea>
        </div>`;
      });
    } else {
      const fields = m.mode === 'creative_auto_club'
        ? ['자율·자치 활동', '자율·자치 역할·메모', '동아리명']
        : m.mode === 'creative_career'
          ? ['진로 흥미·특기', '진로 활동', '진로 역할·메모']
          : ['구체적 행동 사례', '성장·변화 메모'];
      fields.forEach((f) => {
        html += `<div class="space-y-1">
          <label class="block font-extrabold text-slate-700">${escapeHtml(f)}</label>
          <textarea data-dm-field="${escapeHtml(f)}" rows="2" class="dm-field-ta w-full border border-slate-300 rounded-xl p-2 bg-white text-xs leading-snug">${escapeHtml(r[f] || '')}</textarea>
        </div>`;
      });
    }

    html += `<div class="p-2.5 rounded-xl border border-violet-200 bg-violet-50/40 space-y-1">
      <label class="block font-extrabold text-violet-800">종합 관찰 메모 (전반적 태도 · 성장 스토리)</label>
      <textarea data-dm-field="종합관찰메모" rows="3" placeholder="학생의 전반적인 수업 태도, 친구 관계, 변화 과정을 길게 기록해 두면 AI 생성 시 자연스럽게 반영됩니다." class="dm-field-ta w-full border border-violet-300 rounded-xl p-2 bg-white text-xs leading-snug">${escapeHtml(r['종합관찰메모'] || '')}</textarea>
    </div>`;

    body.innerHTML = html;
  }

  function openDetailMemoModal(ctxOrGetter, rowId) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !rowId) return;
    if (!$('detailMemoModal')) mount(ctx);
    detailMemoState.currentRowId = rowId;
    renderDetailMemoContent(ctx);
    $('detailMemoModal').classList.remove('hidden');
  }

  function deleteStudentRow(ctxOrGetter, rowId) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !rowId) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('학생 행 삭제')) return;
    const rows = ctx.state.ws.tab1Rows || [];
    const idx = rows.findIndex((r) => r._id === rowId);
    if (idx === -1) return;
    const removed = rows[idx];
    rows.splice(idx, 1);
    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    if (ctx.showToast) ctx.showToast(`🗑️ ${removed['이름'] || `${removed['번호']}번`} 학생 행을 삭제했습니다.`, 'info');
  }

  // =========================================================================
  // 6. 백업 · 가이드 탭 UI 및 JSON 백업/복원 (4-5단계)
  // =========================================================================
  function buildBackupTabHtml() {
    return `
    <div id="frameBackupTabInner" class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-6 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h2 class="text-base font-extrabold text-slate-900">💾 백업 · 복원 및 사용 가이드</h2>
          <p class="text-[11px] text-slate-500 mt-0.5">현재 워크스페이스(평가 설정 · 학생 입력 · AI 결과 · 최종 출력본)를 JSON 파일로 안전하게 보관하거나 복원합니다.</p>
        </div>
        <div id="backupStatusSummary" class="flex flex-wrap items-center gap-1.5 font-bold"></div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-4">
          <div class="space-y-1">
            <h3 class="text-sm font-extrabold text-slate-800">1. JSON 파일 백업 및 복원</h3>
            <p class="text-[11px] text-slate-500">구글시트 연동 여부와 무관하게 PC에 언제든 스냅샷을 저장해 둘 수 있습니다. (API 키·토큰 등 민감 정보는 백업 파일에서 자동 제외됩니다.)</p>
          </div>

          <div class="flex flex-wrap gap-2">
            <button type="button" id="backupExportJsonBtn" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm">⬇️ 현재 워크스페이스 JSON 백업</button>
            <label class="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-extrabold cursor-pointer inline-flex items-center gap-1.5">
              <span>⬆️ JSON 백업 파일 불러오기</span>
              <input type="file" id="backupImportFileInput" accept=".json,application/json" class="hidden" />
            </label>
          </div>

          <div id="backupImportPreviewBox" class="hidden p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2.5">
            <div class="font-extrabold text-indigo-900" id="backupImportPreviewTitle">복원할 파일 확인</div>
            <div class="text-[11px] text-indigo-800 space-y-0.5" id="backupImportPreviewMeta"></div>
            <div class="flex items-center justify-end gap-2 pt-1">
              <button type="button" id="backupImportCancelBtn" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 font-bold">취소</button>
              <button type="button" id="backupImportConfirmBtn" class="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">✅ 이 백업으로 복원하기</button>
            </div>
          </div>

          <div class="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] text-slate-500">새 학급을 처음부터 입력할 때 학생 데이터만 비울 수 있습니다.</span>
            <div id="backupResetDefaultWrap">
              <button type="button" id="backupAskResetBtn" class="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold">🧹 현재 학생 데이터 비우기</button>
            </div>
            <div id="backupResetConfirmWrap" class="hidden flex items-center gap-1.5">
              <span class="text-[11px] font-extrabold text-rose-700">정말 비울까요?</span>
              <button type="button" id="backupConfirmResetBtn" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-extrabold">예, 비우기</button>
              <button type="button" id="backupCancelResetBtn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-600 font-bold">취소</button>
            </div>
          </div>
        </div>

        <div class="p-4 rounded-2xl border border-slate-200 bg-white space-y-4">
          <h3 class="text-sm font-extrabold text-slate-800">2. 빠른 입력 단축키 &amp; 연동 가이드</h3>

          <div class="space-y-2">
            <div class="font-bold text-slate-700">⌨️ 탭 1 고속 입력 단축키</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div class="font-extrabold text-indigo-700">Alt + ↑ / ↓ / ← / →</div>
                <div class="text-slate-600 mt-0.5">메모 입력 중 포커스 튕김 없이 인접 칸으로 즉시 이동</div>
              </div>
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div class="font-extrabold text-indigo-700">Shift + 체크박스 클릭</div>
                <div class="text-slate-600 mt-0.5">시작 학생부터 끝 학생까지 범위 일괄 선택</div>
              </div>
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div class="font-extrabold text-indigo-700">이름 옆 ⤢ 버튼</div>
                <div class="text-slate-600 mt-0.5">장문 관찰 메모장 열기 (이전/다음 학생 연속 입력)</div>
              </div>
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div class="font-extrabold text-indigo-700">탭 2 최종 출력본 더블클릭</div>
                <div class="text-slate-600 mt-0.5">인라인 직접 수정 + 저장 즉시 6중 자동 재검증</div>
              </div>
            </div>
          </div>

          <div class="space-y-1.5 pt-2 border-t border-slate-100 text-[11px] text-slate-600 leading-relaxed">
            <div class="font-bold text-slate-700">☁️ 구글시트 &amp; AI 연동 팁</div>
            <p>• <strong>[⚙️ 평가 설정·새 시트]</strong>에서 학급 정보·2022 개정 영역·활동 풀을 설정한 뒤 확인을 누르면 <code>1-A / 1-B</code> 단축 탭명으로 시트가 자동 준비됩니다.</p>
            <p>• <strong>[📂 시트 불러오기]</strong>는 탭 이름과 상관없이 1행 양식(<code>번호, 이름</code>)이 맞으면 기존 시트도 그대로 양방향 연동합니다.</p>
            <p>• GAS 스크립트 속성에 <code>GEMINI_API_KEY</code>가 없더라도 <strong>[🔑 GAS·AI]</strong>에서 직접 API 키를 입력하면 AI 생성과 Phase H 정밀 교정이 즉시 작동합니다.</p>
          </div>
        </div>
      </div>
    </div>`;
  }

  function renderBackupTab(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (!$('frameBackupTabInner')) mount(ctx);

    const ws = ctx.state.ws;
    const m = ws.meta || {};
    const info = getModeLabelInfo(m.mode);
    const sumEl = $('backupStatusSummary');
    if (sumEl) {
      const doneCnt = (ws.tab2Rows || []).filter((r) => String(r['최종 출력본(교사 수정)'] || r['AI 중간 결과값'] || '').trim()).length;
      sumEl.innerHTML = `
        <span class="px-2.5 py-1 rounded-full ${info.cls}">${info.icon} ${info.label}</span>
        <span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">학생 ${(ws.tab1Rows || []).length}명</span>
        <span class="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">평가문 작성 ${doneCnt}명</span>
      `;
    }
  }

  function exportWorkspaceJson(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    const ws = ctx.state.ws;
    const m = ws.meta || {};
    const payload = {
      app: 'ElemAssessWorkspace',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      ws: {
        locked: Boolean(ws.locked),
        meta: m,
        tab1Rows: ws.tab1Rows || [],
        tab2Rows: ws.tab2Rows || []
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeSubj = String(m.shortTitle || m.subject || m.mode || '백업').replace(/[\\/?*:"<>|]/g, '_');
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = `수행평가백업_${m.grade || ''}학년_${safeSubj}_${ymd}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (ctx.showToast) ctx.showToast('⬇️ 워크스페이스 JSON 백업 파일을 다운로드했습니다.', 'success');
  }

  function handleBackupFileSelected(ctx, file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const wsObj = parsed && parsed.ws ? parsed.ws : parsed;
        if (!wsObj || !Array.isArray(wsObj.tab1Rows)) {
          if (ctx && ctx.showToast) ctx.showToast('올바른 워크스페이스 백업 JSON 파일이 아닙니다.', 'error');
          return;
        }
        backupState.pendingImportData = wsObj;
        backupState.pendingFileName = file.name;

        const box = $('backupImportPreviewBox');
        const titleEl = $('backupImportPreviewTitle');
        const metaEl = $('backupImportPreviewMeta');
        const m = wsObj.meta || {};
        if (titleEl) titleEl.textContent = `📦 복원 파일 확인: ${file.name}`;
        if (metaEl) {
          const info = getModeLabelInfo(m.mode);
          metaEl.innerHTML = `
            <div>• 모드/교과: <strong>${info.icon} ${info.label}</strong> ${m.subject ? `(${escapeHtml(m.subject)})` : ''} · ${escapeHtml(m.grade || '')}학년</div>
            <div>• 학생 수: <strong>${wsObj.tab1Rows.length}명</strong> / 평가 결과 행: <strong>${(wsObj.tab2Rows || []).length}명</strong></div>
            <div>• 백업 시각: ${escapeHtml(parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleString('ko-KR') : '알 수 없음')}</div>
          `;
        }
        if (box) box.classList.remove('hidden');
      } catch (_) {
        if (ctx && ctx.showToast) ctx.showToast('JSON 파일을 읽는 중 오류가 발생했습니다.', 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function confirmBackupImport(ctx) {
    if (!ctx || !ctx.state || !backupState.pendingImportData) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('백업 복원')) return;
    const src = backupState.pendingImportData;
    ctx.state.ws = {
      locked: Boolean(src.locked),
      meta: { ...ctx.state.ws.meta, ...(src.meta || {}) },
      tab1Rows: Array.isArray(src.tab1Rows) ? src.tab1Rows : [],
      tab2Rows: Array.isArray(src.tab2Rows) ? src.tab2Rows : []
    };
    backupState.pendingImportData = null;
    if ($('backupImportPreviewBox')) $('backupImportPreviewBox').classList.add('hidden');
    if ($('backupImportFileInput')) $('backupImportFileInput').value = '';

    if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
    if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    renderBackupTab(ctx);
    if (ctx.showToast) ctx.showToast(`✅ '${backupState.pendingFileName}' 백업을 복원했습니다.`, 'success');
  }

  // =========================================================================
  // 7. 동적 DOM 마운트 및 이벤트 바인딩 (1회만 안전 등록)
  // =========================================================================
  function appendModalOnce(id, html) {
    if ($(id)) return;
    const mountHost = $('frameModalsMount') || document.body;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = html.trim();
    if (wrapper.firstElementChild) {
      mountHost.appendChild(wrapper.firstElementChild);
    }
  }

  function mount(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    appendModalOnce('evalSetupModal', buildEvalSetupModalHtml());
    appendModalOnce('rosterPasteModal', buildRosterPasteModalHtml());
    appendModalOnce('savedRosterModal', buildSavedRosterModalHtml());
    appendModalOnce('detailMemoModal', buildDetailMemoModalHtml());

    const batchHost = $('frameBatchBarMount');
    if (batchHost && !$('frameBatchBar')) {
      batchHost.innerHTML = buildBatchBarHtml();
    }

    const rosterHost = $('frameRosterBarMount');
    if (rosterHost && !$('openRosterPasteBtn')) {
      rosterHost.innerHTML = buildRosterBarHtml();
    }

    const backupHost = $('frameBackupTabMount');
    if (backupHost && !$('frameBackupTabInner')) {
      backupHost.innerHTML = buildBackupTabHtml();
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

    // --- 행 높이 조절 버튼 ---
    document.querySelectorAll('.row-density-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ctx = resolveCtx();
        if (!ctx || !ctx.state) return;
        ctx.state.rowDensity = btn.dataset.density || 'normal';
        renderRowDensityButtons(ctx);
        if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      });
    });

    // --- 4-1: 평가 설정 마법사 모달 이벤트 ---
    on('openEvalSetupModalBtn', 'click', () => openEvalSetupModal(resolveCtx()));
    on('closeEvalSetupModalBtn', 'click', () => {
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
    });
    on('cancelEvalSetupBtn', 'click', () => {
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
    });

    on('setupDataIsolationSection', 'change', (e) => {
      if (e.target && e.target.name === 'setupNewSheetDataMode') {
        updateSetupDataModeFooterHint();
      }
    });

    ['setupYearSelect', 'setupSemesterSelect', 'setupClassInput', 'setupShortTitleInput'].forEach((id) => {
      on(id, 'input', () => updateSetupTabPreview(resolveCtx()));
      on(id, 'change', () => updateSetupTabPreview(resolveCtx()));
    });

    on('setupGradeSelect', 'change', () => {
      renderSetupSubjectsAndDomains($('setupSubjectSelect') ? $('setupSubjectSelect').value : '');
      updateSetupTabPreview(resolveCtx());
    });

    on('setupSubjectSelect', 'change', () => {
      renderSetupSubjectsAndDomains($('setupSubjectSelect') ? $('setupSubjectSelect').value : '');
      updateSetupTabPreview(resolveCtx());
    });

    on('setupDomainInput', 'input', () => {
      renderSetupSubjectsAndDomains($('setupSubjectSelect') ? $('setupSubjectSelect').value : '');
      updateSetupTabPreview(resolveCtx());
    });

    on('setupDomainChips', 'click', (e) => {
      const btn = e.target.closest('.setup-domain-chip');
      if (!btn || !$('setupDomainInput')) return;
      const chipVal = btn.dataset.domainChip;
      const tokens = $('setupDomainInput').value.trim().split(/\s+/).filter(Boolean);
      const idx = tokens.indexOf(chipVal);
      if (idx >= 0) tokens.splice(idx, 1);
      else tokens.push(chipVal);
      $('setupDomainInput').value = tokens.join(' ');
      renderSetupSubjectsAndDomains($('setupSubjectSelect') ? $('setupSubjectSelect').value : '');
      updateSetupTabPreview(resolveCtx());
    });

    on('setupAddItemBtn', 'click', () => {
      const cats = ['지식·이해', '과정·기능', '가치·태도'];
      setupDraft.items.push({
        id: `it_${Date.now()}_${setupDraft.items.length + 1}`,
        name: '',
        category: cats[setupDraft.items.length % cats.length]
      });
      renderSetupItemsList();
      const inputs = $('setupItemsList') ? $('setupItemsList').querySelectorAll('.setup-item-name') : [];
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    on('setupItemsList', 'input', (e) => {
      const inp = e.target.closest('.setup-item-name');
      if (!inp) return;
      const idx = Number(inp.dataset.setupItemIdx);
      if (setupDraft.items[idx]) {
        setupDraft.items[idx].name = inp.value;
        updateSetupTabPreview(resolveCtx());
      }
    });

    on('setupItemsList', 'change', (e) => {
      const sel = e.target.closest('.setup-item-cat');
      if (!sel) return;
      const idx = Number(sel.dataset.setupCatIdx);
      if (setupDraft.items[idx]) setupDraft.items[idx].category = sel.value;
    });

    on('setupItemsList', 'click', (e) => {
      const del = e.target.closest('.setup-item-del');
      if (!del) return;
      const ctx = resolveCtx();
      if (setupDraft.items.length <= 1) {
        if (ctx && ctx.showToast) ctx.showToast('평가항목은 최소 1개 이상 필요합니다.', 'warn');
        return;
      }
      setupDraft.items.splice(Number(del.dataset.delSetupItem), 1);
      renderSetupItemsList();
      updateSetupTabPreview(ctx);
    });

    function addSetupActivitiesFromInput() {
      const inp = $('setupNewActivityInput');
      if (!inp) return;
      const raw = inp.value.trim();
      if (!raw) return;
      raw.split(',').map((s) => s.trim()).filter(Boolean).forEach((act) => {
        if (!setupDraft.activities.includes(act)) setupDraft.activities.push(act);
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
      setupDraft.activities.splice(Number(del.dataset.delSetupAct), 1);
      renderSetupActivitiesChips();
    });

    // [현재 시트에 설정만 적용] — 현재 열려 있는 시트 수정용 (기존 학생 데이터 및 항목명 이관 유지)
    on('applyEvalSetupLocalBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('평가 설정 변경')) return;
      if (!applyEvalSetupDraftToMeta(ctx, { migrateItems: true, skipRender: false })) return;
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast('✅ 평가 설정을 현재 시트에 반영했습니다.', 'success');
    });

    // [✅ 확인 및 새 시트 만들기] — 이전 시트 안전 마감 + 선택 방식에 따른 완전 격리·초기화 + 탭 1 자동 전환
    on('confirmEvalSetupCreateBtn', 'click', async () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (!validateEvalSetupDraft(ctx)) return;

      const shortTitle = computeSetupShortTitle(ctx);
      const dataMode = getSelectedNewSheetDataMode();
      const hasGas = Boolean(global.SheetsSync && ctx.state.conn && ctx.state.conn.gasUrl);

      // 로컬 전용 모드에서 잠긴 워크스페이스를 직접 덮어쓰려는 경우에만 잠금 보호
      if (!hasGas && typeof ctx.guardLocked === 'function' && ctx.guardLocked('새 평가 시작')) return;

      const btn = $('confirmEvalSetupCreateBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '☁️ 새 시트 준비 중...';
      }

      const prevWsSnapshot = JSON.stringify(ctx.state.ws);
      try {
        const syncCtx = typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : ctx;

        // 1) 직전 연동 시트(예: 국어)에 미저장 변경분이 있으면 메타·행 변경 전에 먼저 안전 저장(Flush)
        if (hasGas && typeof global.SheetsSync.hasUnsavedChanges === 'function' && global.SheetsSync.hasUnsavedChanges()) {
          await global.SheetsSync.saveNow(syncCtx, { silent: true });
        }

        // 2) 새 평가 메타 적용 (복제 모드일 때만 항목명 이관 허용, 초기화 모드에서는 이관 차단)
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

        // 5) 깨끗하게 정제된 메모리 상태로 구글시트 새 페어(N-A / N-B) 생성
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
          renderHeaderSheetBadge(ctx);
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
          // 네트워크·GAS 생성 실패 시 이전 워크스페이스 상태 완전 복구(유실 방지)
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
          btn.textContent = '✅ 확인 및 새 시트 만들기';
        }
      }
    });

    // --- 4-3: 일괄 선택 · 적용 툴바 & Shift+클릭 범위 선택 ---
    on('batchSelectAllBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = true; });
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    });
    on('batchClearSelBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = false; });
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    });
    on('batchInvertSelBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = !r._checked; });
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    });
    on('batchSelectEmptyBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      const m = ctx.state.ws.meta || {};
      const items = m.items || [];
      let hit = 0;
      (ctx.state.ws.tab1Rows || []).forEach((r) => {
        const empty = m.mode === 'subject'
          ? items.some((it) => !String(r[it.name] || '').trim())
          : !String(r['종합관찰메모'] || '').trim();
        r._checked = empty;
        if (empty) hit++;
      });
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (ctx.showToast) {
        ctx.showToast(hit ? `미입력 학생 ${hit}명을 선택했습니다.` : '미입력 학생이 없습니다!', hit ? 'info' : 'success');
      }
    });
    on('batchLevelChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.batch-lvl-chip');
      if (!btn) return;
      const val = btn.dataset.batchLvl || '';
      batchState.selectedLevel = batchState.selectedLevel === val ? '' : val;
      renderBatchLevelChips();
    });
    on('batchCommonMemoInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyBatchToSelected(resolveCtx());
      }
    });
    on('batchApplyNowBtn', 'click', () => applyBatchToSelected(resolveCtx()));
    on('batchUndoBtn', 'click', () => undoBatchApply(resolveCtx()));

    on('tab1Tbody', 'click', (e) => {
      const chk = e.target.closest('.t1-chk');
      if (!chk) return;
      const ctx = resolveCtx();
      const tbody = $('tab1Tbody');
      if (!ctx || !tbody) return;
      const tr = chk.closest('tr');
      const idx = Array.from(tbody.children).indexOf(tr);
      if (idx === -1) return;

      if (e.shiftKey && batchState.lastCheckedIdx >= 0 && batchState.lastCheckedIdx !== idx) {
        const start = Math.min(batchState.lastCheckedIdx, idx);
        const end = Math.max(batchState.lastCheckedIdx, idx);
        const targetChecked = chk.checked;
        for (let i = start; i <= end; i++) {
          if (ctx.state.ws.tab1Rows[i]) ctx.state.ws.tab1Rows[i]._checked = targetChecked;
        }
        if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      } else {
        if (ctx.state.ws.tab1Rows[idx]) ctx.state.ws.tab1Rows[idx]._checked = chk.checked;
        setTimeout(() => refreshBatchBar(ctx), 0);
      }
      batchState.lastCheckedIdx = idx;
    });

    // --- 4-4: 명단 관리 & 장문 상세 메모장 ---
    on('openRosterPasteBtn', 'click', () => {
      if ($('rosterPasteTa')) $('rosterPasteTa').value = '';
      if ($('rosterPastePreviewCount')) $('rosterPastePreviewCount').textContent = '인식된 학생: 0명';
      if ($('rosterPasteModal')) $('rosterPasteModal').classList.remove('hidden');
    });
    on('closeRosterPasteModalBtn', 'click', () => $('rosterPasteModal') && $('rosterPasteModal').classList.add('hidden'));
    on('cancelRosterPasteBtn', 'click', () => $('rosterPasteModal') && $('rosterPasteModal').classList.add('hidden'));
    on('rosterPasteTa', 'input', () => {
      const parsed = parseRosterText($('rosterPasteTa').value);
      if ($('rosterPastePreviewCount')) $('rosterPastePreviewCount').textContent = `인식된 학생: ${parsed.length}명`;
    });

    function applyPastedRoster(replaceMode) {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('명단 붙여넣기')) return;
      const parsed = parseRosterText($('rosterPasteTa') ? $('rosterPasteTa').value : '');
      if (!parsed.length) {
        if (ctx.showToast) ctx.showToast('붙여넣은 명단에서 학생을 찾지 못했습니다.', 'warn');
        return;
      }
      if ($('rosterSaveDefaultChk') && $('rosterSaveDefaultChk').checked) {
        saveRosterList(parsed);
      }
      if (replaceMode) {
        ctx.state.ws.tab1Rows = parsed.map((p, idx) => createEmptyStudentRow(ctx, p.no, p.name, idx));
      } else {
        const baseNo = (ctx.state.ws.tab1Rows || []).length;
        parsed.forEach((p, i) => ctx.state.ws.tab1Rows.push(createEmptyStudentRow(ctx, baseNo + i + 1, p.name, i)));
      }
      if ($('rosterPasteModal')) $('rosterPasteModal').classList.add('hidden');
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast(`📋 명단 ${parsed.length}명을 반영했습니다.`, 'success');
    }

    on('replaceRosterPasteBtn', 'click', () => applyPastedRoster(true));
    on('appendRosterPasteBtn', 'click', () => applyPastedRoster(false));

    on('openSavedRosterBtn', 'click', () => {
      renderSavedRosterModal();
      if ($('savedRosterModal')) $('savedRosterModal').classList.remove('hidden');
    });
    on('closeSavedRosterModalBtn', 'click', () => $('savedRosterModal') && $('savedRosterModal').classList.add('hidden'));
    on('saveCurrentToRosterBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      const list = (ctx.state.ws.tab1Rows || [])
        .filter((r) => String(r['이름'] || '').trim())
        .map((r, i) => ({ no: r['번호'] || i + 1, name: String(r['이름']).trim() }));
      if (!list.length) {
        if (ctx.showToast) ctx.showToast('저장할 학생 이름이 없습니다.', 'warn');
        return;
      }
      saveRosterList(list);
      renderSavedRosterModal();
      if (ctx.showToast) ctx.showToast(`💾 우리 반 명단 ${list.length}명을 저장했습니다.`, 'success');
    });

    function loadSavedRosterToTab1(replaceMode) {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('명단 불러오기')) return;
      const list = loadSavedRosterList();
      if (!list.length) {
        if (ctx.showToast) ctx.showToast('저장된 명단이 없습니다.', 'warn');
        return;
      }
      if (replaceMode) {
        ctx.state.ws.tab1Rows = list.map((p, idx) => createEmptyStudentRow(ctx, p.no, p.name, idx));
      } else {
        const baseNo = (ctx.state.ws.tab1Rows || []).length;
        list.forEach((p, i) => ctx.state.ws.tab1Rows.push(createEmptyStudentRow(ctx, baseNo + i + 1, p.name, i)));
      }
      if ($('savedRosterModal')) $('savedRosterModal').classList.add('hidden');
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast(`👥 우리 반 명단 ${list.length}명을 불러왔습니다.`, 'success');
    }

    on('loadSavedRosterReplaceBtn', 'click', () => loadSavedRosterToTab1(true));
    on('loadSavedRosterAppendBtn', 'click', () => loadSavedRosterToTab1(false));
    on('fillFiveSampleBtn', 'click', () => fillFiveSampleRows(resolveCtx()));

    const closeDetailMemo = () => {
      const ctx = resolveCtx();
      if ($('detailMemoModal')) $('detailMemoModal').classList.add('hidden');
      if (ctx && typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    };
    on('closeDetailMemoModalBtn', 'click', closeDetailMemo);
    on('doneDetailMemoBtn', 'click', closeDetailMemo);
    on('detailMemoPrevBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      const rows = ctx.state.ws.tab1Rows || [];
      const idx = rows.findIndex((r) => r._id === detailMemoState.currentRowId);
      if (idx > 0) {
        detailMemoState.currentRowId = rows[idx - 1]._id;
        renderDetailMemoContent(ctx);
      }
    });
    on('detailMemoNextBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      const rows = ctx.state.ws.tab1Rows || [];
      const idx = rows.findIndex((r) => r._id === detailMemoState.currentRowId);
      if (idx >= 0 && idx < rows.length - 1) {
        detailMemoState.currentRowId = rows[idx + 1]._id;
        renderDetailMemoContent(ctx);
      }
    });
    on('detailMemoBody', 'click', (e) => {
      const btn = e.target.closest('.dm-lvl-btn');
      if (!btn) return;
      const ctx = resolveCtx();
      if (!ctx || (typeof ctx.guardLocked === 'function' && ctx.guardLocked('수준 변경'))) return;
      const r = (ctx.state.ws.tab1Rows || []).find((x) => x._id === detailMemoState.currentRowId);
      if (!r) return;
      const itemName = btn.dataset.dmItem;
      const lvl = btn.dataset.dmLvl;
      r[itemName] = normalizeLevelVal(r[itemName]) === lvl ? '' : lvl;
      renderDetailMemoContent(ctx);
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    });
    on('detailMemoBody', 'input', (e) => {
      const ctx = resolveCtx();
      if (!ctx || ctx.state.ws.locked) return;
      const r = (ctx.state.ws.tab1Rows || []).find((x) => x._id === detailMemoState.currentRowId);
      if (!r) return;
      const memoTa = e.target.closest('.dm-memo-ta');
      if (memoTa && typeof ctx.setItemMemo === 'function') {
        ctx.setItemMemo(r, memoTa.dataset.dmMemoItem, memoTa.value);
        if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
        return;
      }
      const fieldTa = e.target.closest('.dm-field-ta');
      if (fieldTa) {
        r[fieldTa.dataset.dmField] = fieldTa.value;
        if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      }
    });

    // --- 4-5: 백업 · 가이드 탭 이벤트 ---
    on('backupExportJsonBtn', 'click', () => exportWorkspaceJson(resolveCtx()));
    on('backupImportFileInput', 'change', (e) => {
      const file = e.target.files && e.target.files[0];
      handleBackupFileSelected(resolveCtx(), file);
    });
    on('backupImportCancelBtn', 'click', () => {
      backupState.pendingImportData = null;
      if ($('backupImportPreviewBox')) $('backupImportPreviewBox').classList.add('hidden');
      if ($('backupImportFileInput')) $('backupImportFileInput').value = '';
    });
    on('backupImportConfirmBtn', 'click', () => confirmBackupImport(resolveCtx()));

    on('backupAskResetBtn', 'click', () => {
      if ($('backupResetDefaultWrap')) $('backupResetDefaultWrap').classList.add('hidden');
      if ($('backupResetConfirmWrap')) $('backupResetConfirmWrap').classList.remove('hidden');
    });
    on('backupCancelResetBtn', 'click', () => {
      if ($('backupResetConfirmWrap')) $('backupResetConfirmWrap').classList.add('hidden');
      if ($('backupResetDefaultWrap')) $('backupResetDefaultWrap').classList.remove('hidden');
    });
    on('backupConfirmResetBtn', 'click', () => {
      const ctx = resolveCtx();
      if ($('backupResetConfirmWrap')) $('backupResetConfirmWrap').classList.add('hidden');
      if ($('backupResetDefaultWrap')) $('backupResetDefaultWrap').classList.remove('hidden');
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('데이터 초기화')) return;
      ctx.state.ws.tab1Rows = [];
      ctx.state.ws.tab2Rows = [];
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      renderBackupTab(ctx);
      if (ctx.showToast) ctx.showToast('🧹 현재 학생 데이터를 모두 비웠습니다.', 'info');
    });
  }

  global.AppFrame = {
    mount,
    bindEvents,
    getModeLabelInfo,
    openEvalSetupModal,
    renderHeaderSheetBadge,
    renderDistribution,
    renderRowDensityButtons,
    refreshBatchBar,
    openDetailMemoModal,
    deleteStudentRow,
    renderBackupTab,
    exportWorkspaceJson
  };
})(window);
