/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 공통 유틸리티 및 UI 일원화 모듈 (workspace-common.js)
 *
 * [역할]
 * - 여러 UI 모듈(frame.js, eval-setup.js, tab1-table.js, tab2-review.js, activity-table.js, sheets-sync.js)에
 *   중복 분산되어 있던 컨텍스트·DOM·알림·잠금·동기화 헬퍼를 단일 진입점으로 통합
 * - 교과 · 창의적 체험활동(자율·자치 / 동아리 / 진로) · 행동특성·종합의견의 모드/영역 정규화 및 메타 배지 제공
 * - 전 모드 공통 4색 수준 칩(상·중·성장·지원), 가변 항목 정제, 표준 학생 행 생성기(createEmptyStudentRow) 제공
 */
(function (global) {
  'use strict';

  // =========================================================================
  // 1. 전 모드 공용 상수 (수준 칩 · 성취영역 · 예약 열 헤더)
  // =========================================================================
  const LEVEL_CHIPS = Object.freeze([
    Object.freeze({
      value: '상',
      label: '상',
      activeCls: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
      idleCls: 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
    }),
    Object.freeze({
      value: '중',
      label: '중',
      activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
      idleCls: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
    }),
    Object.freeze({
      value: '성장',
      label: '🌱 성장',
      activeCls: 'bg-amber-500 text-white border-amber-500 shadow-sm',
      idleCls: 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'
    }),
    Object.freeze({
      value: '지원',
      label: '💛 지원',
      activeCls: 'bg-rose-500 text-white border-rose-500 shadow-sm',
      idleCls: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
    })
  ]);

  const ITEM_CATEGORIES = Object.freeze(['지식·이해', '과정·기능', '가치·태도']);

  // 가변 평가·관찰항목으로 취급하지 않는 시스템·메타·고정 열 이름 집합
  const NON_ITEM_HEADER_SET = Object.freeze(new Set([
    '번호', '이름', '학년', '반',
    '개별고정활동', '개별고정활동_메모', '자동배정개수', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    // 구버전 시트 하위 호환 마이그레이션용 예약 열
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]));

  const FALLBACK_CREATIVE_AREAS = Object.freeze({
    autonomy: Object.freeze({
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
    }),
    club: Object.freeze({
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
    }),
    career: Object.freeze({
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
    })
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

  const FALLBACK_BEHAVIOR_DEFAULT_ITEMS = Object.freeze([
    Object.freeze({ id: 'it_beh_1', name: '기본 생활 습관', category: '가치·태도' }),
    Object.freeze({ id: 'it_beh_2', name: '수업 태도·발표', category: '과정·기능' }),
    Object.freeze({ id: 'it_beh_3', name: '교우 관계·배려', category: '가치·태도' })
  ]);

  // =========================================================================
  // 2. DOM · 컨텍스트 · 알림 · 잠금 · 동기화 공용 헬퍼
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  /**
   * 직접 전달된 ctx 객체, getter 함수, 또는 모듈 보관 fallbackResolver에서 컨텍스트 안전 추출
   */
  function resolveCtx(ctxOrGetter, fallbackResolver) {
    if (typeof ctxOrGetter === 'function') {
      const resolved = ctxOrGetter();
      if (resolved) return resolved;
    } else if (ctxOrGetter && typeof ctxOrGetter === 'object') {
      return ctxOrGetter;
    }
    if (typeof fallbackResolver === 'function') {
      return fallbackResolver();
    }
    return null;
  }

  function escapeHtml(s) {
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

  function nowKst() {
    if (global.ApiIO && typeof global.ApiIO.nowKst === 'function') {
      return global.ApiIO.nowKst();
    }
    try {
      return new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false });
    } catch (_) {
      return new Date().toLocaleString('ko-KR');
    }
  }

  function calcNeisBytes(text) {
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

  // =========================================================================
  // 3. 모드 · 창체 3영역 · 수준 칩 정규화 및 메타 배지 정보
  // =========================================================================
  function normalizeLevelVal(rawVal) {
    const s = String(rawVal == null ? '' : rawVal).trim();
    return s === '하' ? '성장' : s;
  }

  function normalizeWorkspaceMode(rawMode) {
    const m = String(rawMode || 'subject').trim();
    if (m === 'creative' || m === 'creative_auto_club' || m === 'creative_career') return 'creative';
    if (m === 'behavior') return 'behavior';
    return 'subject';
  }

  function inferCreativeArea(meta) {
    const m = meta || {};
    if (m.creativeArea === 'autonomy' || m.creativeArea === 'club' || m.creativeArea === 'career') {
      return m.creativeArea;
    }
    if (m.mode === 'creative_career') return 'career';
    return 'autonomy';
  }

  function getCreativeAreaSpec(areaKey) {
    const wr = global.WritingRules;
    if (wr && typeof wr.getCreativeAreaSpec === 'function') {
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
    const wr = global.WritingRules;
    if (wr && typeof wr.getBehaviorDomainPresets === 'function') {
      return wr.getBehaviorDomainPresets();
    }
    return [...FALLBACK_BEHAVIOR_PRESETS];
  }

  function getModeLabelInfo(mode, creativeArea = 'autonomy') {
    const norm = normalizeWorkspaceMode(mode);
    if (norm === 'creative') {
      const spec = getCreativeAreaSpec(creativeArea);
      const shortLabel = spec.shortLabel || '자율·자치';
      const icon = spec.icon || '🌱';
      return {
        mode: 'creative',
        creativeArea: spec.id || creativeArea,
        icon,
        shortLabel,
        label: `창의적 체험활동 · ${shortLabel}`,
        cls: 'bg-emerald-100 text-emerald-800 border-emerald-200'
      };
    }
    if (norm === 'behavior') {
      return {
        mode: 'behavior',
        creativeArea: null,
        icon: '💛',
        shortLabel: '행동특성',
        label: '행동특성·종합의견',
        cls: 'bg-amber-100 text-amber-800 border-amber-200'
      };
    }
    return {
      mode: 'subject',
      creativeArea: null,
      icon: '📘',
      shortLabel: '교과 수행평가',
      label: '교과 수행평가',
      cls: 'bg-indigo-100 text-indigo-800 border-indigo-200'
    };
  }

  // =========================================================================
  // 4. 가변 평가·관찰항목 정제 · 항목 메모 접근자 · 표준 학생 행 생성기
  // =========================================================================
  function isValidEvalItemName(name) {
    const s = String(name == null ? '' : name).trim();
    if (!s || NON_ITEM_HEADER_SET.has(s) || /동기화/.test(s)) return false;
    if (/_메모$/.test(s) || /^메모\(/.test(s)) return false;
    return true;
  }

  function sanitizeEvalItemsList(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    const seen = new Set();
    return rawItems
      .map((it, idx) => {
        const obj = typeof it === 'string' ? { name: it } : (it || {});
        const name = String(obj.name == null ? '' : obj.name).trim();
        return {
          id: obj.id || `it_${idx + 1}`,
          name,
          category: obj.category || '지식·이해'
        };
      })
      .filter((it) => {
        if (!isValidEvalItemName(it.name) || seen.has(it.name)) return false;
        seen.add(it.name);
        return true;
      });
  }

  function isUntouchedDefaultSubjectItems(items) {
    return Array.isArray(items) &&
      items.length === 2 &&
      items[0] && items[0].id === 'it_1' && items[0].name === '듣기·말하기' &&
      items[1] && items[1].id === 'it_2' && items[1].name === '읽기·쓰기';
  }

  function getDefaultItemsForMode(mode, creativeArea = 'autonomy') {
    const normMode = normalizeWorkspaceMode(mode);
    if (normMode === 'creative') {
      const spec = getCreativeAreaSpec(creativeArea);
      return spec.defaultItems.map((it, idx) => ({
        id: it.id || `it_${creativeArea}_${idx + 1}`,
        name: it.name,
        category: it.category || '과정·기능'
      }));
    }
    if (normMode === 'behavior') {
      const wr = global.WritingRules;
      const src = (wr && Array.isArray(wr.BEHAVIOR_DEFAULT_ITEMS) && wr.BEHAVIOR_DEFAULT_ITEMS.length)
        ? wr.BEHAVIOR_DEFAULT_ITEMS
        : FALLBACK_BEHAVIOR_DEFAULT_ITEMS;
      return src.map((it, idx) => ({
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

  /**
   * 현재 시트 메타(meta)에서 유효한 가변 평가·관찰항목 목록을 일관되게 추출
   */
  function getEffectiveItems(meta) {
    const m = meta || {};
    const normMode = normalizeWorkspaceMode(m.mode);

    if (normMode === 'subject') {
      const cleaned = sanitizeEvalItemsList(m.items);
      return cleaned.length ? cleaned : getDefaultItemsForMode('subject');
    }

    if (normMode === 'creative') {
      const area = inferCreativeArea(m);
      const subCfg = m.creativeSubConfigs && m.creativeSubConfigs[area];
      if (subCfg && Array.isArray(subCfg.items) && subCfg.items.length) {
        const subCleaned = sanitizeEvalItemsList(subCfg.items);
        if (subCleaned.length) return subCleaned;
      }
      const cleaned = sanitizeEvalItemsList(m.items);
      if (cleaned.length && !isUntouchedDefaultSubjectItems(cleaned)) {
        return cleaned;
      }
      return getDefaultItemsForMode('creative', area);
    }

    const cleaned = sanitizeEvalItemsList(m.items);
    if (cleaned.length && !isUntouchedDefaultSubjectItems(cleaned)) {
      return cleaned;
    }
    return getDefaultItemsForMode('behavior');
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
    row[`${itemName}_메모`] = value == null ? '' : String(value);
    const legacyKey = `메모(${itemName})`;
    if (Object.prototype.hasOwnProperty.call(row, legacyKey)) {
      delete row[legacyKey];
    }
  }

  /**
   * 전 모드(교과 · 창체 · 행발) 공통 표준 학생 행 생성기 (구버전 좀비 필드 제거)
   */
  function createEmptyStudentRow(no, name, seq = 0) {
    return {
      _id: `stu_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 7)}`,
      _checked: true,
      '번호': no,
      '이름': name == null ? '' : String(name),
      '개별고정활동': '',
      '개별고정활동_메모': '',
      '자동배정개수': 1,
      '종합관찰메모': ''
    };
  }

  /**
   * 현재 워크스페이스에 교사가 입력한 평가·관찰·AI 결과 데이터가 있는지 판별
   */
  function hasEnteredEvalContent(ws) {
    if (!ws || typeof ws !== 'object') return false;
    const rows1 = Array.isArray(ws.tab1Rows) ? ws.tab1Rows : [];
    const rows2 = Array.isArray(ws.tab2Rows) ? ws.tab2Rows : [];

    const hasTab2Output = rows2.some((r2) =>
      String(r2['AI 중간 결과값'] || '').trim() ||
      String(r2['최종 출력본(교사 수정)'] || '').trim()
    );
    if (hasTab2Output) return true;

    const items = getEffectiveItems(ws.meta);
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

  global.WorkspaceCommon = Object.freeze({
    LEVEL_CHIPS,
    ITEM_CATEGORIES,
    NON_ITEM_HEADER_SET,
    $,
    resolveCtx,
    escapeHtml,
    nowKst,
    calcNeisBytes,
    notify,
    checkLocked,
    scheduleSync,
    normalizeLevelVal,
    normalizeWorkspaceMode,
    inferCreativeArea,
    getCreativeAreaSpec,
    getBehaviorPresets,
    getModeLabelInfo,
    isValidEvalItemName,
    sanitizeEvalItemsList,
    getDefaultItemsForMode,
    getEffectiveItems,
    getItemMemo,
    setItemMemo,
    createEmptyStudentRow,
    hasEnteredEvalContent
  });
})(window);
