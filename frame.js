/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 프레임·모달·시각화 모듈 (frame.js)
 *
 * [역할 - 4-1단계]
 * - 2단계 평가 설정 마법사 모달(#evalSetupModal) 동적 마운트 및 전체 이벤트 제어
 * - 3단계 헤더 시트명 배지(#headerSheetTitleBadge) 실시간 렌더링
 * - 3단계 상단 3색 성취도 분포 바(#distributionSummary, #distributionBarWrap) 실시간 갱신
 * - 3단계 행 높이 조절(.row-density-btn) 상태 관리 및 UI 동기화
 * - 향후 4-3~4-5단계(일괄 수정 툴바, 명단 관리·상세 메모장, 백업·가이드 탭) 확장 거점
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

  const setupDraft = {
    items: [],
    activities: []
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

  function mount(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    // 평가 설정 마법사 모달이 DOM에 없으면 지정 마운트 포인트(#frameModalsMount) 또는 body에 삽입
    if (!$('evalSetupModal')) {
      const mountHost = $('frameModalsMount') || document.body;
      const wrapper = document.createElement('div');
      wrapper.innerHTML = buildEvalSetupModalHtml().trim();
      if (wrapper.firstElementChild) {
        mountHost.appendChild(wrapper.firstElementChild);
      }
    }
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
  }

  function renderRowDensityButtons(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state) return;
    document.querySelectorAll('.row-density-btn').forEach((btn) => {
      const active = btn.dataset.density === ctx.state.rowDensity;
      btn.className = `row-density-btn px-2 py-0.5 rounded-lg transition ${active ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'text-slate-600 hover:text-slate-900'}`;
    });
  }

  // =========================================================================
  // 4. 평가 설정 마법사 모달 내부 상태·렌더링·적용 (2단계 이관)
  // =========================================================================
  function computeSetupShortTitle(ctx) {
    const manualInp = $('setupShortTitleInput');
    const manual = manualInp ? manualInp.value.trim() : '';
    if (manual) return manual;

    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    const mode = m.mode || 'subject';
    if (mode === 'creative_auto_club') return '창체 자율동아리';
    if (mode === 'creative_career') return '창체 진로';
    if (mode === 'behavior') return '행동특성 종합의견';

    const subjSel = $('setupSubjectSelect');
    const domInp = $('setupDomainInput');
    const subj = (subjSel && subjSel.value) || m.subject || '교과';
    const dom = domInp ? domInp.value.trim() : '';
    if (dom) return `${subj} ${dom}`.trim().slice(0, 22);
    const firstItem = setupDraft.items[0] && setupDraft.items[0].name
      ? setupDraft.items[0].name.slice(0, 10)
      : '수행평가';
    return `${subj} ${firstItem}`.trim();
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

    const hintEl = $('setupMetaSummaryHint');
    if (hintEl) {
      const y = $('setupYearSelect') ? $('setupYearSelect').value : '';
      const sem = $('setupSemesterSelect') ? $('setupSemesterSelect').value : '';
      const g = $('setupGradeSelect') ? $('setupGradeSelect').value : '';
      const cls = ($('setupClassInput') && $('setupClassInput').value) || '1';
      hintEl.textContent = `${y}학년도 ${sem}학기 ${g}학년 ${cls}반 상세 정보·성취기준·활동 풀은 숨김 시트(_APP_META)에 함께 보관됩니다.`;
    }
  }

  function renderSetupSubjectsAndDomains(preferredSubject = '') {
    const wr = getWR();
    const g = Number($('setupGradeSelect') ? $('setupGradeSelect').value : 3) || 3;
    const subjects = typeof wr.getSubjectsForGrade === 'function'
      ? wr.getSubjectsForGrade(g)
      : ['국어', '수학'];

    const subjSel = $('setupSubjectSelect');
    const curSubj = subjects.includes(preferredSubject)
      ? preferredSubject
      : (subjSel && subjects.includes(subjSel.value) ? subjSel.value : subjects[0]);

    if (subjSel) {
      subjSel.innerHTML = subjects.map((s) =>
        `<option value="${escapeHtml(s)}" ${s === curSubj ? 'selected' : ''}>${escapeHtml(s)}</option>`
      ).join('');
    }

    const domains = typeof wr.getDomainsForSubjectAndGrade === 'function'
      ? wr.getDomainsForSubjectAndGrade(curSubj, g)
      : [];
    const domInp = $('setupDomainInput');
    const curDomTokens = domInp ? domInp.value.trim().split(/\s+/).filter(Boolean) : [];

    const chipsEl = $('setupDomainChips');
    if (chipsEl) {
      chipsEl.innerHTML = domains.length
        ? domains.map((d) => {
            const active = curDomTokens.includes(d);
            const cls = active
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50';
            return `<button type="button" data-domain-chip="${escapeHtml(d)}" class="setup-domain-chip px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${cls}">${active ? '✓ ' : '+ '}${escapeHtml(d)}</button>`;
          }).join('')
        : '<span class="text-[11px] text-slate-400">표시할 2022 개정 공식 영역이 없습니다. 위 입력칸에 직접 입력해 주세요.</span>';
    }
  }

  function renderSetupItemsList() {
    const listEl = $('setupItemsList');
    if (!listEl) return;
    const categories = ['지식·이해', '과정·기능', '가치·태도'];
    listEl.innerHTML = setupDraft.items.map((it, idx) => {
      const letter = String.fromCharCode(65 + (idx % 26));
      return `<div class="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-2xl border border-slate-200 bg-slate-50/50">
        <span class="w-7 h-7 shrink-0 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-extrabold text-xs">${letter}</span>
        <input type="text" data-setup-item-idx="${idx}" value="${escapeHtml(it.name)}" placeholder="평가항목 또는 성취기준 기반 평가요소 입력" class="setup-item-name flex-1 min-w-[180px] border border-slate-300 rounded-xl px-3 py-2 bg-white font-semibold text-slate-800" />
        <select data-setup-cat-idx="${idx}" class="setup-item-cat border border-slate-300 rounded-xl px-2.5 py-2 bg-white font-bold text-slate-700">
          ${categories.map((c) => `<option value="${c}" ${(it.category || '지식·이해') === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <button type="button" data-del-setup-item="${idx}" class="setup-item-del px-2.5 py-2 rounded-xl text-rose-500 hover:bg-rose-50 font-extrabold" title="항목 삭제">✕</button>
      </div>`;
    }).join('');
  }

  function renderSetupActivitiesChips() {
    const el = $('setupActivitiesChips');
    if (!el) return;
    el.innerHTML = setupDraft.activities.length
      ? setupDraft.activities.map((act, idx) => `
          <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-50 border border-violet-200 text-violet-800 font-bold text-[11px]">
            ${escapeHtml(act)}
            <button type="button" data-del-setup-act="${idx}" class="setup-act-del text-violet-400 hover:text-rose-600 font-extrabold">×</button>
          </span>
        `).join('')
      : '<span class="text-[11px] text-slate-400">등록된 수업 활동이 없습니다. 위에서 추가하면 AI 생성 시 학생별로 자동 배정됩니다.</span>';
  }

  async function openEvalSetupModal(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (!$('evalSetupModal')) mount(ctx);

    const m = ctx.state.ws.meta || {};
    const mode = m.mode || 'subject';
    const info = getModeLabelInfo(mode);
    const creativeDefaults = getCreativeDefaults(ctx);

    const badge = $('setupModeBadge');
    if (badge) {
      badge.className = `inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${info.cls}`;
      badge.textContent = `${info.icon} ${info.label}`;
    }

    const curYear = String(m.year || new Date().getFullYear());
    const yearSel = $('setupYearSelect');
    if (yearSel) {
      if (!yearSel.querySelector(`option[value="${curYear}"]`)) {
        const opt = document.createElement('option');
        opt.value = curYear;
        opt.textContent = curYear;
        yearSel.appendChild(opt);
      }
      yearSel.value = curYear;
    }
    if ($('setupSemesterSelect')) $('setupSemesterSelect').value = String(m.semester || 2);
    if ($('setupGradeSelect')) $('setupGradeSelect').value = String(m.grade || 3);
    if ($('setupClassInput')) $('setupClassInput').value = String(m.classNo || 1);
    if ($('setupShortTitleInput')) $('setupShortTitleInput').value = m.shortTitle || '';
    if ($('setupDomainInput')) $('setupDomainInput').value = m.domain || '';
    if ($('setupAchievementTa')) $('setupAchievementTa').value = m.achievementStandard || '';
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = m.evalCriteria || '';
    if ($('setupClubNameInput')) $('setupClubNameInput').value = m.clubName || creativeDefaults.clubName;
    if ($('setupClubDescInput')) $('setupClubDescInput').value = m.clubActivityDesc || creativeDefaults.clubActivityDesc;

    setupDraft.items = (m.items && m.items.length ? m.items : [{ id: 'it_1', name: '평가항목 1', category: '지식·이해' }])
      .map((it, idx) => ({
        id: it.id || `it_${Date.now()}_${idx}`,
        name: String(it.name || ''),
        category: it.category || (idx === 0 ? '지식·이해' : idx === 1 ? '과정·기능' : '가치·태도')
      }));
    setupDraft.activities = Array.isArray(m.activities) ? [...m.activities] : [];

    const isSubject = mode === 'subject';
    if ($('setupSubjectSection')) $('setupSubjectSection').classList.toggle('hidden', !isSubject);
    if ($('setupItemsSection')) $('setupItemsSection').classList.toggle('hidden', !isSubject);
    if ($('setupActivitiesSection')) $('setupActivitiesSection').classList.toggle('hidden', !isSubject);
    if ($('setupCreativeSection')) $('setupCreativeSection').classList.toggle('hidden', isSubject);

    renderSetupSubjectsAndDomains(m.subject || '국어');
    renderSetupItemsList();
    renderSetupActivitiesChips();
    updateSetupTabPreview(ctx);

    $('evalSetupModal').classList.remove('hidden');

    if (global.SheetsSync && ctx.state.conn && ctx.state.conn.gasUrl && typeof ctx.getSyncContext === 'function') {
      const pingRes = await global.SheetsSync.ping(ctx.getSyncContext(), { silent: true });
      if (pingRes && pingRes.ok) updateSetupTabPreview(ctx);
    }
  }

  function applyEvalSetupDraftToMeta(ctx) {
    const m = ctx.state.ws.meta;
    const prevItems = [...(m.items || [])];
    const creativeDefaults = getCreativeDefaults(ctx);

    m.year = Number($('setupYearSelect').value) || new Date().getFullYear();
    m.semester = Number($('setupSemesterSelect').value) || 2;
    m.grade = Number($('setupGradeSelect').value) || 3;
    m.classNo = Math.max(1, Number($('setupClassInput').value) || 1);
    m.shortTitle = $('setupShortTitleInput').value.trim();

    if (m.mode === 'subject') {
      m.subject = $('setupSubjectSelect').value || m.subject;
      m.domain = $('setupDomainInput').value.trim();
      m.achievementStandard = $('setupAchievementTa').value.trim();
      m.evalCriteria = $('setupEvalCriteriaInput').value.trim();

      const validItems = setupDraft.items
        .map((it, idx) => ({
          id: it.id || `it_${Date.now()}_${idx}`,
          name: String(it.name || '').trim(),
          category: it.category || '지식·이해'
        }))
        .filter((it) => it.name);

      if (!validItems.length) {
        if (ctx.showToast) ctx.showToast('최소 1개 이상의 평가항목 이름을 입력해 주세요.', 'warn');
        return false;
      }

      // 항목명이 수정되어도 기존 학생의 성취 수준과 메모를 안전하게 이관
      validItems.forEach((newIt) => {
        const oldIt = prevItems.find((p) => p.id === newIt.id);
        if (oldIt && oldIt.name && oldIt.name !== newIt.name) {
          (ctx.state.ws.tab1Rows || []).forEach((r) => {
            if (Object.prototype.hasOwnProperty.call(r, oldIt.name)) {
              r[newIt.name] = r[oldIt.name];
              delete r[oldIt.name];
            }
            const oldMemo = typeof ctx.getItemMemo === 'function' ? ctx.getItemMemo(r, oldIt.name) : '';
            if (oldMemo && typeof ctx.setItemMemo === 'function') {
              ctx.setItemMemo(r, newIt.name, oldMemo);
              delete r[`${oldIt.name}_메모`];
            }
          });
        }
      });

      m.items = validItems;
      m.activities = [...setupDraft.activities];
    } else {
      m.clubName = $('setupClubNameInput').value.trim() || creativeDefaults.clubName;
      m.clubActivityDesc = $('setupClubDescInput').value.trim() || creativeDefaults.clubActivityDesc;
    }

    if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
    if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    if (ctx.state.activeTab === 'tab2') {
      if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
    }
    return true;
  }

  // =========================================================================
  // 5. 프레임 이벤트 바인딩 (1회만 안전 등록)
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

    // 평가 설정 마법사 열기/닫기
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
  }

  global.AppFrame = {
    mount,
    bindEvents,
    getModeLabelInfo,
    openEvalSetupModal,
    renderHeaderSheetBadge,
    renderDistribution,
    renderRowDensityButtons
  };
})(window);
