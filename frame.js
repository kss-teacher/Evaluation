/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 프레임·모달·시각화 모듈 (frame.js)
 *
 * [역할 - 4-1 ~ 4-5단계 통합]
 * - 4-1: 평가 설정 마법사 모달(#evalSetupModal), 헤더 시트명 배지, 3색 분포 바, 행 높이 제어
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
  // 2. 평가 설정 마법사 모달 HTML 템플릿 및 동적 마운트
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
      </div>

      <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
        <label class="flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
          <input type="checkbox" id="setupSeedRowsChk" checked class="accent-indigo-600" />
          <span>새 시트 준비 시 현재 학생 데이터 함께 담기</span>
        </label>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="cancelEvalSetupBtn" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold">취소</button>
          <button type="button" id="applyEvalSetupLocalBtn" class="px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold">설정만 적용</button>
          <button type="button" id="confirmEvalSetupCreateBtn" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">✅ 확인 및 단축 시트 준비</button>
        </div>
      </div>
    </div>
  </div>`;
  }

  // =========================================================================
  // 2-2. 4-4단계 명단 도구 바 & 모달 3종 HTML 템플릿 (붙여넣기 · 우리 반 명단 · 상세 메모장)
  // =========================================================================
  function buildRosterBarHtml() {
    return `
      <button type="button" id="openRosterPasteModalBtn" class="px-3 py-1.5 rounded-xl font-extrabold bg-slate-900 hover:bg-slate-800 text-white shadow-sm">📋 명단 일괄 붙여넣기</button>
      <button type="button" id="openSavedRosterModalBtn" class="px-3 py-1.5 rounded-xl font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200">👥 우리 반 명단</button>
      <button type="button" id="frameFillSample5Btn" class="px-3 py-1.5 rounded-xl font-bold bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200">✨ 샘플 5명 채우기</button>
    `;
  }

  function buildRosterPasteModalHtml() {
    return `
  <div id="rosterPasteModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
      <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <div>
          <h2 class="text-sm sm:text-base font-extrabold text-slate-900">📋 명단 일괄 붙여넣기</h2>
          <p class="text-[11px] text-slate-500 mt-0.5">엑셀·나이스·한글에서 복사한 학생 명단을 그대로 붙여넣으세요. (한 줄에 1명)</p>
        </div>
        <button type="button" id="closeRosterPasteModalBtn" class="px-2.5 py-1.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100">✕ 닫기</button>
      </div>

      <div class="p-5 overflow-y-auto space-y-4 flex-1">
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
          <div class="font-extrabold text-slate-700">지원 형식 안내 (자동 인식)</div>
          <div>• <span class="font-bold">번호 + 이름:</span> <code class="px-1 py-0.5 bg-white rounded border">1  강지유</code>, <code class="px-1 py-0.5 bg-white rounded border">2. 권지안</code>, 엑셀 2열 복사(탭 구분)</div>
          <div>• <span class="font-bold">이름만 나열:</span> <code class="px-1 py-0.5 bg-white rounded border">강지유</code> (번호 자동 부여)</div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label for="rosterPasteTa" class="font-extrabold text-slate-700">명단 붙여넣기 입력칸</label>
            <span id="rosterPasteCountBadge" class="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-extrabold">0명 인식됨</span>
          </div>
          <textarea id="rosterPasteTa" rows="8" placeholder="예시)&#10;1	강지유&#10;2	권지안&#10;3	김도운&#10;4	김별하&#10;5	김은우" class="w-full border border-slate-300 rounded-2xl p-3 text-xs leading-relaxed font-medium focus:border-indigo-500 focus:outline-none"></textarea>
        </div>

        <div id="rosterPastePreviewWrap" class="hidden space-y-1.5">
          <div class="text-[11px] font-extrabold text-slate-600">미리보기 (최대 12명 표시)</div>
          <div id="rosterPastePreviewChips" class="flex flex-wrap gap-1.5 p-2.5 rounded-2xl bg-indigo-50/60 border border-indigo-100"></div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div class="flex items-center gap-3 font-bold text-slate-700">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="rosterPasteMode" value="replace" checked class="accent-indigo-600" />
              <span>기존 명단 교체</span>
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="rosterPasteMode" value="append" class="accent-indigo-600" />
              <span>기존 명단 뒤에 추가</span>
            </label>
          </div>
          <label class="flex items-center gap-1.5 font-bold text-indigo-700 cursor-pointer">
            <input type="checkbox" id="rosterPasteAlsoSaveChk" checked class="accent-indigo-600" />
            <span>우리 반 기본 명단으로도 저장</span>
          </label>
        </div>
      </div>

      <div class="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
        <button type="button" id="cancelRosterPasteBtn" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold">취소</button>
        <button type="button" id="applyRosterPasteBtn" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm">✅ 명단 반영하기</button>
      </div>
    </div>
  </div>`;
  }

  function buildSavedRosterModalHtml() {
    return `
  <div id="savedRosterModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-xl w-full max-h-[88vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
      <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <div>
          <h2 class="text-sm sm:text-base font-extrabold text-slate-900">👥 우리 반 명단 저장 · 불러오기</h2>
          <p class="text-[11px] text-slate-500 mt-0.5">한 번 저장해 두면 새 평가를 만들 때마다 1클릭으로 우리 반 명단을 불러옵니다.</p>
        </div>
        <button type="button" id="closeSavedRosterModalBtn" class="px-2.5 py-1.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100">✕ 닫기</button>
      </div>

      <div class="p-5 overflow-y-auto space-y-4 flex-1">
        <div class="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 flex flex-wrap items-center justify-between gap-2">
          <div class="space-y-0.5">
            <div class="font-extrabold text-indigo-950">현재 표의 학생 명단 저장</div>
            <div id="currentTableRosterSummary" class="text-[11px] text-indigo-700">현재 표에 등록된 학생 0명</div>
          </div>
          <button type="button" id="saveCurrentRosterBtn" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm">💾 현재 명단 저장</button>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h3 class="font-extrabold text-slate-800">저장된 우리 반 기본 명단</h3>
            <span id="savedRosterMetaLabel" class="text-[11px] text-slate-400">저장 기록 없음</span>
          </div>
          <div id="savedRosterChipsBox" class="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 min-h-[76px] flex flex-wrap gap-1.5 items-start"></div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div class="flex items-center gap-3 font-bold text-slate-700">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="savedRosterLoadMode" value="replace" checked class="accent-emerald-600" />
              <span>현재 표 교체</span>
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="savedRosterLoadMode" value="append" class="accent-emerald-600" />
              <span>현재 표 뒤에 추가</span>
            </label>
          </div>
          <button type="button" id="clearSavedRosterBtn" class="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold">🗑️ 저장 명단 비우기</button>
        </div>
      </div>

      <div class="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
        <button type="button" id="cancelSavedRosterBtn" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold">닫기</button>
        <button type="button" id="loadSavedRosterBtn" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold shadow-sm">📥 우리 반 명단 불러오기</button>
      </div>
    </div>
  </div>`;
  }

  function buildDetailMemoModalHtml() {
    return `
  <div id="detailMemoModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
      <div class="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div class="flex flex-wrap items-center gap-2">
          <span id="detailMemoStudentBadge" class="px-3 py-1 rounded-full bg-indigo-600 text-white text-xs font-extrabold">1번 학생</span>
          <span id="detailMemoModeBadge" class="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">장문 상세 메모장</span>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" id="detailMemoPrevBtn" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-slate-700">◀ 이전 학생</button>
          <button type="button" id="detailMemoNextBtn" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-slate-700">다음 학생 ▶</button>
          <button type="button" id="closeDetailMemoModalBtn" class="px-2.5 py-1.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100">✕ 닫기</button>
        </div>
      </div>

      <div id="detailMemoBody" class="p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50/40"></div>

      <div class="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
        <span id="detailMemoCharInfo" class="text-[11px] font-bold text-slate-500">총 메모 0자</span>
        <div class="flex items-center gap-2">
          <button type="button" id="cancelDetailMemoBtn" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold">취소</button>
          <button type="button" id="saveDetailMemoBtn" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm">✅ 저장 및 반영</button>
        </div>
      </div>
    </div>
  </div>`;
  }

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

    const mountHost = $('frameModalsMount') || document.body;

    // 4-1: 평가 설정 마법사 모달
    if (!$('evalSetupModal')) {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = buildEvalSetupModalHtml().trim();
      if (wrapper.firstElementChild) mountHost.appendChild(wrapper.firstElementChild);
    }

    // 4-3: 일괄 선택·적용 툴바
    const batchHost = $('frameBatchBarMount');
    if (batchHost && !$('frameBatchBar')) {
      batchHost.innerHTML = buildBatchBarHtml();
    }

    // 4-4: 명단 관리 도구 바 & 모달 3종
    const rosterHost = $('frameRosterBarMount');
    if (rosterHost && !$('openRosterPasteBtn')) {
      rosterHost.innerHTML = buildRosterBarHtml();
    }
    if (!$('rosterPasteModal')) {
      const w1 = document.createElement('div');
      w1.innerHTML = buildRosterPasteModalHtml().trim();
      if (w1.firstElementChild) mountHost.appendChild(w1.firstElementChild);
    }
    if (!$('savedRosterModal')) {
      const w2 = document.createElement('div');
      w2.innerHTML = buildSavedRosterModalHtml().trim();
      if (w2.firstElementChild) mountHost.appendChild(w2.firstElementChild);
    }
    if (!$('detailMemoModal')) {
      const w3 = document.createElement('div');
      w3.innerHTML = buildDetailMemoModalHtml().trim();
      if (w3.firstElementChild) mountHost.appendChild(w3.firstElementChild);
    }

    // 4-5: 백업·가이드 탭 UI
    const backupHost = $('frameBackupTabMount');
    if (backupHost && !$('frameBackupTabInner')) {
      backupHost.innerHTML = buildBackupTabHtml();
    }
  }

  // =========================================================================
  // 2-B. 4-3단계: 일괄 선택 · 원클릭 일괄 적용 툴바 HTML 및 제어 로직
  // =========================================================================
  function buildBatchBarHtml() {
    const chipsHtml = BATCH_LEVEL_CHIPS.map((c) =>
      `<button type="button" data-batch-level="${c.value}" class="batch-lvl-chip px-2.5 py-1 rounded-xl border text-xs font-extrabold transition ${c.idleCls}">${c.label}</button>`
    ).join('');

    return `
      <div id="frameBatchBar" class="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3 space-y-2.5 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-slate-200 font-extrabold text-slate-800 cursor-pointer hover:bg-slate-50">
              <input type="checkbox" id="batchSelectAllChk" class="accent-indigo-600" />
              <span id="batchSelectedCountLabel">전체선택 (0명)</span>
            </label>
            <button type="button" id="batchSelectEmptyBtn" class="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700">미입력만 선택</button>
            <button type="button" id="batchInvertSelectBtn" class="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700">선택 반전</button>
            <button type="button" id="batchClearSelectBtn" class="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-600">선택 해제</button>
            <span class="text-[11px] text-slate-400 font-semibold hidden sm:inline">· Shift+클릭 범위 선택</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 font-extrabold text-emerald-800 cursor-pointer">
              <input type="checkbox" id="batchEmptyOnlyChk" checked class="accent-emerald-600" />
              <span>🛡️ 빈 칸만 채우기</span>
            </label>
            <label class="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-white border border-slate-200 font-bold text-slate-700 cursor-pointer">
              <input type="checkbox" id="batchUncheckAfterChk" checked class="accent-indigo-600" />
              <span>적용 후 체크 해제</span>
            </label>
            <button type="button" id="batchUndoBtn" disabled class="px-2.5 py-1 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 disabled:hover:bg-amber-50 text-amber-800 font-extrabold transition">↩ 일괄적용 되돌리기</button>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-100/80">
          <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <select id="batchTargetSelect" class="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-white font-extrabold text-slate-800 max-w-[240px]"></select>
            <div id="batchLevelChipsWrap" class="inline-flex flex-wrap items-center gap-1">${chipsHtml}</div>
            <input id="batchCommonMemoInput" type="text" placeholder="공통 메모(선택 · 전체 항목 시 종합관찰메모 반영)" class="flex-1 min-w-[180px] border border-slate-300 rounded-xl px-3 py-1.5 bg-white text-xs focus:border-indigo-400 focus:outline-none" />
          </div>
          <button type="button" id="batchApplyBtn" class="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm whitespace-nowrap transition">✓ 선택 학생 일괄적용</button>
        </div>
      </div>
    `;
  }

  function renderBatchLevelChips() {
    const wrap = $('batchLevelChipsWrap');
    if (!wrap) return;
    wrap.querySelectorAll('.batch-lvl-chip').forEach((btn) => {
      const cfg = BATCH_LEVEL_CHIPS.find((c) => c.value === btn.dataset.batchLevel);
      if (!cfg) return;
      const isAct = batchState.selectedLevel === cfg.value;
      btn.className = `batch-lvl-chip px-2.5 py-1 rounded-xl border text-xs font-extrabold transition ${isAct ? cfg.activeCls : cfg.idleCls}`;
    });
  }

  function refreshBatchBar(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !$('frameBatchBar')) return;

    const rows = ctx.state.ws.tab1Rows || [];
    const m = ctx.state.ws.meta || {};
    const checkedCount = rows.filter((r) => r._checked).length;

    const selAllChk = $('batchSelectAllChk');
    const selLabel = $('batchSelectedCountLabel');
    if (selAllChk) {
      selAllChk.checked = rows.length > 0 && checkedCount === rows.length;
      selAllChk.indeterminate = checkedCount > 0 && checkedCount < rows.length;
    }
    if (selLabel) {
      selLabel.textContent = `전체선택 (${checkedCount}명)`;
    }

    const undoBtn = $('batchUndoBtn');
    if (undoBtn) {
      undoBtn.disabled = batchState.undoStack.length === 0;
      undoBtn.textContent = batchState.undoStack.length > 0
        ? `↩ 일괄적용 되돌리기 (${batchState.undoStack.length})`
        : '↩ 일괄적용 되돌리기';
    }

    const targetSel = $('batchTargetSelect');
    if (targetSel) {
      const prevVal = targetSel.value;
      const options = [];
      if (m.mode === 'subject') {
        options.push({ value: '__ALL_ITEMS__', label: '전체 항목 일괄' });
        (m.items || []).forEach((it, idx) => {
          const letter = String.fromCharCode(65 + (idx % 26));
          const shortName = String(it.name || '').length > 20
            ? `${String(it.name).slice(0, 20)}…`
            : String(it.name || '');
          options.push({ value: `item::${it.name}`, label: `[${letter}] ${shortName}` });
        });
        options.push({ value: 'field::종합관찰메모', label: '종합 관찰 메모' });
      } else if (m.mode === 'creative_auto_club') {
        options.push({ value: 'field::자율·자치 활동', label: '자율·자치 활동' });
        options.push({ value: 'field::자율·자치 역할·메모', label: '자율·자치 역할·메모' });
        options.push({ value: 'field::동아리명', label: '동아리명' });
        options.push({ value: 'field::종합관찰메모', label: '종합 관찰 메모' });
      } else if (m.mode === 'creative_career') {
        options.push({ value: 'field::진로 흥미·특기', label: '진로 흥미·특기' });
        options.push({ value: 'field::진로 활동', label: '진로 활동' });
        options.push({ value: 'field::진로 역할·메모', label: '진로 역할·메모' });
        options.push({ value: 'field::종합관찰메모', label: '종합 관찰 메모' });
      } else {
        options.push({ value: 'field::구체적 행동 사례', label: '구체적 행동 사례' });
        options.push({ value: 'field::성장·변화 메모', label: '성장·변화 메모' });
        options.push({ value: 'field::종합관찰메모', label: '종합 관찰 메모' });
      }

      const sig = options.map((o) => `${o.value}=${o.label}`).join('|');
      if (targetSel.dataset.optionsSig !== sig) {
        targetSel.innerHTML = options.map((o) =>
          `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`
        ).join('');
        targetSel.dataset.optionsSig = sig;
        if (options.some((o) => o.value === prevVal)) {
          targetSel.value = prevVal;
        }
      }

      const curTarget = targetSel.value;
      const showLevelChips = m.mode === 'subject' && (curTarget === '__ALL_ITEMS__' || curTarget.startsWith('item::'));
      const chipsWrap = $('batchLevelChipsWrap');
      if (chipsWrap) chipsWrap.classList.toggle('hidden', !showLevelChips);

      const memoInp = $('batchCommonMemoInput');
      if (memoInp) {
        memoInp.placeholder = curTarget === '__ALL_ITEMS__'
          ? '공통 메모(선택 · 종합관찰메모에 반영)'
          : curTarget.startsWith('item::')
            ? '선택 항목 공통 관찰 메모(선택)'
            : '선택한 열에 일괄 입력할 내용';
      }
    }

    renderBatchLevelChips();
  }

  function isRowIncompleteForBatch(ws, row) {
    const m = (ws && ws.meta) || {};
    if (m.mode === 'subject') {
      const items = m.items || [];
      if (!items.length) return false;
      return items.some((it) => !String(row[it.name] || '').trim());
    }
    if (m.mode === 'creative_auto_club') {
      return !String(row['자율·자치 활동'] || '').trim() || !String(row['자율·자치 역할·메모'] || '').trim();
    }
    if (m.mode === 'creative_career') {
      return !String(row['진로 흥미·특기'] || '').trim() || !String(row['진로 활동'] || '').trim();
    }
    return !String(row['구체적 행동 사례'] || '').trim();
  }

  function syncTab1CheckboxesToDom(ctx) {
    const tbody = $('tab1Tbody');
    if (!tbody || !ctx || !ctx.state || !ctx.state.ws) return;
    const rows = ctx.state.ws.tab1Rows || [];
    const chks = tbody.querySelectorAll('.t1-chk');
    chks.forEach((chk, idx) => {
      if (rows[idx]) chk.checked = Boolean(rows[idx]._checked);
    });
    if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
    refreshBatchBar(ctx);
  }

  function applyBatchToSelectedRows(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('일괄 적용')) return;

    const ws = ctx.state.ws;
    const rows = ws.tab1Rows || [];
    const targets = rows.filter((r) => r._checked);
    if (!targets.length) {
      if (ctx.showToast) ctx.showToast('일괄 적용할 학생을 먼저 체크해 주세요.', 'warn');
      return;
    }

    const targetVal = $('batchTargetSelect') ? $('batchTargetSelect').value : '__ALL_ITEMS__';
    const memoInp = $('batchCommonMemoInput');
    const memoVal = memoInp ? memoInp.value.trim() : '';
    const isLevelTarget = ws.meta.mode === 'subject' && (targetVal === '__ALL_ITEMS__' || targetVal.startsWith('item::'));
    const levelVal = isLevelTarget ? batchState.selectedLevel : '';

    if (!levelVal && !memoVal) {
      if (ctx.showToast) {
        ctx.showToast(
          isLevelTarget
            ? '적용할 성취 수준(상/중/성장/지원)을 고르거나 공통 메모를 입력해 주세요.'
            : '일괄 입력할 내용을 입력해 주세요.',
          'warn'
        );
      }
      return;
    }

    const emptyOnly = $('batchEmptyOnlyChk') ? $('batchEmptyOnlyChk').checked : true;
    const uncheckAfter = $('batchUncheckAfterChk') ? $('batchUncheckAfterChk').checked : true;

    // 1) 되돌리기용 깊은 스냅샷 저장 (최대 10단계 보관)
    const snapshot = JSON.parse(JSON.stringify(rows));
    let changedCells = 0;

    targets.forEach((row) => {
      if (targetVal === '__ALL_ITEMS__' && ws.meta.mode === 'subject') {
        if (levelVal) {
          (ws.meta.items || []).forEach((it) => {
            const cur = String(row[it.name] || '').trim();
            if (!emptyOnly || !cur) {
              if (cur !== levelVal) {
                row[it.name] = levelVal;
                changedCells++;
              }
            }
          });
        }
        if (memoVal) {
          const curGen = String(row['종합관찰메모'] || '').trim();
          if (!emptyOnly || !curGen) {
            if (curGen !== memoVal) {
              row['종합관찰메모'] = memoVal;
              changedCells++;
            }
          }
        }
      } else if (targetVal.startsWith('item::')) {
        const itemName = targetVal.slice('item::'.length);
        if (levelVal) {
          const cur = String(row[itemName] || '').trim();
          if (!emptyOnly || !cur) {
            if (cur !== levelVal) {
              row[itemName] = levelVal;
              changedCells++;
            }
          }
        }
        if (memoVal) {
          const curMemo = typeof ctx.getItemMemo === 'function' ? ctx.getItemMemo(row, itemName).trim() : '';
          if (!emptyOnly || !curMemo) {
            if (curMemo !== memoVal && typeof ctx.setItemMemo === 'function') {
              ctx.setItemMemo(row, itemName, memoVal);
              changedCells++;
            }
          }
        }
      } else if (targetVal.startsWith('field::')) {
        const fieldName = targetVal.slice('field::'.length);
        if (memoVal) {
          const curVal = String(row[fieldName] || '').trim();
          if (!emptyOnly || !curVal) {
            if (curVal !== memoVal) {
              row[fieldName] = memoVal;
              changedCells++;
            }
          }
        }
      }

      if (uncheckAfter) row._checked = false;
    });

    if (changedCells === 0) {
      if (ctx.showToast) {
        ctx.showToast(
          emptyOnly
            ? '선택한 학생들의 대상 칸이 이미 모두 채워져 있어 변경된 내용이 없습니다.'
            : '변경된 내용이 없습니다.',
          'info'
        );
      }
      if (uncheckAfter) syncTab1CheckboxesToDom(ctx);
      return;
    }

    batchState.undoStack.push(snapshot);
    if (batchState.undoStack.length > 10) batchState.undoStack.shift();

    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    refreshBatchBar(ctx);

    if (ctx.showToast) {
      ctx.showToast(`✅ ${targets.length}명 대상 ${changedCells}칸 일괄 적용 완료! (필요 시 [↩ 되돌리기] 가능)`, 'success');
    }
  }

  function undoLastBatchApply(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('일괄적용 되돌리기')) return;
    if (!batchState.undoStack.length) return;

    const prevRows = batchState.undoStack.pop();
    ctx.state.ws.tab1Rows = prevRows;

    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
    refreshBatchBar(ctx);

    if (ctx.showToast) ctx.showToast('↩ 직전 일괄적용 이전 상태로 복구했습니다.', 'info');
  }

  // =========================================================================
  // 3. 상단 헤더 시트명 배지 · 3색 성취도 분포 바 · 행 높이 버튼 렌더러 (3단계 이관)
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

  // =========================================================================
  // 5. 일괄 선택 · 원클릭 일괄 적용 툴바 (4-3단계)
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

    // 되돌리기 스냅샷 저장 (최대 10단계)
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
  // 6. 명단 관리 도구 & 장문 상세 메모장(⤢) & 행 삭제 (4-4단계)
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

  function createEmptyStudentRow(ctx, no, name) {
    const m = (ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    const cd = getCreativeDefaults(ctx);
    return {
      _id: `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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

    ctx.state.ws.tab1Rows = samples.map((s) => {
      const row = createEmptyStudentRow(ctx, s.no, s.name);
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
        html += `<div class="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="font-extrabold text-slate-800">${escapeHtml(it.name)}</div>
            <div class="inline-flex flex-wrap gap-1">
              ${BATCH_LEVEL_CHIPS.map((c) => {
                const act = curLvl === c.value;
                return `<button type="button" data-dm-item="${escapeHtml(it.name)}" data-dm-lvl="${c.value}" class="dm-lvl-btn px-2.5 py-1 rounded-lg border text-[11px] font-extrabold transition ${act ? c.activeCls : c.idleCls}">${c.label}</button>`;
              }).join('')}
            </div>
          </div>
          <textarea data-dm-memo-item="${escapeHtml(it.name)}" rows="3" placeholder="이 항목에 대한 구체적인 관찰 내용을 자유롭게 기록하세요..." class="dm-memo-ta w-full border border-slate-300 rounded-xl p-2.5 bg-white text-xs leading-relaxed">${escapeHtml(curMemo)}</textarea>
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
          <textarea data-dm-field="${escapeHtml(f)}" rows="3" class="dm-field-ta w-full border border-slate-300 rounded-xl p-2.5 bg-white text-xs leading-relaxed">${escapeHtml(r[f] || '')}</textarea>
        </div>`;
      });
    }

    html += `<div class="p-3.5 rounded-2xl border border-violet-200 bg-violet-50/40 space-y-1.5">
      <label class="block font-extrabold text-violet-800">종합 관찰 메모 (전반적 태도 · 성장 스토리)</label>
      <textarea data-dm-field="종합관찰메모" rows="4" placeholder="학생의 전반적인 수업 태도, 친구 관계, 변화 과정을 길게 기록해 두면 AI 생성 시 자연스럽게 반영됩니다." class="dm-field-ta w-full border border-violet-300 rounded-xl p-2.5 bg-white text-xs leading-relaxed">${escapeHtml(r['종합관찰메모'] || '')}</textarea>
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
  // 7. 백업 · 가이드 탭 UI 및 JSON 백업/복원 (4-5단계)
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
        <!-- JSON 백업 & 복원 카드 -->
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

          <!-- 복원 미리보기 및 인라인 확정 영역 (confirm() 미사용) -->
          <div id="backupImportPreviewBox" class="hidden p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2.5">
            <div class="font-extrabold text-indigo-900" id="backupImportPreviewTitle">복원할 파일 확인</div>
            <div class="text-[11px] text-indigo-800 space-y-0.5" id="backupImportPreviewMeta"></div>
            <div class="flex items-center justify-end gap-2 pt-1">
              <button type="button" id="backupImportCancelBtn" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 font-bold">취소</button>
              <button type="button" id="backupImportConfirmBtn" class="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">✅ 이 백업으로 복원하기</button>
            </div>
          </div>

          <!-- 현재 표 데이터 초기화 안전 확인 -->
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

        <!-- 단축키 & 핵심 사용 가이드 카드 -->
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
  // 8. 프레임 이벤트 바인딩 (1회만 안전 등록)
  // =========================================================================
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

    // 행 높이 조절 버튼
    document.querySelectorAll('.row-density-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ctx = resolveCtx();
        if (!ctx || !ctx.state) return;
        ctx.state.rowDensity = btn.dataset.density || 'normal';
        renderRowDensityButtons(ctx);
        if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      });
    });

    // 4-3단계: 탭 1 체크박스 Shift+클릭 범위 선택 및 선택 카운트 실시간 동기화
    on('tab1Tbody', 'click', (e) => {
      const chk = e.target.closest('.t1-chk');
      if (!chk) return;
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      const tbody = $('tab1Tbody');
      const tr = chk.closest('tr');
      const idx = tbody ? Array.from(tbody.children).indexOf(tr) : -1;
      if (idx === -1) return;

      const rows = ctx.state.ws.tab1Rows || [];
      if (e.shiftKey && batchState.lastCheckedIdx !== null && batchState.lastCheckedIdx !== idx) {
        const start = Math.min(batchState.lastCheckedIdx, idx);
        const end = Math.max(batchState.lastCheckedIdx, idx);
        const targetChecked = chk.checked;
        for (let i = start; i <= end; i++) {
          if (rows[i]) rows[i]._checked = targetChecked;
        }
        syncTab1CheckboxesToDom(ctx);
      } else {
        if (rows[idx]) rows[idx]._checked = chk.checked;
        setTimeout(() => refreshBatchBar(ctx), 0);
      }
      batchState.lastCheckedIdx = idx;
    });

    // 4-3단계: 일괄 선택·적용 툴바 이벤트
    on('batchSelectAllChk', 'change', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      const checked = e.target.checked;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = checked; });
      syncTab1CheckboxesToDom(ctx);
    });

    on('batchSelectEmptyBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      let hit = 0;
      (ctx.state.ws.tab1Rows || []).forEach((r) => {
        const inc = isRowIncompleteForBatch(ctx.state.ws, r);
        r._checked = inc;
        if (inc) hit++;
      });
      syncTab1CheckboxesToDom(ctx);
      if (ctx.showToast) {
        ctx.showToast(hit ? `미입력 학생 ${hit}명을 선택했습니다.` : '미입력 학생이 없습니다!', hit ? 'info' : 'success');
      }
    });

    on('batchInvertSelectBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = !r._checked; });
      syncTab1CheckboxesToDom(ctx);
    });

    on('batchClearSelectBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = false; });
      syncTab1CheckboxesToDom(ctx);
    });

    on('batchTargetSelect', 'change', () => refreshBatchBar(resolveCtx()));

    on('batchLevelChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.batch-lvl-chip');
      if (!btn) return;
      const val = btn.dataset.batchLevel;
      batchState.selectedLevel = batchState.selectedLevel === val ? '' : val;
      renderBatchLevelChips();
    });

    on('batchCommonMemoInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyBatchToSelectedRows(resolveCtx());
      }
    });

    on('batchApplyBtn', 'click', () => applyBatchToSelectedRows(resolveCtx()));
    on('batchUndoBtn', 'click', () => undoLastBatchApply(resolveCtx()));

    // 평가 설정 마법사 열기/닫기
    on('openEvalSetupModalBtn', 'click', () => openEvalSetupModal(resolveCtx()));

    on('openEvalSetupModalBtn', 'click', () => openEvalSetupModal(resolveCtx()));
    on('closeEvalSetupModalBtn', 'click', () => {
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
    });
    on('cancelEvalSetupBtn', 'click', () => {
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
    });

    // 기본 학급 정보·제목 변경 시 단축 탭명 실시간 미리보기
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

    // 2022 개정 공식 영역 칩 토글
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

    // 가변 평가항목 추가·수정·삭제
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

    // 수업 활동 풀 추가·삭제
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

    // [설정만 적용]
    on('applyEvalSetupLocalBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('평가 설정 변경')) return;
      if (!applyEvalSetupDraftToMeta(ctx)) return;
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast('✅ 평가 설정을 현재 워크스페이스에 반영했습니다.', 'success');
    });

    // [✅ 확인 및 단축 시트 준비]
    on('confirmEvalSetupCreateBtn', 'click', async () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('새 평가 시트 준비')) return;
      if (!applyEvalSetupDraftToMeta(ctx)) return;

      const shortTitle = computeSetupShortTitle(ctx);
      const seedChk = $('setupSeedRowsChk');
      const seedCurrentRows = seedChk ? seedChk.checked : true;

      if (!global.SheetsSync || !ctx.state.conn || !ctx.state.conn.gasUrl) {
        if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
        if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
        if (ctx.showToast) {
          ctx.showToast('✅ 평가 설정을 적용했습니다. (구글시트 생성은 [🔑 GAS·AI] 연결 후 가능합니다.)', 'info');
        }
        return;
      }

      const btn = $('confirmEvalSetupCreateBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '☁️ 시트 준비 중...';
      }
      try {
        const syncCtx = typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : ctx;
        const res = await global.SheetsSync.createPair(syncCtx, { title: shortTitle, seedCurrentRows });
        if (res && res.ok) {
          if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
          renderHeaderSheetBadge(ctx);
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '✅ 확인 및 단축 시트 준비';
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
      (ctx.state.ws.tab1Rows || []).forEach((r) => {
        if (m.mode === 'subject') {
          r._checked = items.some((it) => !String(r[it.name] || '').trim());
        } else {
          r._checked = !String(r['종합관찰메모'] || '').trim();
        }
      });
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    });
    on('batchLevelChipsWrap', 'click', (e) => {
      const btn = e.target.closest('.batch-lvl-chip');
      if (!btn) return;
      batchState.selectedLevel = btn.dataset.batchLvl || '상';
      renderBatchLevelChips();
    });
    on('batchApplyNowBtn', 'click', () => applyBatchToSelected(resolveCtx()));
    on('batchUndoBtn', 'click', () => undoBatchApply(resolveCtx()));

    // Shift+클릭 범위 선택 (tab1Tbody 체크박스 위임)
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
        ctx.state.ws.tab1Rows = parsed.map((p) => createEmptyStudentRow(ctx, p.no, p.name));
      } else {
        const baseNo = (ctx.state.ws.tab1Rows || []).length;
        parsed.forEach((p, i) => ctx.state.ws.tab1Rows.push(createEmptyStudentRow(ctx, baseNo + i + 1, p.name)));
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
        ctx.state.ws.tab1Rows = list.map((p) => createEmptyStudentRow(ctx, p.no, p.name));
      } else {
        const baseNo = (ctx.state.ws.tab1Rows || []).length;
        list.forEach((p, i) => ctx.state.ws.tab1Rows.push(createEmptyStudentRow(ctx, baseNo + i + 1, p.name)));
      }
      if ($('savedRosterModal')) $('savedRosterModal').classList.add('hidden');
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast(`👥 우리 반 명단 ${list.length}명을 불러왔습니다.`, 'success');
    }

    on('loadSavedRosterReplaceBtn', 'click', () => loadSavedRosterToTab1(true));
    on('loadSavedRosterAppendBtn', 'click', () => loadSavedRosterToTab1(false));
    on('fillFiveSampleBtn', 'click', () => fillFiveSampleRows(resolveCtx()));

    // 장문 상세 메모장 이벤트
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
