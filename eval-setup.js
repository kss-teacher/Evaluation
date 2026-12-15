/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 평가 설정 마법사 독립 모듈 (eval-setup.js)
 *
 * [역할]
 * - 평가 설정·새 시트 마법사 모달(#evalSetupModal) 전담 (frame.js에서 독립 분리)
 * - 최상단 '0. 평가 유형 선택 (교과 · 창체 · 행특)' 3단 카드 및 시트 보호 전환 가드
 * - 상단 2탭 전환: [📝 현재 시트 수정] ↔ [✨ 새 평가 만들기] (1번 학급 정보 유지, 2~4번 즉시 정돈)
 * - 2~4번 일괄 비우기 · 섹션별 개별 비우기 · 과목 변경 1클릭 비우기 배너 · [↩ 되돌리기] 안전망
 * - 2022 개정 교육과정 공백 포함 공식 영역명('수와 연산', '도형과 측정' 등) 정확한 칩 토글 지원
 * - 평가항목 순서 변경(⋮⋮ 드래그 앤 드롭 · ▲/▼ 이동 버튼) 및 원클릭 정렬(📚 영역순 · 🔤 가나다순)
 * - 새 시트 생성 시 3단 데이터 격리·초기화, 이전 시트 자동 마감(Flush), 실패 시 롤백, 탭 1 자동 전환
 */
(function (global) {
  'use strict';

  const FALLBACK_CREATIVE_AREAS = Object.freeze({
    autonomy: {
      id: 'autonomy',
      label: '자율·자치활동',
      shortLabel: '자율·자치',
      icon: '🌱',
      recommendedDomains: ['자치·적응활동', '주제 탐구활동', '행사·안전·계기교육', '프로젝트 봉사활동'],
      defaultItems: [
        { id: 'it_autonomy_1', name: '학급 자치·역할 수행', category: '가치·태도' },
        { id: 'it_autonomy_2', name: '학급 행사·계기교육 참여', category: '과정·기능' }
      ],
      neisOutputOptions: ['자율·자치 단독 서술', '동아리활동과 통합 서술'],
      topicLabel: '학기 중점 주제 · 학급 특색 목표 (선택)',
      topicPlaceholder: '예: 서로 존중하는 학급 문화 만들기, 안전·생명존중 계기교육'
    },
    club: {
      id: 'club',
      label: '동아리활동',
      shortLabel: '동아리',
      icon: '🎨',
      recommendedDomains: ['예술·문화·스포츠', '학술·과학·탐구', '생활실습·노작', '정보통신·AI·디지털', '교내·지역사회 봉사'],
      defaultItems: [
        { id: 'it_club_1', name: '동아리 주제 탐구·실습', category: '과정·기능' },
        { id: 'it_club_2', name: '모둠 협력 및 역할 수행', category: '가치·태도' }
      ],
      clubTypes: ['교육과정 내 동아리', '자율동아리'],
      clubIntroMaxChars: 30,
      topicLabel: '동아리명 (빈칸 기본 · 필요 시 입력)',
      topicPlaceholder: '동아리명을 입력하세요 (미입력 시 활동 내용 중심으로 서술)',
      introLabel: '동아리 활동 소개 (NEIS 30자 이내 권장)',
      introPlaceholder: '예: 생활 속 과학 원리를 실험으로 탐구하는 활동'
    },
    career: {
      id: 'career',
      label: '진로활동',
      shortLabel: '진로',
      icon: '🧭',
      recommendedDomains: ['자기 이해 활동', '진로 인식·탐색', '진로 체험·계획'],
      defaultItems: [
        { id: 'it_career_1', name: '자기 이해·흥미 탐색', category: '지식·이해' },
        { id: 'it_career_2', name: '진로 체험·직업 탐색', category: '과정·기능' }
      ],
      topicLabel: '진로 중점 활동 · 학년 진로 목표 (선택)',
      topicPlaceholder: '예: 나의 강점과 가치관 탐색, 다양한 직업 세계 이해'
    }
  });

  const FALLBACK_BEHAVIOR_PRESETS = Object.freeze([
    '기본 생활 습관',
    '기초 학습 습관',
    '기초 학습 능력',
    '수업 태도·발표',
    '교우 관계·배려',
    '공동체·책임감',
    '성장·변화',
    '앞으로의 기대'
  ]);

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
    activeTab: 'edit',          // 'edit' (현재 시트 수정) | 'new' (새 평가 만들기)
    mode: 'subject',            // 'subject' | 'creative' | 'behavior'
    creativeArea: 'autonomy',   // 'autonomy' | 'club' | 'career'
    creativeSubConfigs: {},     // 창체 3영역 각각의 독립 설정·항목 보관
    lastSubject: '',            // 과목 변경 감지용 직전 과목명
    items: [],                  // 가변 평가·관찰항목 초안 [{ id, oldName, name, category }]
    activities: [],             // 수업·체험 활동 풀 초안 [string]
    editTabCache: null,         // 탭 전환 시 현재 시트 수정 초안 임시 보관
    newTabCache: null,          // 탭 전환 시 새 평가 만들기 초안 임시 보관
    undoStack: [],              // 비우기·정렬·순서변경 되돌리기 스택
    dragFromIdx: -1             // 드래그 앤 드롭 시작 인덱스
  };

  let boundEvents = false;
  let ctxResolver = null;

  // =========================================================================
  // 1. 공용 헬퍼 & WorkspaceCommon 위임 · 모드/영역 프리셋 조회
  // =========================================================================
  function getWC() {
    return global.WorkspaceCommon || null;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    const wc = getWC();
    if (wc && typeof wc.resolveCtx === 'function') {
      return wc.resolveCtx(ctxOrGetter, ctxResolver);
    }
    if (typeof ctxOrGetter === 'function') return ctxOrGetter();
    if (ctxOrGetter) return ctxOrGetter;
    return typeof ctxResolver === 'function' ? ctxResolver() : null;
  }

  function escapeHtml(s) {
    const wc = getWC();
    if (wc && typeof wc.escapeHtml === 'function') return wc.escapeHtml(s);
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

  function normalizeWorkspaceMode(rawMode) {
    const wc = getWC();
    if (wc && typeof wc.normalizeWorkspaceMode === 'function') return wc.normalizeWorkspaceMode(rawMode);
    const m = String(rawMode || 'subject').trim();
    if (m === 'creative' || m === 'creative_auto_club' || m === 'creative_career') return 'creative';
    if (m === 'behavior') return 'behavior';
    return 'subject';
  }

  function inferCreativeAreaFromMeta(meta) {
    const wc = getWC();
    if (wc && typeof wc.inferCreativeArea === 'function') return wc.inferCreativeArea(meta);
    const m = meta || {};
    if (m.creativeArea === 'autonomy' || m.creativeArea === 'club' || m.creativeArea === 'career') {
      return m.creativeArea;
    }
    if (m.mode === 'creative_career') return 'career';
    return 'autonomy';
  }

  function getCreativeAreaSpec(areaKey) {
    const wc = getWC();
    if (wc && typeof wc.getCreativeAreaSpec === 'function') {
      return wc.getCreativeAreaSpec(areaKey);
    }
    const wr = getWR();
    if (typeof wr.getCreativeAreaSpec === 'function') {
      return wr.getCreativeAreaSpec(areaKey);
    }
    const key = Object.prototype.hasOwnProperty.call(FALLBACK_CREATIVE_AREAS, areaKey) ? areaKey : 'autonomy';
    const raw = FALLBACK_CREATIVE_AREAS[key];
    return {
      ...raw,
      recommendedDomains: [...raw.recommendedDomains],
      defaultItems: raw.defaultItems.map((it) => ({ ...it })),
      neisOutputOptions: raw.neisOutputOptions ? [...raw.neisOutputOptions] : [],
      clubTypes: raw.clubTypes ? [...raw.clubTypes] : []
    };
  }

  function getBehaviorPresets() {
    const wc = getWC();
    if (wc && typeof wc.getBehaviorPresets === 'function') {
      return wc.getBehaviorPresets();
    }
    const wr = getWR();
    if (typeof wr.getBehaviorDomainPresets === 'function') {
      return wr.getBehaviorDomainPresets();
    }
    return [...FALLBACK_BEHAVIOR_PRESETS];
  }

  function getModeLabelInfo(mode, creativeArea = 'autonomy') {
    const wc = getWC();
    if (wc && typeof wc.getModeLabelInfo === 'function') {
      return wc.getModeLabelInfo(mode, creativeArea);
    }
    const norm = normalizeWorkspaceMode(mode);
    if (norm === 'creative') {
      const spec = getCreativeAreaSpec(creativeArea);
      return {
        icon: spec.icon || '🌱',
        label: `창의적 체험활동 · ${spec.shortLabel || '자율·자치'}`,
        cls: 'bg-emerald-100 text-emerald-800'
      };
    }
    if (norm === 'behavior') {
      return { icon: '💛', label: '행동특성·종합의견', cls: 'bg-amber-100 text-amber-800' };
    }
    return { icon: '📘', label: '교과 수행평가', cls: 'bg-indigo-100 text-indigo-800' };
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

  function buildDefaultCreativeSubConfig(areaKey, blankMode = false) {
    const spec = getCreativeAreaSpec(areaKey);
    return {
      domain: '',
      topic: '',
      clubIntro: '',
      clubType: '교육과정 내 동아리',
      neisOutputMode: '자율·자치 단독 서술',
      items: blankMode
        ? [createBlankItem(0)]
        : spec.defaultItems.map((it, idx) => ({
            id: it.id || `it_${areaKey}_${idx + 1}`,
            oldName: '',
            name: it.name,
            category: it.category || '과정·기능'
          }))
    };
  }

  function cloneCreativeSubConfigs(srcMap, blankMode = false) {
    const out = {};
    ['autonomy', 'club', 'career'].forEach((areaKey) => {
      const raw = srcMap && srcMap[areaKey];
      if (raw && typeof raw === 'object') {
        const items = cloneItems(raw.items);
        out[areaKey] = {
          domain: String(raw.domain || ''),
          topic: String(raw.topic || ''),
          clubIntro: String(raw.clubIntro || ''),
          clubType: String(raw.clubType || '교육과정 내 동아리'),
          neisOutputMode: String(raw.neisOutputMode || '자율·자치 단독 서술'),
          items: items.length ? items : [createBlankItem(0)]
        };
      } else {
        out[areaKey] = buildDefaultCreativeSubConfig(areaKey, blankMode);
      }
    });
    return out;
  }

  function createEmptyStudentRow(ctx, no, name, seq = 0) {
    const wc = getWC();
    if (wc && typeof wc.createEmptyStudentRow === 'function') {
      return wc.createEmptyStudentRow(no, name, seq);
    }
    return {
      _id: `stu_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 7)}`,
      _checked: true,
      '번호': no,
      '이름': name,
      '개별고정활동': '',
      '개별고정활동_메모': '',
      '자동배정개수': 1,
      '종합관찰메모': ''
    };
  }

  // =========================================================================
  // 2. 공백 포함 영역명 칩 토큰 파서 ('수와 연산', '자치·적응활동' 보호)
  // =========================================================================
  function parseDomainTokens(rawStr, knownDomains = []) {
    const src = String(rawStr || '').trim();
    if (!src) return [];

    if (src.includes(',')) {
      return Array.from(new Set(
        src.split(',').map((s) => s.trim()).filter(Boolean)
      ));
    }

    if (knownDomains.includes(src)) {
      return [src];
    }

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
  // 3. 창체 3영역 독립 상태 동기화 · 스냅샷 · 되돌리기(Undo)
  // =========================================================================
  function flushActiveCreativeAreaToSubConfig() {
    if (setupState.mode !== 'creative') return;
    const area = setupState.creativeArea || 'autonomy';
    const prev = setupState.creativeSubConfigs[area] || buildDefaultCreativeSubConfig(area, false);
    setupState.creativeSubConfigs[area] = {
      ...prev,
      domain: $('setupCreativeDomainInput') ? $('setupCreativeDomainInput').value.trim() : prev.domain,
      topic: $('setupCreativeTopicInput') ? $('setupCreativeTopicInput').value.trim() : prev.topic,
      clubIntro: $('setupClubIntroInput') ? $('setupClubIntroInput').value.trim() : prev.clubIntro,
      clubType: $('setupClubTypeSelect') ? $('setupClubTypeSelect').value : prev.clubType,
      neisOutputMode: $('setupNeisOutputSelect') ? $('setupNeisOutputSelect').value : prev.neisOutputMode,
      items: cloneItems(setupState.items)
    };
  }

  function loadCreativeAreaFromSubConfig(areaKey) {
    const area = areaKey || 'autonomy';
    setupState.creativeArea = area;
    if (!setupState.creativeSubConfigs[area]) {
      setupState.creativeSubConfigs[area] = buildDefaultCreativeSubConfig(area, false);
    }
    const cfg = setupState.creativeSubConfigs[area];
    if ($('setupCreativeDomainInput')) $('setupCreativeDomainInput').value = cfg.domain || '';
    if ($('setupCreativeTopicInput')) $('setupCreativeTopicInput').value = cfg.topic || '';
    if ($('setupClubIntroInput')) $('setupClubIntroInput').value = cfg.clubIntro || '';
    if ($('setupClubTypeSelect')) $('setupClubTypeSelect').value = cfg.clubType || '교육과정 내 동아리';
    if ($('setupNeisOutputSelect')) $('setupNeisOutputSelect').value = cfg.neisOutputMode || '자율·자치 단독 서술';

    setupState.items = cloneItems(cfg.items);
    if (!setupState.items.length) setupState.items = [createBlankItem(0)];
  }

  function captureDraftSnapshot(label = '') {
    flushActiveCreativeAreaToSubConfig();
    return {
      label,
      mode: setupState.mode,
      creativeArea: setupState.creativeArea,
      creativeSubConfigs: cloneCreativeSubConfigs(setupState.creativeSubConfigs, false),
      shortTitle: $('setupShortTitleInput') ? $('setupShortTitleInput').value : '',
      subject: $('setupSubjectSelect') ? $('setupSubjectSelect').value : '',
      domain: $('setupDomainInput') ? $('setupDomainInput').value : '',
      achievementStandard: $('setupAchievementTa') ? $('setupAchievementTa').value : '',
      evalCriteria: $('setupEvalCriteriaInput') ? $('setupEvalCriteriaInput').value : '',
      behaviorFocus: $('setupBehaviorFocusInput') ? $('setupBehaviorFocusInput').value : '',
      items: cloneItems(setupState.items),
      activities: [...setupState.activities]
    };
  }

  function applyDraftSnapshot(snap, ctx, options = {}) {
    if (!snap) return;
    if (snap.mode) setupState.mode = normalizeWorkspaceMode(snap.mode);
    if (snap.creativeArea) setupState.creativeArea = snap.creativeArea;
    if (snap.creativeSubConfigs) {
      setupState.creativeSubConfigs = cloneCreativeSubConfigs(snap.creativeSubConfigs, false);
    }

    if ($('setupShortTitleInput')) $('setupShortTitleInput').value = snap.shortTitle || '';
    if ($('setupDomainInput')) $('setupDomainInput').value = snap.domain || '';
    if ($('setupAchievementTa')) $('setupAchievementTa').value = snap.achievementStandard || '';
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = snap.evalCriteria || '';
    if ($('setupBehaviorFocusInput')) $('setupBehaviorFocusInput').value = snap.behaviorFocus || '';

    setupState.items = cloneItems(snap.items);
    if (!setupState.items.length) setupState.items = [createBlankItem(0)];
    setupState.activities = Array.isArray(snap.activities) ? [...snap.activities] : [];

    const keepSubject = Boolean(options.keepCurrentSubject);
    const subjToUse = keepSubject
      ? ($('setupSubjectSelect') ? $('setupSubjectSelect').value : snap.subject)
      : (snap.subject || ($('setupSubjectSelect') ? $('setupSubjectSelect').value : ''));

    renderSetupTypeButtons();
    renderModeSectionsVisibility();
    if (setupState.mode === 'subject') {
      renderSetupSubjectsAndDomains(subjToUse);
      setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : subjToUse;
    } else if (setupState.mode === 'creative') {
      loadCreativeAreaFromSubConfig(setupState.creativeArea);
      renderCreativeAreaPanel();
    } else if (setupState.mode === 'behavior') {
      renderBehaviorPresetsPanel();
    }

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

  function hasNonEmptySection2to4() {
    const hasItems = setupState.items.some((it) => String(it.name || '').trim());
    const hasActs = setupState.activities.length > 0;
    if (setupState.mode === 'creative') {
      const d = $('setupCreativeDomainInput') ? $('setupCreativeDomainInput').value.trim() : '';
      const t = $('setupCreativeTopicInput') ? $('setupCreativeTopicInput').value.trim() : '';
      const c = $('setupClubIntroInput') ? $('setupClubIntroInput').value.trim() : '';
      return Boolean(d || t || c || hasItems || hasActs);
    }
    if (setupState.mode === 'behavior') {
      const bf = $('setupBehaviorFocusInput') ? $('setupBehaviorFocusInput').value.trim() : '';
      return Boolean(bf || hasItems);
    }
    const dom = $('setupDomainInput') ? $('setupDomainInput').value.trim() : '';
    const ach = $('setupAchievementTa') ? $('setupAchievementTa').value.trim() : '';
    const crit = $('setupEvalCriteriaInput') ? $('setupEvalCriteriaInput').value.trim() : '';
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
  // 4. 모달 HTML 템플릿 빌더 (교과 · 창체 3영역 · 행발 일원화 UI)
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
          <h2 id="setupModalMainTitle" class="text-base sm:text-lg font-extrabold text-slate-900">평가 설정 · 2022 개정 영역 · 가변 항목 · 활동 풀</h2>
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

        <!-- 0. 평가 유형 선택 (교과 · 창체 · 행특 3단 카드) -->
        <section id="setupTypeSelectorSection" class="space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-800">0. 평가 유형 선택 <span class="ml-1 text-[11px] font-semibold text-slate-400">(선택 후 모든 유형이 동일한 교과형 입력 표로 작동)</span></h3>
            <span id="setupTypeGuardHint" class="text-[11px] font-bold text-slate-500"></span>
          </div>
          <div id="setupTypeSelectorBar" class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button type="button" data-setup-eval-mode="subject" class="setup-eval-type-card p-3 rounded-2xl border-2 border-indigo-600 bg-indigo-50/70 text-left transition flex items-start justify-between gap-2 shadow-sm">
              <div class="space-y-0.5">
                <div class="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                  <span>📘</span>
                  <span>교과 수행평가</span>
                </div>
                <div class="text-[11px] text-slate-600">과목 · 2022 개정 영역 · 성취기준 · 수준+메모</div>
              </div>
              <span class="setup-type-check px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold shrink-0">선택됨</span>
            </button>

            <button type="button" data-setup-eval-mode="creative" class="setup-eval-type-card p-3 rounded-2xl border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/30 text-left transition flex items-start justify-between gap-2">
              <div class="space-y-0.5">
                <div class="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                  <span>🌱</span>
                  <span>창의적 체험활동</span>
                </div>
                <div class="text-[11px] text-slate-600">자율·자치 · 동아리 · 진로 3영역 독립 설정</div>
              </div>
              <span class="setup-type-check hidden px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold shrink-0">선택됨</span>
            </button>

            <button type="button" data-setup-eval-mode="behavior" class="setup-eval-type-card p-3 rounded-2xl border border-slate-200 bg-white hover:border-amber-300 hover:bg-amber-50/30 text-left transition flex items-start justify-between gap-2">
              <div class="space-y-0.5">
                <div class="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                  <span>💛</span>
                  <span>행동특성·종합의견</span>
                </div>
                <div class="text-[11px] text-slate-600">행동영역 프리셋 8종 · 가변 관찰항목</div>
              </div>
              <span class="setup-type-check hidden px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold shrink-0">선택됨</span>
            </button>
          </div>
        </section>

        <!-- 1. 기본 학급 정보 (고정 유지 영역) -->
        <section class="space-y-3 pt-2 border-t border-slate-100">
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
              <input id="setupShortTitleInput" type="text" placeholder="예: 문법 문항, 자율활동, 1학기 행발" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800" />
            </div>
            <div class="sm:col-span-7 p-3 rounded-2xl bg-indigo-50/80 border border-indigo-100 space-y-1">
              <div class="flex flex-wrap items-center gap-2 text-[11px]">
                <span class="font-bold text-indigo-700">📄 탭 1:</span>
                <span id="setupTabPreviewA" class="font-extrabold text-indigo-950">1-A. 평가</span>
                <span class="text-slate-300">|</span>
                <span class="font-bold text-violet-700">✨ 탭 2:</span>
                <span id="setupTabPreviewB" class="font-extrabold text-violet-950">1-B. 평가</span>
              </div>
              <p id="setupMetaSummaryHint" class="text-[10px] text-slate-500">학년도·학기·학년·반·영역·가변 항목은 숨김 시트(_APP_META)에 안전하게 함께 보관됩니다.</p>
            </div>
          </div>
        </section>

        <!-- 2-A. [교과 수행평가] 과목 · 2022 개정 공식 영역 · 성취기준 -->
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

        <!-- 2-B. [창의적 체험활동] 자율·자치 / 동아리 / 진로 3영역 독립 설정 -->
        <section id="setupCreativeSection" class="hidden space-y-3 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-800">2. 창의적 체험활동 영역 선택 · 고유 설정</h3>
              <p class="text-[11px] text-slate-500">자율·자치, 동아리, 진로 세 영역이 각각의 설정값과 아래 3번 가변 항목을 독립적으로 보관합니다.</p>
            </div>
            <button type="button" id="setupClearCreativeBtn" class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 현재 영역 비우기</button>
          </div>

          <!-- 3영역 전환 버튼 -->
          <div class="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-100 border border-slate-200">
            <button type="button" data-creative-area="autonomy" class="setup-creative-area-btn py-2 px-3 rounded-xl text-xs font-extrabold bg-emerald-600 text-white shadow-sm transition">🌱 자율·자치활동</button>
            <button type="button" data-creative-area="club" class="setup-creative-area-btn py-2 px-3 rounded-xl text-xs font-bold text-slate-700 hover:bg-white transition">🎨 동아리활동</button>
            <button type="button" data-creative-area="career" class="setup-creative-area-btn py-2 px-3 rounded-xl text-xs font-bold text-slate-700 hover:bg-white transition">🧭 진로활동</button>
          </div>

          <!-- 2022 개정 추천 영역 칩 + 선택 입력 -->
          <div class="space-y-1.5">
            <label class="block text-[11px] font-bold text-slate-600">2022 개정 창체 세부 영역 (아래 칩 클릭 또는 쉼표로 구분 입력)</label>
            <input id="setupCreativeDomainInput" type="text" placeholder="아래 추천 영역 칩을 클릭하거나 직접 입력하세요" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800" />
            <div id="setupCreativeDomainChips" class="p-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-wrap gap-1.5"></div>
          </div>

          <!-- 영역별 고유 설정 입력칸 (자율 / 동아리 / 진로 동적 전환) -->
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <!-- 자율 전용: NEIS 기재 방식 -->
            <div id="setupAutonomyOutputWrap" class="sm:col-span-4">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">NEIS 서술 범위 (참고)</label>
              <select id="setupNeisOutputSelect" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800 bg-white">
                <option value="자율·자치 단독 서술">자율·자치 단독 서술</option>
                <option value="동아리활동과 통합 서술">동아리활동과 통합 서술</option>
              </select>
            </div>
            <!-- 동아리 전용: 동아리 유형 -->
            <div id="setupClubTypeWrap" class="hidden sm:col-span-4">
              <label class="block text-[11px] font-bold text-slate-600 mb-1">동아리 구분</label>
              <select id="setupClubTypeSelect" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800 bg-white">
                <option value="교육과정 내 동아리">교육과정 내 동아리</option>
                <option value="자율동아리">자율동아리</option>
              </select>
            </div>
            <!-- 공통: 영역별 핵심 주제 / 동아리명 -->
            <div id="setupCreativeTopicWrap" class="sm:col-span-8">
              <label id="setupCreativeTopicLabel" class="block text-[11px] font-bold text-slate-600 mb-1">학기 중점 주제 · 학급 특색 목표 (선택)</label>
              <input id="setupCreativeTopicInput" type="text" placeholder="예: 서로 존중하는 학급 문화 만들기" class="w-full border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800" />
            </div>
          </div>

          <!-- 동아리 전용: NEIS 30자 이내 활동 소개 -->
          <div id="setupClubIntroWrap" class="hidden space-y-1">
            <div class="flex items-center justify-between">
              <label for="setupClubIntroInput" class="text-[11px] font-bold text-slate-600">동아리 활동 소개 (NEIS 30자 이내 권장 · 선택)</label>
              <span id="setupClubIntroCount" class="text-[11px] font-bold text-slate-500 tabular-nums">0 / 30자</span>
            </div>
            <input id="setupClubIntroInput" type="text" placeholder="예: 생활 속 과학 원리를 실험으로 탐구하는 활동" class="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs" />
          </div>
        </section>

        <!-- 2-C. [행동특성·종합의견] 추천 행동영역 프리셋 & 학급 지도 초점 -->
        <section id="setupBehaviorSection" class="hidden space-y-3 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-800">2. 행동발달 영역 프리셋 · 관찰 초점</h3>
              <p class="text-[11px] text-slate-500">아래 행동영역 칩을 클릭하면 3번 관찰항목 열로 즉시 추가·해제됩니다. (교과처럼 원하는 항목을 자유롭게 구성)</p>
            </div>
            <button type="button" id="setupClearBehaviorBtn" class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 2번 비우기</button>
          </div>

          <div id="setupBehaviorPresetChips" class="p-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 flex flex-wrap gap-1.5"></div>

          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">학급 생활지도 · 핵심 관찰 초점 (선택 · AI 생성 프롬프트 참고용)</label>
            <input id="setupBehaviorFocusInput" type="text" placeholder="예: 기본 생활 습관, 교우 간 배려와 소통, 학기 중 긍정적 변화 과정 중심" class="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs" />
          </div>
        </section>

        <!-- 3. 가변 평가·관찰항목 (교과 · 창체 3영역 · 행발 공용) -->
        <section id="setupItemsSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="setupItemsSectionTitle" class="text-sm font-extrabold text-slate-800">3. 가변 평가항목 (1~N개 · 드래그 또는 화살표로 순서 변경)</h3>
              <p id="setupItemsSectionDesc" class="text-[11px] text-slate-500">A번(첫 항목)을 가장 핵심 평가항목으로 올려두면 탭 1 열 배치와 AI 서술 흐름이 깔끔하게 정렬됩니다.</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" id="setupSortCategoryBtn" title="지식·이해 → 과정·기능 → 가치·태도 순으로 자동 정렬" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-slate-700 text-[11px] font-bold transition">📚 영역순</button>
              <button type="button" id="setupSortAlphaBtn" title="항목명 가나다순 정렬 (다시 누르면 역순)" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-slate-700 text-[11px] font-bold transition">🔤 가나다순</button>
              <button type="button" id="setupClearSec3Btn" title="기존 항목을 지우고 빈 A 항목 1개만 남김" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 항목 초기화</button>
              <button type="button" id="setupAddItemBtn" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-extrabold transition">+ 항목 추가</button>
            </div>
          </div>
          <div id="setupItemsList" class="space-y-2"></div>
        </section>

        <!-- 4. 수업·체험 활동 풀 (전 모드 공용) -->
        <section id="setupActivitiesSection" class="space-y-2.5 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="setupActivitiesSectionTitle" class="text-sm font-extrabold text-slate-800">4. 수업 활동 풀 (AI 생성 시 학생별 자동 분산 배정)</h3>
              <p id="setupActivitiesSectionDesc" class="text-[11px] text-slate-500">쉼표(,)로 여러 활동을 한 번에 추가할 수 있습니다. (예: 동화책 읽기, 낱말 카드 놀이, 짝 받아쓰기)</p>
            </div>
            <button type="button" id="setupClearSec4Btn" class="px-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-[11px] font-bold transition">🧹 활동 비우기</button>
          </div>
          <div class="flex gap-2">
            <input id="setupNewActivityInput" type="text" placeholder="활동명 입력 (쉼표로 여러 개 구분 가능)" class="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs" />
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
  // 5. 모드별 섹션 전환 · 창체 3영역 · 행발 프리셋 · 가변 항목 · 활동 풀 렌더링
  // =========================================================================
  function renderSetupTypeButtons() {
    const activeMode = normalizeWorkspaceMode(setupState.mode);
    const activeStyles = {
      subject: 'setup-eval-type-card p-3 rounded-2xl border-2 border-indigo-600 bg-indigo-50/70 text-left transition flex items-start justify-between gap-2 shadow-sm',
      creative: 'setup-eval-type-card p-3 rounded-2xl border-2 border-emerald-600 bg-emerald-50/70 text-left transition flex items-start justify-between gap-2 shadow-sm',
      behavior: 'setup-eval-type-card p-3 rounded-2xl border-2 border-amber-500 bg-amber-50/70 text-left transition flex items-start justify-between gap-2 shadow-sm'
    };
    const idleStyles = {
      subject: 'setup-eval-type-card p-3 rounded-2xl border border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/30 text-left transition flex items-start justify-between gap-2',
      creative: 'setup-eval-type-card p-3 rounded-2xl border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/30 text-left transition flex items-start justify-between gap-2',
      behavior: 'setup-eval-type-card p-3 rounded-2xl border border-slate-200 bg-white hover:border-amber-300 hover:bg-amber-50/30 text-left transition flex items-start justify-between gap-2'
    };

    document.querySelectorAll('.setup-eval-type-card').forEach((card) => {
      const m = card.dataset.setupEvalMode || 'subject';
      const isAct = m === activeMode;
      card.className = isAct ? (activeStyles[m] || activeStyles.subject) : (idleStyles[m] || idleStyles.subject);
      const badge = card.querySelector('.setup-type-check');
      if (badge) badge.classList.toggle('hidden', !isAct);
    });

    const guardHint = $('setupTypeGuardHint');
    if (guardHint) {
      guardHint.textContent = setupState.activeTab === 'edit'
        ? '🛡️ 기존 시트 보호 중 · 다른 유형 클릭 시 [새 평가 만들기]로 자동 분리'
        : '✨ 새 시트 유형 자유 전환 가능';
    }
  }

  function switchSetupEvalMode(rawTargetMode, ctx) {
    const nextMode = normalizeWorkspaceMode(rawTargetMode);
    if (setupState.mode === nextMode) return;

    hideSubjectChangeBanner();

    const isLinked = Boolean(
      global.SheetsSync &&
      typeof global.SheetsSync.isLinked === 'function' &&
      global.SheetsSync.isLinked()
    );
    const mustProtectCurrentSheet = setupState.activeTab === 'edit' && (isLinked || hasMeaningfulWorkspaceContent(ctx));

    if (mustProtectCurrentSheet) {
      // 기존 시트 수정 초안을 그대로 보존해 두고 [✨ 새 평가 만들기] 탭으로 안전 전환
      setupState.editTabCache = captureDraftSnapshot('현재 시트 초안');
      setupState.activeTab = 'new';
      setupState.mode = nextMode;
      setupState.newTabCache = null;

      if ($('setupShortTitleInput')) $('setupShortTitleInput').value = '';
      if ($('setupDomainInput')) $('setupDomainInput').value = '';
      if ($('setupAchievementTa')) $('setupAchievementTa').value = '';
      if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = '';
      if ($('setupBehaviorFocusInput')) $('setupBehaviorFocusInput').value = '';

      setupState.creativeSubConfigs = cloneCreativeSubConfigs(null, true);
      setupState.activities = [];

      if (nextMode === 'creative') {
        loadCreativeAreaFromSubConfig(setupState.creativeArea || 'autonomy');
      } else {
        setupState.items = [createBlankItem(0)];
      }

      renderSetupTabModeUI();
      renderSetupTypeButtons();
      renderModeSectionsVisibility();
      if (nextMode === 'subject') {
        const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '국어';
        renderSetupSubjectsAndDomains(curSubj);
        setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : curSubj;
      } else if (nextMode === 'creative') {
        renderCreativeAreaPanel();
      } else {
        renderBehaviorPresetsPanel();
      }
      renderSetupItemsList();
      renderSetupActivitiesChips();
      updateSetupTabPreview(ctx);

      if (ctx && ctx.showToast) {
        const info = getModeLabelInfo(nextMode, setupState.creativeArea);
        ctx.showToast(`🛡️ 기존 시트와 섞이지 않도록 [✨ 새 평가 만들기 · ${info.label}] 탭으로 전환했습니다.`, 'info');
      }
      return;
    }

    pushUndoSnapshot('평가 유형 전환');
    setupState.mode = nextMode;

    if (nextMode === 'creative') {
      if (!setupState.creativeSubConfigs || !Object.keys(setupState.creativeSubConfigs).length) {
        setupState.creativeSubConfigs = cloneCreativeSubConfigs(null, setupState.activeTab === 'new');
      }
      loadCreativeAreaFromSubConfig(setupState.creativeArea || 'autonomy');
    } else if (nextMode === 'behavior') {
      if (setupState.activeTab === 'new') {
        setupState.items = [createBlankItem(0)];
      } else {
        const wc = getWC();
        const defBeh = (wc && typeof wc.getDefaultItemsForMode === 'function')
          ? wc.getDefaultItemsForMode('behavior')
          : [
              { id: 'it_beh_1', name: '기본 생활 습관', category: '가치·태도' },
              { id: 'it_beh_2', name: '수업 태도·발표', category: '과정·기능' },
              { id: 'it_beh_3', name: '교우 관계·배려', category: '가치·태도' }
            ];
        setupState.items = defBeh.map((it, idx) => ({
          id: it.id || `it_beh_${idx + 1}`,
          oldName: '',
          name: it.name,
          category: it.category || '가치·태도'
        }));
      }
    } else {
      if (setupState.activeTab === 'new') {
        setupState.items = [createBlankItem(0)];
      } else {
        const wc = getWC();
        const defSubj = (wc && typeof wc.getDefaultItemsForMode === 'function')
          ? wc.getDefaultItemsForMode('subject')
          : [
              { id: 'it_1', name: '듣기·말하기', category: '과정·기능' },
              { id: 'it_2', name: '읽기·쓰기', category: '지식·이해' }
            ];
        setupState.items = defSubj.map((it, idx) => ({
          id: it.id || `it_${idx + 1}`,
          oldName: '',
          name: it.name,
          category: it.category || '지식·이해'
        }));
      }
    }

    renderSetupTypeButtons();
    renderModeSectionsVisibility();
    if (nextMode === 'subject') {
      const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '국어';
      renderSetupSubjectsAndDomains(curSubj);
      setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : curSubj;
    } else if (nextMode === 'creative') {
      renderCreativeAreaPanel();
    } else {
      renderBehaviorPresetsPanel();
    }
    renderSetupItemsList();
    renderSetupActivitiesChips();
    updateSetupTabPreview(ctx);
  }

  function updateHeaderModeBadgeAndTitle() {
    const info = getModeLabelInfo(setupState.mode, setupState.creativeArea);
    const badge = $('setupModeBadge');
    const titleEl = $('setupModalMainTitle');
    if (badge) {
      badge.className = `inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${info.cls}`;
      badge.textContent = `${info.icon} ${info.label}`;
    }
    if (titleEl) {
      if (setupState.mode === 'creative') {
        titleEl.textContent = '창의적 체험활동 설정 · 영역별 세부 구성 · 가변 활동 항목';
      } else if (setupState.mode === 'behavior') {
        titleEl.textContent = '행동특성·종합의견 설정 · 행동영역 프리셋 · 가변 관찰항목';
      } else {
        titleEl.textContent = '평가 설정 · 2022 개정 영역 · 가변 항목 · 활동 풀';
      }
    }
  }

  function renderModeSectionsVisibility() {
    const mode = setupState.mode;
    const isSubject = mode === 'subject';
    const isCreative = mode === 'creative';
    const isBehavior = mode === 'behavior';

    if ($('setupSubjectSection')) $('setupSubjectSection').classList.toggle('hidden', !isSubject);
    if ($('setupCreativeSection')) $('setupCreativeSection').classList.toggle('hidden', !isCreative);
    if ($('setupBehaviorSection')) $('setupBehaviorSection').classList.toggle('hidden', !isBehavior);
    if ($('setupItemsSection')) $('setupItemsSection').classList.remove('hidden');
    if ($('setupActivitiesSection')) $('setupActivitiesSection').classList.remove('hidden');

    const sec3Title = $('setupItemsSectionTitle');
    const sec3Desc = $('setupItemsSectionDesc');
    const sec4Title = $('setupActivitiesSectionTitle');
    const sec4Desc = $('setupActivitiesSectionDesc');

    if (sec3Title && sec3Desc) {
      if (isCreative) {
        const spec = getCreativeAreaSpec(setupState.creativeArea);
        sec3Title.textContent = `3. ${spec.label} 가변 활동·평가항목 (1~N개 · 드래그 또는 화살표로 순서 변경)`;
        sec3Desc.textContent = '진행한 행사·프로젝트·진로 검사 등을 자유롭게 추가하세요. 탭 1에서 관찰된 학생 칸만 입력하면 빈칸은 AI 서술에서 자동 제외됩니다.';
      } else if (isBehavior) {
        sec3Title.textContent = '3. 행동특성 가변 관찰항목 (1~N개 · 드래그 또는 화살표로 순서 변경)';
        sec3Desc.textContent = '생활습관·수업태도·또래관계·성장 등 원하는 관찰 열을 구성하세요. 학생별로 관찰된 칸만 기록하면 자연스럽게 종합 서술됩니다.';
      } else {
        sec3Title.textContent = '3. 가변 평가항목 (1~N개 · 드래그 또는 화살표로 순서 변경)';
        sec3Desc.textContent = 'A번(첫 항목)을 가장 핵심 평가항목으로 올려두면 탭 1 열 배치와 AI 서술 흐름이 깔끔하게 정렬됩니다.';
      }
    }

    if (sec4Title && sec4Desc) {
      if (isCreative) {
        sec4Title.textContent = '4. 공통 체험 활동 풀 (선택 · AI 생성 시 학생별 자동 분산 배정)';
        sec4Desc.textContent = '학급 공통 활동이 여러 개일 때 쉼표(,)로 추가해 두면 학생별로 자연스럽게 배정됩니다.';
      } else if (isBehavior) {
        sec4Title.textContent = '4. 공통 활동·사례 풀 (선택 · AI 생성 시 학생별 자동 분산 배정)';
        sec4Desc.textContent = '학급 공동 활동이나 역할 사례를 쉼표(,)로 등록해 두면 학생별로 자동 분산 배정하거나 개별 선택할 수 있습니다.';
      } else {
        sec4Title.textContent = '4. 수업 활동 풀 (AI 생성 시 학생별 자동 분산 배정)';
        sec4Desc.textContent = '쉼표(,)로 여러 활동을 한 번에 추가할 수 있습니다. (예: 동화책 읽기, 낱말 카드 놀이, 짝 받아쓰기)';
      }
    }

    updateHeaderModeBadgeAndTitle();
  }

  function updateClubIntroCounter() {
    const inp = $('setupClubIntroInput');
    const cntEl = $('setupClubIntroCount');
    if (!inp || !cntEl) return;
    const len = inp.value.length;
    cntEl.textContent = `${len} / 30자`;
    cntEl.className = len > 30
      ? 'text-[11px] font-extrabold text-amber-700 tabular-nums'
      : 'text-[11px] font-bold text-slate-500 tabular-nums';
  }

  function renderCreativeAreaPanel() {
    const area = setupState.creativeArea || 'autonomy';
    const spec = getCreativeAreaSpec(area);

    document.querySelectorAll('.setup-creative-area-btn').forEach((btn) => {
      const active = btn.dataset.creativeArea === area;
      btn.className = `setup-creative-area-btn py-2 px-3 rounded-xl text-xs transition ${
        active
          ? 'font-extrabold bg-emerald-600 text-white shadow-sm'
          : 'font-bold text-slate-700 hover:bg-white'
      }`;
    });

    const isAutonomy = area === 'autonomy';
    const isClub = area === 'club';

    if ($('setupAutonomyOutputWrap')) $('setupAutonomyOutputWrap').classList.toggle('hidden', !isAutonomy);
    if ($('setupClubTypeWrap')) $('setupClubTypeWrap').classList.toggle('hidden', !isClub);
    if ($('setupClubIntroWrap')) $('setupClubIntroWrap').classList.toggle('hidden', !isClub);

    const topicWrap = $('setupCreativeTopicWrap');
    if (topicWrap) {
      topicWrap.className = (isAutonomy || isClub) ? 'sm:col-span-8' : 'sm:col-span-12';
    }
    if ($('setupCreativeTopicLabel')) {
      $('setupCreativeTopicLabel').textContent = spec.topicLabel || '핵심 주제 (선택)';
    }
    if ($('setupCreativeTopicInput')) {
      $('setupCreativeTopicInput').placeholder = spec.topicPlaceholder || '';
    }
    if ($('setupClubIntroInput') && spec.introPlaceholder) {
      $('setupClubIntroInput').placeholder = spec.introPlaceholder;
    }

    const domains = spec.recommendedDomains || [];
    const curTokens = parseDomainTokens($('setupCreativeDomainInput') ? $('setupCreativeDomainInput').value : '', domains);
    const chipsBox = $('setupCreativeDomainChips');
    if (chipsBox) {
      chipsBox.innerHTML = domains.map((d) => {
        const active = curTokens.includes(d);
        const cls = active
          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
          : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50 hover:border-emerald-300';
        return `<button type="button" data-creative-domain-chip="${escapeHtml(d)}" class="setup-creative-domain-chip px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${cls}">${active ? '✓ ' : '+ '}${escapeHtml(d)}</button>`;
      }).join('');
    }

    updateClubIntroCounter();
    updateHeaderModeBadgeAndTitle();
  }

  function switchCreativeArea(nextArea, ctx) {
    if (nextArea !== 'autonomy' && nextArea !== 'club' && nextArea !== 'career') return;
    if (setupState.creativeArea === nextArea) return;
    flushActiveCreativeAreaToSubConfig();
    loadCreativeAreaFromSubConfig(nextArea);
    renderCreativeAreaPanel();
    renderModeSectionsVisibility();
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
  }

  function renderBehaviorPresetsPanel() {
    const box = $('setupBehaviorPresetChips');
    if (!box) return;
    const presets = getBehaviorPresets();
    const activeNames = new Set(
      setupState.items.map((it) => String(it.name || '').trim()).filter(Boolean)
    );

    box.innerHTML = presets.map((label) => {
      const active = activeNames.has(label);
      const cls = active
        ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
        : 'bg-white text-slate-700 border-slate-300 hover:bg-amber-50 hover:border-amber-300';
      return `<button type="button" data-behavior-preset="${escapeHtml(label)}" class="setup-behavior-preset-chip px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${cls}">${active ? '✓ ' : '+ '}${escapeHtml(label)}</button>`;
    }).join('');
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
        guideText.textContent = '✨ 새 평가 만들기 모드입니다. 1번 학급 정보는 유지되고 2~4번이 깔끔하게 비워졌습니다. 새 영역·가변 항목을 입력해 새 시트를 만들어 보세요.';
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

    renderSetupTypeButtons();
    updateSetupDataModeFooterHint();
  }

  function switchSetupTab(targetTab, ctx) {
    if (targetTab !== 'edit' && targetTab !== 'new') return;
    if (setupState.activeTab === targetTab) return;

    hideSubjectChangeBanner();

    if (targetTab === 'new') {
      setupState.editTabCache = captureDraftSnapshot('현재 시트 초안');
      setupState.activeTab = 'new';

      if (setupState.newTabCache) {
        applyDraftSnapshot(setupState.newTabCache, ctx);
      } else {
        const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
        applyDraftSnapshot({
          mode: setupState.mode,
          creativeArea: setupState.creativeArea,
          creativeSubConfigs: cloneCreativeSubConfigs(null, true),
          shortTitle: '',
          subject: curSubj,
          domain: '',
          achievementStandard: '',
          evalCriteria: '',
          behaviorFocus: '',
          items: [createBlankItem(0)],
          activities: []
        }, ctx, { keepCurrentSubject: true });
      }
    } else {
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
    const wc = getWC();
    if (wc && typeof wc.hasEnteredEvalContent === 'function') {
      return wc.hasEnteredEvalContent(ws);
    }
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

  function computeSetupShortTitle() {
    const manual = $('setupShortTitleInput') ? $('setupShortTitleInput').value.trim() : '';
    if (manual) return manual;

    const firstItem = (setupState.items && setupState.items[0] && setupState.items[0].name)
      ? setupState.items[0].name.trim().slice(0, 12)
      : '';

    if (setupState.mode === 'creative') {
      const spec = getCreativeAreaSpec(setupState.creativeArea);
      const topic = $('setupCreativeTopicInput') ? $('setupCreativeTopicInput').value.trim().slice(0, 14) : '';
      return [`창체 ${spec.shortLabel}`, topic || firstItem].filter(Boolean).join(' ').slice(0, 26);
    }
    if (setupState.mode === 'behavior') {
      return ['행동특성', firstItem || '종합의견'].filter(Boolean).join(' ').slice(0, 26);
    }

    const subj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '교과';
    const dom = $('setupDomainInput') ? $('setupDomainInput').value.trim() : '';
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

    const placeholderText = setupState.mode === 'creative'
      ? '활동·평가항목 입력 (예: 성교육 9/12, 주제 탐구, 진로 가치관 탐색)'
      : setupState.mode === 'behavior'
        ? '행동·관찰항목 입력 (예: 기본 생활 습관, 수업 태도·발표, 또래관계)'
        : '평가항목 내용 입력 (예: 두 자리 수의 덧셈의 계산 원리)';

    listEl.innerHTML = setupState.items.map((it, idx) => {
      const letter = String.fromCharCode(65 + (idx % 26));
      const isFirst = idx === 0;
      const isLast = idx === total - 1;
      return `<div data-item-row-idx="${idx}" draggable="false" class="setup-item-row flex flex-wrap sm:flex-nowrap items-center gap-1.5 p-2 rounded-2xl border border-slate-200 bg-slate-50/70 transition-all">
        <span data-drag-handle="${idx}" title="잡고 위아래로 드래그하여 순서 변경" class="setup-item-drag-handle select-none cursor-grab active:cursor-grabbing px-1.5 py-1 text-slate-400 hover:text-indigo-600 font-black text-sm leading-none shrink-0">⋮⋮</span>
        <span class="w-7 h-7 rounded-xl bg-indigo-100 text-indigo-800 font-black flex items-center justify-center shrink-0">${letter}</span>
        <input type="text" data-setup-item-idx="${idx}" value="${escapeHtml(it.name || '')}" placeholder="${escapeHtml(placeholderText)}" class="setup-item-name flex-1 min-w-[180px] border border-slate-300 rounded-xl px-3 py-2 bg-white font-bold text-slate-800 focus:border-indigo-400 focus:outline-none" />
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

    if (setupState.mode === 'behavior') {
      renderBehaviorPresetsPanel();
    }
  }

  function renderSetupActivitiesChips() {
    const box = $('setupActivitiesChips');
    if (!box) return;
    if (!setupState.activities.length) {
      box.innerHTML = '<span class="text-[11px] text-slate-400">등록된 활동 풀이 없습니다. 활동을 추가하면 AI 생성 시 학생별로 자동 분산 배정됩니다.</span>';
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
    if ($('setupCreativeDomainInput')) $('setupCreativeDomainInput').value = '';
    if ($('setupCreativeTopicInput')) $('setupCreativeTopicInput').value = '';
    if ($('setupClubIntroInput')) $('setupClubIntroInput').value = '';
    if ($('setupBehaviorFocusInput')) $('setupBehaviorFocusInput').value = '';

    setupState.items = [createBlankItem(0)];
    setupState.activities = [];

    if (setupState.mode === 'creative') {
      flushActiveCreativeAreaToSubConfig();
      renderCreativeAreaPanel();
    } else if (setupState.mode === 'behavior') {
      renderBehaviorPresetsPanel();
    } else {
      const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
      renderSetupSubjectsAndDomains(curSubj);
    }

    renderSetupItemsList();
    renderSetupActivitiesChips();
    updateSetupTabPreview(ctx);

    if (ctx && ctx.showToast) {
      ctx.showToast('🧹 1번 학급 정보는 유지하고 2~4번 내용을 깔끔하게 비웠습니다. (실수 시 [↩ 되돌리기])', 'info');
    }
  }

  function clearSection2Only(ctx) {
    pushUndoSnapshot('2번 영역 설정 비우기');
    hideSubjectChangeBanner();
    if (setupState.mode === 'creative') {
      if ($('setupCreativeDomainInput')) $('setupCreativeDomainInput').value = '';
      if ($('setupCreativeTopicInput')) $('setupCreativeTopicInput').value = '';
      if ($('setupClubIntroInput')) $('setupClubIntroInput').value = '';
      flushActiveCreativeAreaToSubConfig();
      renderCreativeAreaPanel();
    } else if (setupState.mode === 'behavior') {
      if ($('setupBehaviorFocusInput')) $('setupBehaviorFocusInput').value = '';
      renderBehaviorPresetsPanel();
    } else {
      if ($('setupDomainInput')) $('setupDomainInput').value = '';
      if ($('setupAchievementTa')) $('setupAchievementTa').value = '';
      if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = '';
      const curSubj = $('setupSubjectSelect') ? $('setupSubjectSelect').value : '';
      renderSetupSubjectsAndDomains(curSubj);
    }
    updateSetupTabPreview(ctx);
    if (ctx && ctx.showToast) ctx.showToast('🧹 2번 영역 설정을 비웠습니다.', 'info');
  }

  function clearSection3ItemsOnly(ctx) {
    pushUndoSnapshot('3번 항목 초기화');
    setupState.items = [createBlankItem(0)];
    flushActiveCreativeAreaToSubConfig();
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
    const firstInp = $('setupItemsList') && $('setupItemsList').querySelector('.setup-item-name');
    if (firstInp) firstInp.focus();
    if (ctx && ctx.showToast) ctx.showToast('🧹 항목 목록을 초기화했습니다. A 항목부터 새로 입력해 주세요.', 'info');
  }

  function clearSection4ActivitiesOnly(ctx) {
    if (!setupState.activities.length) return;
    pushUndoSnapshot('4번 활동 풀 비우기');
    setupState.activities = [];
    renderSetupActivitiesChips();
    if (ctx && ctx.showToast) ctx.showToast('🧹 활동 풀을 모두 비웠습니다.', 'info');
  }

  function moveSetupItem(fromIdx, toIdx, ctx) {
    const len = setupState.items.length;
    if (fromIdx < 0 || fromIdx >= len || toIdx < 0 || toIdx >= len || fromIdx === toIdx) return;
    pushUndoSnapshot('항목 순서 이동');
    const [moved] = setupState.items.splice(fromIdx, 1);
    setupState.items.splice(toIdx, 0, moved);
    flushActiveCreativeAreaToSubConfig();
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
    flushActiveCreativeAreaToSubConfig();
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
    if (ctx && ctx.showToast) ctx.showToast('📚 지식·이해 → 과정·기능 → 가치·태도 순으로 정렬했습니다.', 'info');
  }

  function sortSetupItemsAlphabetically(ctx) {
    if (setupState.items.length <= 1) return;
    pushUndoSnapshot('가나다순 정렬');

    const nonEmpty = setupState.items.filter((it) => String(it.name || '').trim());
    const empties = setupState.items.filter((it) => !String(it.name || '').trim());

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
    flushActiveCreativeAreaToSubConfig();
    renderSetupItemsList();
    updateSetupTabPreview(ctx);
    if (ctx && ctx.showToast) {
      ctx.showToast(dir === 1 ? '🔤 항목을 가나다순으로 정렬했습니다.' : '🔤 항목을 가나다 역순으로 정렬했습니다.', 'info');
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
  function openEvalSetupModal(ctxOrGetter, options = {}) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (!$('evalSetupModal')) mount(ctx);

    const m = ctx.state.ws.meta || {};
    const requestedMode = options && options.targetMode ? normalizeWorkspaceMode(options.targetMode) : null;
    const activeMode = requestedMode || normalizeWorkspaceMode(m.mode);
    const startInNewTab = Boolean(options && options.startInNewTab);

    // 모달 세션 상태 초기화
    setupState.activeTab = startInNewTab ? 'new' : 'edit';
    setupState.mode = activeMode;
    setupState.creativeArea = (options && options.targetCreativeArea) || inferCreativeAreaFromMeta(m);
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
    if ($('setupShortTitleInput')) $('setupShortTitleInput').value = startInNewTab ? '' : String(m.shortTitle || '');
    if ($('setupDomainInput')) $('setupDomainInput').value = startInNewTab ? '' : String(m.domain || '');
    if ($('setupAchievementTa')) $('setupAchievementTa').value = startInNewTab ? '' : String(m.achievementStandard || '');
    if ($('setupEvalCriteriaInput')) $('setupEvalCriteriaInput').value = startInNewTab ? '' : String(m.evalCriteria || '');
    if ($('setupBehaviorFocusInput')) $('setupBehaviorFocusInput').value = startInNewTab ? '' : String(m.behaviorFocus || '');

    // 창체 3영역 독립 설정 초기화 (기존 메타 값이 있으면 현재 영역에 마이그레이션)
    const baseSubConfigs = cloneCreativeSubConfigs(startInNewTab ? null : m.creativeSubConfigs, startInNewTab);
    if (!startInNewTab && normalizeWorkspaceMode(m.mode) === 'creative') {
      const curArea = setupState.creativeArea;
      const existingItems = Array.isArray(m.items) && m.items.length
        ? m.items.map((it, idx) => ({
            id: it.id || `it_${Date.now()}_${idx}`,
            oldName: it.name || '',
            name: it.name || '',
            category: it.category || '과정·기능'
          }))
        : baseSubConfigs[curArea].items;
      baseSubConfigs[curArea] = {
        ...baseSubConfigs[curArea],
        domain: String(m.domain || baseSubConfigs[curArea].domain || ''),
        topic: String(m.creativeTopic || m.clubName || baseSubConfigs[curArea].topic || ''),
        clubIntro: String(m.clubActivityDesc || baseSubConfigs[curArea].clubIntro || ''),
        clubType: String(m.clubType || baseSubConfigs[curArea].clubType || '교육과정 내 동아리'),
        neisOutputMode: String(m.neisOutputMode || baseSubConfigs[curArea].neisOutputMode || '자율·자치 단독 서술'),
        items: existingItems
      };
    }
    setupState.creativeSubConfigs = baseSubConfigs;

    // 가변 항목 초안 초기화
    if (startInNewTab) {
      setupState.items = [createBlankItem(0)];
      setupState.activities = [];
    } else if (activeMode === 'creative') {
      loadCreativeAreaFromSubConfig(setupState.creativeArea);
      setupState.activities = Array.isArray(m.activities) ? [...m.activities] : [];
    } else if (activeMode === 'behavior') {
      const wr = getWR();
      const fallbackBeh = (wr.BEHAVIOR_DEFAULT_ITEMS || [
        { name: '기본 생활 습관', category: '가치·태도' },
        { name: '수업 태도·발표', category: '과정·기능' },
        { name: '교우 관계·배려', category: '가치·태도' }
      ]);
      const srcItems = (normalizeWorkspaceMode(m.mode) === 'behavior' && Array.isArray(m.items) && m.items.length)
        ? m.items
        : fallbackBeh;
      setupState.items = srcItems.map((it, idx) => ({
        id: it.id || `it_beh_${idx + 1}`,
        oldName: normalizeWorkspaceMode(m.mode) === 'behavior' ? (it.name || '') : '',
        name: it.name || '',
        category: it.category || '가치·태도'
      }));
      setupState.activities = Array.isArray(m.activities) ? [...m.activities] : [];
    } else {
      const srcItems = (normalizeWorkspaceMode(m.mode) === 'subject' && Array.isArray(m.items) && m.items.length)
        ? m.items
        : [{ id: 'it_1', name: '평가항목 1', category: '지식·이해' }];
      setupState.items = srcItems.map((it, idx) => ({
        id: it.id || `it_${Date.now()}_${idx}`,
        oldName: normalizeWorkspaceMode(m.mode) === 'subject' ? (it.name || '') : '',
        name: it.name || '',
        category: it.category || '지식·이해'
      }));
      setupState.activities = Array.isArray(m.activities) ? [...m.activities] : [];
    }

    setSelectedNewSheetDataMode('roster_only');
    updateSetupLocalDataHint(ctx);

    renderSetupTypeButtons();
    renderModeSectionsVisibility();
    renderSetupSubjectsAndDomains(m.subject || '국어');
    setupState.lastSubject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : (m.subject || '국어');
    if (activeMode === 'creative') {
      loadCreativeAreaFromSubConfig(setupState.creativeArea);
      renderCreativeAreaPanel();
    } else if (activeMode === 'behavior') {
      renderBehaviorPresetsPanel();
    }
    renderSetupItemsList();
    renderSetupActivitiesChips();
    renderSetupTabModeUI();
    updateSetupTabPreview(ctx);

    if ($('evalSetupModal')) $('evalSetupModal').classList.remove('hidden');

    if (global.SheetsSync && ctx.state.conn && ctx.state.conn.gasUrl) {
      const syncCtx = typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : ctx;
      global.SheetsSync.ping(syncCtx, { silent: true }).then((res) => {
        if (res && res.ok) updateSetupTabPreview(ctx);
      });
    }
  }

  function validateEvalSetupDraft(ctx) {
    const cleanedItems = setupState.items
      .map((it) => ({ ...it, name: String(it.name || '').trim() }))
      .filter((it) => it.name);
    if (!cleanedItems.length) {
      if (ctx.showToast) ctx.showToast('최소 1개 이상의 항목 이름을 입력해 주세요.', 'warn');
      const firstInp = $('setupItemsList') && $('setupItemsList').querySelector('.setup-item-name');
      if (firstInp) firstInp.focus();
      return false;
    }
    const seen = new Set();
    for (let i = 0; i < cleanedItems.length; i++) {
      if (seen.has(cleanedItems[i].name)) {
        if (ctx.showToast) ctx.showToast(`중복된 항목명('${cleanedItems[i].name}')이 있습니다. 구분되게 입력해 주세요.`, 'warn');
        return false;
      }
      seen.add(cleanedItems[i].name);
    }
    return true;
  }

  function applyEvalSetupDraftToMeta(ctx, options = {}) {
    const migrateItems = options.migrateItems !== false;
    const skipRender = Boolean(options.skipRender);
    const ws = ctx.state.ws;
    const m = ws.meta;

    if (!validateEvalSetupDraft(ctx)) return false;

    const cleanedItems = setupState.items
      .map((it) => ({ ...it, name: String(it.name || '').trim() }))
      .filter((it) => it.name);

    // 현재 시트 수정(또는 복제) 시 항목명 변경에 따른 기존 학생 입력값·메모 이관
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

    m.mode = setupState.mode;
    m.year = Number($('setupYearSelect') ? $('setupYearSelect').value : m.year) || new Date().getFullYear();
    m.semester = Number($('setupSemesterSelect') ? $('setupSemesterSelect').value : m.semester) || 2;
    m.grade = Number($('setupGradeSelect') ? $('setupGradeSelect').value : m.grade) || 3;
    m.classNo = Math.max(1, Number($('setupClassInput') ? $('setupClassInput').value : m.classNo) || 1);
    m.shortTitle = $('setupShortTitleInput') ? $('setupShortTitleInput').value.trim() : '';
    m.items = cleanedItems.map((it) => ({ id: it.id, name: it.name, category: it.category || '지식·이해' }));

    if (setupState.mode === 'subject') {
      m.subject = $('setupSubjectSelect') ? $('setupSubjectSelect').value : m.subject;
      m.domain = $('setupDomainInput') ? $('setupDomainInput').value.trim() : '';
      m.achievementStandard = $('setupAchievementTa') ? $('setupAchievementTa').value.trim() : '';
      m.evalCriteria = $('setupEvalCriteriaInput') ? $('setupEvalCriteriaInput').value.trim() : '';
      m.activities = [...setupState.activities];
    } else if (setupState.mode === 'creative') {
      flushActiveCreativeAreaToSubConfig();
      const area = setupState.creativeArea || 'autonomy';
      const curCfg = setupState.creativeSubConfigs[area] || {};
      m.creativeArea = area;
      m.creativeSubConfigs = cloneCreativeSubConfigs(setupState.creativeSubConfigs, false);
      m.domain = String(curCfg.domain || '');
      m.creativeTopic = String(curCfg.topic || '');
      m.clubName = area === 'club' ? String(curCfg.topic || '') : '';
      m.clubActivityDesc = area === 'club' ? String(curCfg.clubIntro || '') : '';
      m.clubType = String(curCfg.clubType || '교육과정 내 동아리');
      m.neisOutputMode = String(curCfg.neisOutputMode || '자율·자치 단독 서술');
      m.activities = [...setupState.activities];
    } else {
      m.behaviorFocus = $('setupBehaviorFocusInput') ? $('setupBehaviorFocusInput').value.trim() : '';
      m.domain = '';
      m.activities = [...setupState.activities];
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

    // 0번 평가 유형 선택 (교과 · 창체 · 행특 3단 카드)
    on('setupTypeSelectorBar', 'click', (e) => {
      const card = e.target.closest('.setup-eval-type-card');
      if (!card) return;
      switchSetupEvalMode(card.dataset.setupEvalMode, resolveCtx());
    });

    // 비우기 & 되돌리기
    on('setupClearAll2to4Btn', 'click', () => clearSection2to4All(resolveCtx(), '2~4번 일괄 비우기'));
    on('setupUndoBtn', 'click', () => undoLastSetupAction(resolveCtx()));
    on('setupClearSec2Btn', 'click', () => clearSection2Only(resolveCtx()));
    on('setupClearCreativeBtn', 'click', () => clearSection2Only(resolveCtx()));
    on('setupClearBehaviorBtn', 'click', () => clearSection2Only(resolveCtx()));
    on('setupClearSec3Btn', 'click', () => clearSection3ItemsOnly(resolveCtx()));
    on('setupClearSec4Btn', 'click', () => clearSection4ActivitiesOnly(resolveCtx()));

    // 과목 변경 안내 배너 버튼
    on('setupSubjectBannerClearBtn', 'click', () => clearSection2to4All(resolveCtx(), '과목 변경 후 2~4번 비우기'));
    on('setupSubjectBannerKeepBtn', 'click', () => hideSubjectChangeBanner());

    // 창체 3영역(자율·자치 / 동아리 / 진로) 전환 & 입력 이벤트
    on('setupCreativeSection', 'click', (e) => {
      const areaBtn = e.target.closest('.setup-creative-area-btn');
      if (areaBtn) {
        switchCreativeArea(areaBtn.dataset.creativeArea, resolveCtx());
        return;
      }
      const domChip = e.target.closest('.setup-creative-domain-chip');
      if (domChip && $('setupCreativeDomainInput')) {
        const spec = getCreativeAreaSpec(setupState.creativeArea);
        const chipVal = domChip.dataset.creativeDomainChip;
        const tokens = parseDomainTokens($('setupCreativeDomainInput').value, spec.recommendedDomains || []);
        const idx = tokens.indexOf(chipVal);
        if (idx >= 0) tokens.splice(idx, 1);
        else tokens.push(chipVal);
        $('setupCreativeDomainInput').value = tokens.join(', ');
        flushActiveCreativeAreaToSubConfig();
        renderCreativeAreaPanel();
        updateSetupTabPreview(resolveCtx());
      }
    });

    on('setupCreativeDomainInput', 'input', () => {
      flushActiveCreativeAreaToSubConfig();
      renderCreativeAreaPanel();
      updateSetupTabPreview(resolveCtx());
    });
    on('setupCreativeTopicInput', 'input', () => {
      flushActiveCreativeAreaToSubConfig();
      updateSetupTabPreview(resolveCtx());
    });
    on('setupClubIntroInput', 'input', () => {
      flushActiveCreativeAreaToSubConfig();
      updateClubIntroCounter();
    });
    on('setupClubTypeSelect', 'change', () => flushActiveCreativeAreaToSubConfig());
    on('setupNeisOutputSelect', 'change', () => flushActiveCreativeAreaToSubConfig());

    // 행발 추천 행동영역 프리셋 칩 클릭 -> 3번 가변 항목에 즉시 추가/제거
    on('setupBehaviorPresetChips', 'click', (e) => {
      const chip = e.target.closest('.setup-behavior-preset-chip');
      if (!chip) return;
      const presetName = String(chip.dataset.behaviorPreset || '').trim();
      if (!presetName) return;

      pushUndoSnapshot(`행동영역 '${presetName}' 토글`);
      const existIdx = setupState.items.findIndex((it) => String(it.name || '').trim() === presetName);
      if (existIdx >= 0) {
        if (setupState.items.length <= 1) {
          setupState.items[0].name = '';
        } else {
          setupState.items.splice(existIdx, 1);
        }
      } else {
        const cat = presetName.includes('능력') || presetName.includes('습관')
          ? '지식·이해'
          : presetName.includes('발표') || presetName.includes('성장')
            ? '과정·기능'
            : '가치·태도';
        if (setupState.items.length === 1 && !String(setupState.items[0].name || '').trim()) {
          setupState.items[0].name = presetName;
          setupState.items[0].category = cat;
        } else {
          setupState.items.push({
            id: `it_beh_${Date.now()}_${setupState.items.length}`,
            oldName: '',
            name: presetName,
            category: cat
          });
        }
      }
      renderSetupItemsList();
      updateSetupTabPreview(resolveCtx());
    });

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
      if (changed && hasNonEmptySection2to4()) {
        showSubjectChangeBanner(nextSubj);
      } else {
        hideSubjectChangeBanner();
      }
    });

    on('setupDomainInput', 'input', () => {
      renderSetupSubjectsAndDomains($('setupSubjectSelect') ? $('setupSubjectSelect').value : '');
      updateSetupTabPreview(resolveCtx());
    });

    // 2022 개정 교과 영역 칩 토글 (공백 포함 영역명 완벽 지원)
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

    // 3번 가변 항목 추가 · 정렬 · 수정 · 이동(▲/▼) · 삭제
    on('setupSortCategoryBtn', 'click', () => sortSetupItemsByCategory(resolveCtx()));
    on('setupSortAlphaBtn', 'click', () => sortSetupItemsAlphabetically(resolveCtx()));

    on('setupAddItemBtn', 'click', () => {
      setupState.items.push(createBlankItem(setupState.items.length));
      flushActiveCreativeAreaToSubConfig();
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
        flushActiveCreativeAreaToSubConfig();
        if (setupState.mode === 'behavior') renderBehaviorPresetsPanel();
        updateSetupTabPreview(resolveCtx());
      }
    });

    on('setupItemsList', 'change', (e) => {
      const sel = e.target.closest('.setup-item-cat');
      if (!sel) return;
      const idx = Number(sel.dataset.setupCatIdx);
      if (setupState.items[idx]) {
        setupState.items[idx].category = sel.value;
        flushActiveCreativeAreaToSubConfig();
      }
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
          if (ctx && ctx.showToast) ctx.showToast('최소 1개 이상의 항목이 필요합니다.', 'warn');
          return;
        }
        pushUndoSnapshot('항목 삭제');
        setupState.items.splice(Number(delBtn.dataset.delSetupItem), 1);
        flushActiveCreativeAreaToSubConfig();
        renderSetupItemsList();
        updateSetupTabPreview(ctx);
      }
    });

    // 3번 항목 ⋮⋮ 핸들 전용 드래그 앤 드롭 (입력칸 텍스트 드래그 방해 방지)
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

    // 4번 활동 풀 추가 / 삭제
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
      pushUndoSnapshot('활동 삭제');
      setupState.activities.splice(Number(del.dataset.delSetupAct), 1);
      renderSetupActivitiesChips();
    });

    // [💾 현재 시트에 설정만 적용]
    on('applyEvalSetupLocalBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('평가 설정 변경')) return;
      if (!applyEvalSetupDraftToMeta(ctx, { migrateItems: true, skipRender: false })) return;
      if ($('evalSetupModal')) $('evalSetupModal').classList.add('hidden');
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);
      if (ctx.showToast) ctx.showToast('✅ 설정 및 항목 구성을 현재 시트에 반영했습니다.', 'success');
    });

    // [✅ 확인 및 새 시트 만들기]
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

        if (hasGas && typeof global.SheetsSync.hasUnsavedChanges === 'function' && global.SheetsSync.hasUnsavedChanges()) {
          await global.SheetsSync.saveNow(syncCtx, { silent: true });
        }

        if (!applyEvalSetupDraftToMeta(ctx, { migrateItems: dataMode === 'clone_current', skipRender: true })) {
          return;
        }

        const keptRosterCount = resetWorkspaceRowsForNewSheet(ctx, dataMode);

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
