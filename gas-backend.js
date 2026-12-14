/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - GAS 백엔드 보관·복사 모듈 (gas-backend.js)
 *
 * [역할]
 * - 최신 Google Apps Script 백엔드(Code.gs) 전체 소스를 무손실 보관(String.raw)
 * - [🔑 GAS · AI 연결 설정] 모달(#connModal) 내 2탭 전환([🔗 연결 설정] ↔ [📋 GAS 백엔드 복사]) 제어
 * - 원클릭 Code.gs 전체 복사, 1분 초간단 배포 가이드, 소스 미리보기 펼치기/접기 지원
 * - 모달이 열릴 때마다 기본 탭([🔗 연결 설정])으로 자동 초기화하여 기존 작업 흐름 보호
 */
(function (global) {
  'use strict';

  // =========================================================================
  // 1. 최신 Code.gs 백엔드 전체 소스 (상단 커스텀 메뉴 onOpen 포함)
  // =========================================================================
  const GAS_BACKEND_CODE = String.raw`/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - GAS 백엔드 (Code.gs)
 *
 * [지원 액션]
 * - onOpen     : 구글시트 상단 '도움말' 옆 커스텀 메뉴(🔑 워크스페이스·토큰) 자동 생성
 * - ping       : 연결 및 토큰 검증 + 스프레드시트 이름/다음 순번 반환
 * - listSheets : 전체 시트 목록 + sheetId + 1행 헤더 기반 A/B 양식 자동 판별 + 페어 정보 반환
 * - createPair : 'N-A. 짧은제목' / 'N-B. 짧은제목' 자동 순번 채번 생성 + _APP_META 저장
 * - loadPair   : sheetId 기반 양방향 데이터 불러오기 (기존 임의 이름 시트도 헤더로 항목 자동 추론)
 * - savePair   : sheetId 기반 양방향 저장 (구글시트에서 탭 이름을 바꿔도 연동 유지)
 * - callGemini : Gemini API 호출 (AI 생성 및 Phase H 정밀 교정 공용)
 *
 * [스크립트 속성 (상단 메뉴 또는 프로젝트 설정 > 스크립트 속성)]
 * - APP_TOKEN      : 웹앱 접근용 비밀 토큰 (미설정 시 토큰 검사 생략)
 * - GEMINI_API_KEY : Google AI Studio Gemini API 키
 * - GEMINI_MODEL   : (선택) 기본값 'auto' (무료 티어 최고속 Flash-Lite 자동 탐지·연동)
 */

const META_SHEET_NAME = '_APP_META';
const DEFAULT_GEMINI_MODEL = 'auto';
const MODEL_CACHE_KEY = 'AUTO_FASTEST_FREE_GEMINI_MODEL_V1';
const MODEL_CACHE_TTL_SEC = 21600; // 6시간마다 최신 모델 목록 자동 갱신 (GAS CacheService 최대치)
const FAST_FREE_FALLBACK_CHAIN = [
  'gemini-flash-lite-latest', // 구글 공식 자동 업데이트 고속 경량 별칭
  'gemini-3.5-flash-lite',    // 무료 티어 초고속 안정 폴백
  'gemini-flash-latest',      // 구글 공식 자동 업데이트 Flash 별칭
  'gemini-3.8-flash',         // 무료 티어 표준 Flash 폴백
  'gemini-4-hydrogen'         // 무료 티어 최신 세대 폴백
];

// =========================================================================
// 0. 구글시트 상단 커스텀 메뉴 ('도움말' 옆 자동 표시)
// =========================================================================
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🔑 워크스페이스·토큰')
    .addItem('🔍 현재 접근 토큰(APP_TOKEN) 확인', 'menuShowAppToken_')
    .addItem('🎲 새 접근 토큰 자동 생성 · 저장', 'menuGenerateAppToken_')
    .addItem('✏️ 접근 토큰 직접 입력 · 해제', 'menuSetCustomAppToken_')
    .addSeparator()
    .addItem('🤖 Gemini API 키 설정 (GEMINI_API_KEY)', 'menuManageGeminiKey_')
    .addItem('📊 시트 연동 상태 · 주소 요약 보기', 'menuShowStatus_')
    .addToUi();
}

function menuShowAppToken_() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  const token = String(props.getProperty('APP_TOKEN') || '').trim();

  if (!token) {
    ui.alert(
      '🔍 접근 토큰(APP_TOKEN) 상태',
      '현재 접근 토큰이 설정되어 있지 않습니다.\n\n' +
      '• 토큰 없이도 웹앱 연결이 바로 작동합니다.\n' +
      '• 보안을 위해 토큰을 걸려면 상단 메뉴의 [🎲 새 접근 토큰 자동 생성 · 저장]을 눌러 주세요.',
      ui.ButtonSet.OK
    );
    return;
  }

  ui.alert(
    '🔍 현재 접근 토큰(APP_TOKEN)',
    '현재 저장된 접근 토큰은 다음과 같습니다.\n\n' +
    token + '\n\n' +
    '※ 웹 화면 우측 상단 [🔑 GAS·AI]의 접근 토큰 칸에 동일하게 입력해 주세요.',
    ui.ButtonSet.OK
  );
}

function menuGenerateAppToken_() {
  const ui = SpreadsheetApp.getUi();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let rand = '';
  for (let i = 0; i < 16; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const newToken = 'ws-' + rand;

  PropertiesService.getScriptProperties().setProperty('APP_TOKEN', newToken);

  ui.alert(
    '🎲 새 접근 토큰 생성 · 저장 완료',
    '새 접근 토큰(APP_TOKEN)이 생성되어 스크립트 속성에 저장되었습니다.\n\n' +
    newToken + '\n\n' +
    '※ 위 토큰을 복사해 웹 화면 [🔑 GAS·AI]의 접근 토큰 칸에 붙여넣어 주세요.',
    ui.ButtonSet.OK
  );
}

function menuSetCustomAppToken_() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  const current = String(props.getProperty('APP_TOKEN') || '').trim();
  const curLabel = current ? ('현재 설정됨: ' + current) : '현재 설정됨: 없음 (미사용)';

  const res = ui.prompt(
    '✏️ 접근 토큰(APP_TOKEN) 직접 입력 · 해제',
    curLabel + '\n\n' +
    '• 새로 사용할 비밀번호(토큰)를 입력한 뒤 [확인]을 누르세요.\n' +
    '• 토큰 검사를 끄려면 "해제"라고 입력해 주세요.',
    ui.ButtonSet.OK_CANCEL
  );

  if (res.getSelectedButton() !== ui.Button.OK) return;
  const input = String(res.getResponseText() || '').trim();

  if (!input) {
    ui.alert('안내', '입력된 내용이 없어 기존 설정을 그대로 유지했습니다.\n토큰을 끄려면 "해제"를 입력해 주세요.', ui.ButtonSet.OK);
    return;
  }

  if (input === '해제' || input === '삭제') {
    props.deleteProperty('APP_TOKEN');
    ui.alert('✅ 토큰 해제 완료', '접근 토큰(APP_TOKEN)을 해제했습니다. 이제 토큰 없이도 연결됩니다.', ui.ButtonSet.OK);
    return;
  }

  props.setProperty('APP_TOKEN', input);
  ui.alert('✅ 접근 토큰 저장 완료', '새 접근 토큰이 저장되었습니다:\n\n' + input, ui.ButtonSet.OK);
}

function menuManageGeminiKey_() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  const current = String(props.getProperty('GEMINI_API_KEY') || '').trim();
  const masked = current
    ? (current.slice(0, 6) + '••••••••' + current.slice(-4))
    : '미설정';

  const res = ui.prompt(
    '🤖 Gemini API 키 설정 (GEMINI_API_KEY)',
    '현재 상태: ' + masked + '\n\n' +
    '• Google AI Studio에서 발급받은 API 키(AIzaSy...)를 입력해 주세요.\n' +
    '• 저장된 키를 지우려면 "해제"라고 입력해 주세요.',
    ui.ButtonSet.OK_CANCEL
  );

  if (res.getSelectedButton() !== ui.Button.OK) return;
  const input = String(res.getResponseText() || '').trim();

  if (!input) {
    ui.alert('안내', '입력된 내용이 없어 기존 설정을 그대로 유지했습니다.', ui.ButtonSet.OK);
    return;
  }

  if (input === '해제' || input === '삭제') {
    props.deleteProperty('GEMINI_API_KEY');
    ui.alert('✅ API 키 삭제 완료', '스크립트 속성의 GEMINI_API_KEY를 삭제했습니다.', ui.ButtonSet.OK);
    return;
  }

  props.setProperty('GEMINI_API_KEY', input);
  ui.alert('✅ Gemini API 키 저장 완료', 'GEMINI_API_KEY가 스크립트 속성에 안전하게 저장되었습니다.', ui.ButtonSet.OK);
}

function menuShowStatus_() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const token = String(props.getProperty('APP_TOKEN') || '').trim();
  const apiKey = String(props.getProperty('GEMINI_API_KEY') || '').trim();
  const nextNo = computeNextPairNo_(ss);

  const keyLabel = apiKey ? ('설정됨 (' + apiKey.slice(0, 6) + '...' + apiKey.slice(-4) + ')') : '미설정';
  const tokenLabel = token ? token : '미설정 (토큰 없이 통과)';

  ui.alert(
    '📊 워크스페이스 연동 상태 요약',
    '• 스프레드시트 이름: ' + ss.getName() + '\n' +
    '• 다음 생성 순번: ' + nextNo + '번 (' + nextNo + '-A / ' + nextNo + '-B)\n' +
    '• 접근 토큰(APP_TOKEN): ' + tokenLabel + '\n' +
    '• Gemini API 키: ' + keyLabel + '\n' +
    '• 시트 주소: ' + ss.getUrl(),
    ui.ButtonSet.OK
  );
}

// =========================================================================
// 1. 웹앱 진입점 (CORS 안전 텍스트 JSON 응답)
// =========================================================================
function doGet() {
  return jsonOut({
    ok: true,
    service: 'ElemAssessWorkspaceGAS',
    version: '2.0-sheets-sync',
    now: nowKst_()
  });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const req = JSON.parse(raw);
    const action = String(req.action || '').trim();
    const token = String(req.token || '').trim();
    const payload = req.payload || {};

    // 접근 토큰 검증 (스크립트 속성에 APP_TOKEN이 설정된 경우에만 강제)
    const props = PropertiesService.getScriptProperties();
    const savedToken = String(props.getProperty('APP_TOKEN') || '').trim();
    if (savedToken && token !== savedToken) {
      return jsonOut({ ok: false, error: '접근 토큰이 일치하지 않습니다. [GAS·AI 설정]을 확인해 주세요.' });
    }

    switch (action) {
      case 'ping':
        return jsonOut(handlePing_(payload));
      case 'listSheets':
        return jsonOut(handleListSheets_());
      case 'createPair':
        return jsonOut(handleCreatePair_(payload));
      case 'loadPair':
        return jsonOut(handleLoadPair_(payload));
      case 'savePair':
        return jsonOut(handleSavePair_(payload));
      case 'callGemini':
        return jsonOut(handleCallGemini_(payload));
      default:
        return jsonOut({ ok: false, error: '지원하지 않는 action입니다: ' + action });
    }
  } catch (err) {
    return jsonOut({
      ok: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function nowKst_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
}

// =========================================================================
// 2. 연결 확인 (ping)
// =========================================================================
function handlePing_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const nextPairNo = computeNextPairNo_(ss);
  const props = PropertiesService.getScriptProperties();
  const scriptApiKey = String(props.getProperty('GEMINI_API_KEY') || '').trim();
  const clientApiKey = String((payload && payload.apiKey) || '').trim();
  const apiKey = clientApiKey || scriptApiKey;
  const configuredModel = String(props.getProperty('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL).trim();
  const isAuto = !configuredModel || configuredModel.toLowerCase() === 'auto';
  const activeModel = isAuto
    ? (apiKey ? resolveFastestFreeCandidates_(apiKey)[0] : FAST_FREE_FALLBACK_CHAIN[0])
    : configuredModel;

  return {
    ok: true,
    spreadsheetName: ss.getName(),
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    nextPairNo: nextPairNo,
    hasApiKey: Boolean(apiKey),
    keySource: clientApiKey ? 'client' : (scriptApiKey ? 'script' : 'none'),
    modelAutoSync: isAuto,
    activeModel: activeModel,
    now: nowKst_()
  };
}

// =========================================================================
// 3. 시트 목록 조회 및 헤더 기반 A/B 양식 자동 판별 (listSheets)
// =========================================================================
function handleListSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const metaMap = readAllMeta_(ss); // key: String(sheetIdA)
  const sheets = ss.getSheets();
  const sheetList = [];
  const pairGroups = {}; // pairNo -> { pairNo, title, sheetA, sheetB, meta }

  sheets.forEach(function (sh) {
    const name = sh.getName();
    if (name === META_SHEET_NAME) return;

    const sheetId = sh.getSheetId();
    const lastCol = Math.min(sh.getLastColumn(), 60);
    const lastRow = sh.getLastRow();
    const headers = (lastCol > 0 && lastRow > 0)
      ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v || '').trim(); })
      : [];

    const schema = detectSheetSchema_(headers);
    const nameInfo = parseShortTabName_(name);

    const item = {
      sheetId: sheetId,
      name: name,
      rowCount: Math.max(0, lastRow - 1),
      headers: headers.filter(Boolean),
      kind: schema.kind,          // 'A' | 'B' | 'UNKNOWN'
      kindLabel: schema.label,
      inferredMode: schema.mode,  // 'subject' | 'creative_auto_club' | 'creative_career' | 'behavior'
      pairNo: nameInfo ? nameInfo.pairNo : null,
      side: nameInfo ? nameInfo.side : null,
      shortTitle: nameInfo ? nameInfo.title : name
    };
    sheetList.push(item);

    // 1) 'N-A. 제목' / 'N-B. 제목' 패턴이면 자동 페어링
    if (nameInfo && (item.kind === 'A' || item.kind === 'B')) {
      const key = String(nameInfo.pairNo);
      if (!pairGroups[key]) {
        pairGroups[key] = {
          pairNo: nameInfo.pairNo,
          title: nameInfo.title,
          sheetA: null,
          sheetB: null,
          meta: null
        };
      }
      if (nameInfo.side === 'A' && !pairGroups[key].sheetA) pairGroups[key].sheetA = item;
      if (nameInfo.side === 'B' && !pairGroups[key].sheetB) pairGroups[key].sheetB = item;
    }
  });

  // 2) _APP_META에 등록된 페어 정보 병합 (탭 이름을 수동 변경했더라도 sheetId로 정확히 복원)
  const sheetById = {};
  sheetList.forEach(function (s) { sheetById[String(s.sheetId)] = s; });

  const matchedPairs = [];
  const usedSheetIds = {};

  Object.keys(metaMap).forEach(function (k) {
    const rec = metaMap[k];
    const sA = sheetById[String(rec.sheetIdA)] || null;
    const sB = rec.sheetIdB ? (sheetById[String(rec.sheetIdB)] || null) : null;
    if (!sA && !sB) return;

    if (sA) usedSheetIds[String(sA.sheetId)] = true;
    if (sB) usedSheetIds[String(sB.sheetId)] = true;

    matchedPairs.push({
      pairNo: rec.pairNo || (sA && sA.pairNo) || null,
      title: rec.title || (sA && sA.shortTitle) || (sA ? sA.name : sB.name),
      sheetIdA: sA ? sA.sheetId : null,
      nameA: sA ? sA.name : '',
      sheetIdB: sB ? sB.sheetId : null,
      nameB: sB ? sB.name : '',
      rowCount: sA ? sA.rowCount : (sB ? sB.rowCount : 0),
      meta: rec.meta || null,
      updatedAt: rec.updatedAt || '',
      source: 'meta'
    });
  });

  // 3) _APP_META에는 없지만 'N-A / N-B' 이름으로 짝이 맞는 시트 추가
  Object.keys(pairGroups).forEach(function (k) {
    const g = pairGroups[k];
    const idA = g.sheetA ? String(g.sheetA.sheetId) : '';
    const idB = g.sheetB ? String(g.sheetB.sheetId) : '';
    if ((idA && usedSheetIds[idA]) || (idB && usedSheetIds[idB])) return;

    matchedPairs.push({
      pairNo: g.pairNo,
      title: g.title,
      sheetIdA: g.sheetA ? g.sheetA.sheetId : null,
      nameA: g.sheetA ? g.sheetA.name : '',
      sheetIdB: g.sheetB ? g.sheetB.sheetId : null,
      nameB: g.sheetB ? g.sheetB.name : '',
      rowCount: g.sheetA ? g.sheetA.rowCount : (g.sheetB ? g.sheetB.rowCount : 0),
      meta: null,
      updatedAt: '',
      source: 'pattern'
    });
  });

  matchedPairs.sort(function (a, b) {
    return (Number(b.pairNo) || 0) - (Number(a.pairNo) || 0);
  });

  return {
    ok: true,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    nextPairNo: computeNextPairNo_(ss),
    pairs: matchedPairs,
    sheets: sheetList
  };
}

/**
 * 1행 헤더만 보고 시트 양식(A: 입력 표, B: 평가 결과, UNKNOWN: 불일치)을 판별
 */
function detectSheetSchema_(headers) {
  const clean = (headers || []).map(function (h) { return String(h || '').trim(); }).filter(Boolean);
  if (!clean.length) {
    return { kind: 'UNKNOWN', label: '빈 시트', mode: 'subject' };
  }

  const hasNo = clean.indexOf('번호') !== -1;
  const hasName = clean.indexOf('이름') !== -1;
  if (!hasNo || !hasName) {
    return { kind: 'UNKNOWN', label: '양식 불일치', mode: 'subject' };
  }

  const isResultB = clean.some(function (h) {
    return h === 'AI 중간 결과값' || h === '최종 출력본(교사 수정)' || h === '최종 출력본' || h === '최종출력본';
  });
  if (isResultB) {
    return { kind: 'B', label: 'B형 · 평가 결과', mode: 'subject' };
  }

  // A형 입력 표일 때 모드 자동 추론
  let mode = 'subject';
  if (clean.indexOf('자율·자치 활동') !== -1 || clean.indexOf('동아리명') !== -1) {
    mode = 'creative_auto_club';
  } else if (clean.indexOf('진로 흥미·특기') !== -1 || clean.indexOf('진로 활동') !== -1) {
    mode = 'creative_career';
  } else if (clean.indexOf('구체적 행동 사례') !== -1 || clean.indexOf('성장·변화 유형') !== -1) {
    mode = 'behavior';
  }

  return { kind: 'A', label: 'A형 · 입력 표(평가요소)', mode: mode };
}

/**
 * '1-A. 문법 문항' 또는 '1-B 문법 문항' 패턴 파싱
 */
function parseShortTabName_(name) {
  const m = String(name || '').trim().match(/^(\d+)-([AB])\.?\s*(.*)$/i);
  if (!m) return null;
  return {
    pairNo: Number(m[1]),
    side: m[2].toUpperCase(),
    title: String(m[3] || '').trim()
  };
}

/**
 * 현재 스프레드시트와 _APP_META에서 사용 중인 최대 순번 + 1 계산
 */
function computeNextPairNo_(ss) {
  let maxNo = 0;
  ss.getSheets().forEach(function (sh) {
    const info = parseShortTabName_(sh.getName());
    if (info && info.pairNo > maxNo) maxNo = info.pairNo;
  });

  const metaMap = readAllMeta_(ss);
  Object.keys(metaMap).forEach(function (k) {
    const n = Number(metaMap[k].pairNo) || 0;
    if (n > maxNo) maxNo = n;
  });

  return maxNo + 1;
}

// =========================================================================
// 4. 새 단축 탭명 페어 생성 (createPair: N-A. 제목 / N-B. 제목)
// =========================================================================
function handleCreatePair_(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const rawTitle = String(payload.title || '').replace(/[\\/?*\[\]:]/g, '').trim();
    const meta = payload.meta || {};
    const shortTitle = rawTitle || buildDefaultShortTitle_(meta);

    const pairNo = computeNextPairNo_(ss);
    const nameA = makeUniqueSheetName_(ss, pairNo + '-A. ' + shortTitle);
    const nameB = makeUniqueSheetName_(ss, pairNo + '-B. ' + shortTitle);

    const sheetA = ss.insertSheet(nameA);
    const sheetB = ss.insertSheet(nameB);

    const headersA = Array.isArray(payload.headersA) && payload.headersA.length
      ? payload.headersA
      : buildDefaultHeadersA_(meta);
    const headersB = Array.isArray(payload.headersB) && payload.headersB.length
      ? payload.headersB
      : getDefaultHeadersB_();

    writeSheetTable_(sheetA, headersA, Array.isArray(payload.tab1Rows) ? payload.tab1Rows : []);
    writeSheetTable_(sheetB, headersB, Array.isArray(payload.tab2Rows) ? payload.tab2Rows : []);

    const record = {
      pairNo: pairNo,
      title: shortTitle,
      sheetIdA: sheetA.getSheetId(),
      sheetIdB: sheetB.getSheetId(),
      meta: meta,
      locked: Boolean(payload.locked),
      updatedAt: nowKst_()
    };
    upsertMetaRecord_(ss, record);

    return {
      ok: true,
      pairNo: pairNo,
      title: shortTitle,
      sheetIdA: sheetA.getSheetId(),
      nameA: sheetA.getName(),
      sheetIdB: sheetB.getSheetId(),
      nameB: sheetB.getName(),
      nextPairNo: pairNo + 1,
      updatedAt: record.updatedAt
    };
  } finally {
    lock.releaseLock();
  }
}

function buildDefaultShortTitle_(meta) {
  const mode = (meta && meta.mode) || 'subject';
  if (mode === 'creative_auto_club') return '창체 자율동아리';
  if (mode === 'creative_career') return '창체 진로';
  if (mode === 'behavior') return '행동특성 종합의견';
  const subj = (meta && meta.subject) ? String(meta.subject) : '교과';
  const firstItem = (meta && Array.isArray(meta.items) && meta.items[0] && meta.items[0].name)
    ? String(meta.items[0].name).slice(0, 10)
    : '수행평가';
  return (subj + ' ' + firstItem).trim();
}

function makeUniqueSheetName_(ss, desired) {
  let base = String(desired || '새 시트').slice(0, 80);
  if (!ss.getSheetByName(base)) return base;
  let n = 2;
  while (ss.getSheetByName(base + ' (' + n + ')')) n++;
  return base + ' (' + n + ')';
}

function buildDefaultHeadersA_(meta) {
  const mode = (meta && meta.mode) || 'subject';
  const cols = ['번호', '이름'];
  if (mode === 'subject') {
    const items = (meta && Array.isArray(meta.items) && meta.items.length)
      ? meta.items
      : [{ name: '듣기·말하기' }, { name: '읽기·쓰기' }];
    items.forEach(function (it) {
      cols.push(it.name);
      cols.push(it.name + '_메모');
    });
    cols.push('개별고정활동', '개별고정활동_메모');
  } else if (mode === 'creative_auto_club') {
    cols.push('자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명');
  } else if (mode === 'creative_career') {
    cols.push('진로 흥미·특기', '진로 활동', '진로 역할·메모');
  } else {
    cols.push('구체적 행동 사례', '성장·변화 유형', '성장·변화 메모');
  }
  cols.push('종합관찰메모');
  return cols;
}

function getDefaultHeadersB_() {
  return [
    '번호',
    '이름',
    '입력요약',
    'AI 중간 결과값',
    '최종 출력본(교사 수정)',
    '글자수',
    '나이스 바이트',
    '최종 수정일시'
  ];
}

// =========================================================================
// 5. sheetId 기반 양방향 불러오기 (loadPair)
// =========================================================================
function handleLoadPair_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetA = findSheetById_(ss, payload.sheetIdA);
  let sheetB = payload.sheetIdB ? findSheetById_(ss, payload.sheetIdB) : null;

  if (!sheetA) {
    return { ok: false, error: '선택한 입력 표(A형) 시트를 찾을 수 없습니다.' };
  }

  const parsedA = readSheetTable_(sheetA);
  const schemaA = detectSheetSchema_(parsedA.headers);
  if (schemaA.kind !== 'A') {
    return { ok: false, error: '선택한 시트(' + sheetA.getName() + ')는 A형 입력 표 양식(번호, 이름 열 필수)에 맞지 않습니다.' };
  }

  // B 시트가 지정되지 않았고 autoCreateB가 true이면 단축 규칙으로 짝 B 시트 자동 생성
  let createdB = false;
  if (!sheetB && payload.autoCreateB) {
    const infoA = parseShortTabName_(sheetA.getName());
    const pairNo = infoA ? infoA.pairNo : computeNextPairNo_(ss);
    const title = infoA ? infoA.title : sheetA.getName().slice(0, 24);
    const nameB = makeUniqueSheetName_(ss, pairNo + '-B. ' + title);
    sheetB = ss.insertSheet(nameB);
    writeSheetTable_(sheetB, getDefaultHeadersB_(), []);
    createdB = true;
  }

  const parsedB = sheetB ? readSheetTable_(sheetB) : { headers: getDefaultHeadersB_(), rows: [] };
  const metaMap = readAllMeta_(ss);
  const savedRec = metaMap[String(sheetA.getSheetId())] || null;

  // _APP_META가 없는 기존 임의 이름 시트는 1행 헤더에서 평가항목·모드를 자동 복원
  const inferredMeta = inferMetaFromHeadersA_(parsedA.headers, schemaA.mode);
  const finalMeta = (savedRec && savedRec.meta) ? savedRec.meta : inferredMeta;

  // 처음 연결된 기존 시트라면 _APP_META에 매핑 기록
  if (!savedRec && sheetB) {
    const infoA = parseShortTabName_(sheetA.getName());
    upsertMetaRecord_(ss, {
      pairNo: infoA ? infoA.pairNo : null,
      title: infoA ? infoA.title : sheetA.getName(),
      sheetIdA: sheetA.getSheetId(),
      sheetIdB: sheetB.getSheetId(),
      meta: finalMeta,
      locked: false,
      updatedAt: nowKst_()
    });
  }

  return {
    ok: true,
    sheetIdA: sheetA.getSheetId(),
    nameA: sheetA.getName(),
    sheetIdB: sheetB ? sheetB.getSheetId() : null,
    nameB: sheetB ? sheetB.getName() : '',
    createdB: createdB,
    pairNo: (savedRec && savedRec.pairNo) || (parseShortTabName_(sheetA.getName()) ? parseShortTabName_(sheetA.getName()).pairNo : null),
    title: (savedRec && savedRec.title) || (parseShortTabName_(sheetA.getName()) ? parseShortTabName_(sheetA.getName()).title : sheetA.getName()),
    locked: Boolean(savedRec && savedRec.locked),
    meta: finalMeta,
    headersA: parsedA.headers,
    tab1Rows: parsedA.rows,
    headersB: parsedB.headers,
    tab2Rows: parsedB.rows
  };
}

function inferMetaFromHeadersA_(headers, mode) {
  const skipCols = {
    '번호': true,
    '이름': true,
    '학년': true,
    '반': true,
    '개별고정활동': true,
    '개별고정활동_메모': true,
    '종합관찰메모': true,
    '최종동기화': true,
    '최종동기화일시': true,
    '최종 수정일시': true,
    '동기화일시': true,
    '자율·자치 활동': true,
    '자율·자치 참여도': true,
    '자율·자치 역할·메모': true,
    '동아리명': true,
    '동아리 활동': true,
    '동아리 참여도': true,
    '동아리 메모': true,
    '진로 흥미·특기': true,
    '진로 활동': true,
    '진로 참여도': true,
    '진로 역할·메모': true,
    '핵심 인성 칩': true,
    '구체적 행동 사례': true,
    '성장·변화 유형': true,
    '성장·변화 메모': true
  };

  const items = [];
  if (mode === 'subject') {
    (headers || []).forEach(function (h, idx) {
      const col = String(h || '').trim();
      if (!col || skipCols[col] || /동기화/.test(col)) return;
      if (/_메모$/.test(col) || /^메모\(/.test(col)) return;
      items.push({ id: 'it_' + (idx + 1), name: col });
    });
  }

  return {
    mode: mode || 'subject',
    grade: 3,
    subject: '국어',
    narrativeDensity: 'standard',
    items: items.length ? items : [{ id: 'it_1', name: '평가항목 1' }]
  };
}

// =========================================================================
// 6. sheetId 기반 양방향 저장 (savePair)
// =========================================================================
function handleSavePair_(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetA = findSheetById_(ss, payload.sheetIdA);
    let sheetB = payload.sheetIdB ? findSheetById_(ss, payload.sheetIdB) : null;

    if (!sheetA) {
      return { ok: false, error: '저장할 A형 시트를 찾을 수 없습니다. (시트가 삭제되었을 수 있습니다.)' };
    }

    // B 시트가 아직 없다면 자동 생성하여 양방향 완성
    if (!sheetB) {
      const infoA = parseShortTabName_(sheetA.getName());
      const pairNo = infoA ? infoA.pairNo : computeNextPairNo_(ss);
      const title = infoA ? infoA.title : sheetA.getName().slice(0, 24);
      sheetB = ss.insertSheet(makeUniqueSheetName_(ss, pairNo + '-B. ' + title));
    }

    const meta = payload.meta || {};
    const headersA = Array.isArray(payload.headersA) && payload.headersA.length
      ? payload.headersA
      : buildDefaultHeadersA_(meta);
    const headersB = Array.isArray(payload.headersB) && payload.headersB.length
      ? payload.headersB
      : getDefaultHeadersB_();

    writeSheetTable_(sheetA, headersA, Array.isArray(payload.tab1Rows) ? payload.tab1Rows : []);
    writeSheetTable_(sheetB, headersB, Array.isArray(payload.tab2Rows) ? payload.tab2Rows : []);

    const infoA = parseShortTabName_(sheetA.getName());
    const metaMap = readAllMeta_(ss);
    const prevRec = metaMap[String(sheetA.getSheetId())] || {};

    const updatedRec = {
      pairNo: payload.pairNo || prevRec.pairNo || (infoA ? infoA.pairNo : null),
      title: payload.title || prevRec.title || (infoA ? infoA.title : sheetA.getName()),
      sheetIdA: sheetA.getSheetId(),
      sheetIdB: sheetB.getSheetId(),
      meta: meta,
      locked: Boolean(payload.locked),
      updatedAt: nowKst_()
    };
    upsertMetaRecord_(ss, updatedRec);

    return {
      ok: true,
      sheetIdA: sheetA.getSheetId(),
      nameA: sheetA.getName(),
      sheetIdB: sheetB.getSheetId(),
      nameB: sheetB.getName(),
      updatedAt: updatedRec.updatedAt
    };
  } finally {
    lock.releaseLock();
  }
}

// =========================================================================
// 7. 시트 읽기/쓰기 및 _APP_META 숨김 탭 헬퍼
// =========================================================================
function findSheetById_(ss, sheetId) {
  if (sheetId === null || sheetId === undefined || sheetId === '') return null;
  const target = Number(sheetId);
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === target) return sheets[i];
  }
  return null;
}

function readSheetTable_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return { headers: [], rows: [] };

  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  const rows = [];

  for (let r = 1; r < values.length; r++) {
    const line = values[r];
    const hasAny = line.some(function (v) { return String(v == null ? '' : v).trim() !== ''; });
    if (!hasAny) continue;

    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      const val = line[c];
      obj[headers[c]] = (val instanceof Date)
        ? Utilities.formatDate(val, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss')
        : (val == null ? '' : val);
    }
    rows.push(obj);
  }
  return { headers: headers.filter(Boolean), rows: rows };
}

function writeSheetTable_(sheet, headers, rowObjects) {
  const cols = (headers || []).map(function (h) { return String(h || '').trim(); }).filter(Boolean);
  if (!cols.length) return;

  const matrix = [cols];
  (rowObjects || []).forEach(function (obj) {
    const rowArr = cols.map(function (colName) {
      const v = obj && Object.prototype.hasOwnProperty.call(obj, colName) ? obj[colName] : '';
      return v == null ? '' : v;
    });
    matrix.push(rowArr);
  });

  sheet.clearContents();
  sheet.getRange(1, 1, matrix.length, cols.length).setValues(matrix);
  sheet.setFrozenRows(1);
}

function getOrCreateMetaSheet_(ss) {
  let sh = ss.getSheetByName(META_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(META_SHEET_NAME);
    sh.getRange(1, 1, 1, 7).setValues([['sheetIdA', 'sheetIdB', 'pairNo', 'title', 'locked', 'metaJson', 'updatedAt']]);
    sh.hideSheet();
  }
  return sh;
}

function readAllMeta_(ss) {
  const sh = ss.getSheetByName(META_SHEET_NAME);
  const map = {};
  if (!sh || sh.getLastRow() < 2) return map;

  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
  vals.forEach(function (r) {
    const idA = String(r[0] || '').trim();
    if (!idA) return;
    let parsedMeta = null;
    try { parsedMeta = r[5] ? JSON.parse(String(r[5])) : null; } catch (_) {}
    map[idA] = {
      sheetIdA: Number(idA),
      sheetIdB: r[1] ? Number(r[1]) : null,
      pairNo: r[2] ? Number(r[2]) : null,
      title: String(r[3] || ''),
      locked: String(r[4]) === 'true' || r[4] === true,
      meta: parsedMeta,
      updatedAt: String(r[6] || '')
    };
  });
  return map;
}

function upsertMetaRecord_(ss, rec) {
  const sh = getOrCreateMetaSheet_(ss);
  const lastRow = sh.getLastRow();
  const idAStr = String(rec.sheetIdA);
  const rowVals = [
    rec.sheetIdA,
    rec.sheetIdB || '',
    rec.pairNo || '',
    rec.title || '',
    Boolean(rec.locked),
    JSON.stringify(rec.meta || {}),
    rec.updatedAt || nowKst_()
  ];

  if (lastRow >= 2) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === idAStr) {
        sh.getRange(i + 2, 1, 1, 7).setValues([rowVals]);
        return;
      }
    }
  }
  sh.appendRow(rowVals);
}

// =========================================================================
// 8. Gemini AI 호출 (무료 최고속 모델 자동 탐지 + 자동 폴백)
// =========================================================================
/**
 * Google AI Studio 모델 목록(/v1beta/models)을 6시간 주기로 조회하여
 * 무료 티어 최고속 Flash-Lite 계열 중 가장 최신 버전을 자동 탐지합니다.
 */
function discoverNewestFastFreeModel_(apiKey) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(MODEL_CACHE_KEY);
  if (cached) return cached;

  try {
    const listUrl = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=' +
      encodeURIComponent(apiKey);
    const res = UrlFetchApp.fetch(listUrl, { method: 'get', muteHttpExceptions: true });
    if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) return '';

    const data = JSON.parse(res.getContentText() || '{}');
    const models = Array.isArray(data.models) ? data.models : [];

    let bestModel = '';
    let bestScore = -1;

    models.forEach(function (m) {
      const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      if (methods.indexOf('generateContent') === -1) return;

      const fullName = String(m.name || '').replace(/^models\//, '').trim();
      const lower = fullName.toLowerCase();

      // 텍스트 생성용 gemini-X.Y-flash-lite 계열만 선별 (음성·이미지·실험·임베딩 제외)
      if (!/^gemini-\d+(?:\.\d+)?-flash-lite(?:-[a-z0-9-]+)?$/.test(lower)) return;
      if (/(?:tts|audio|image|vision|embedding|exp)/.test(lower)) return;

      const verMatch = lower.match(/^gemini-(\d+)(?:\.(\d+))?-flash-lite/);
      if (!verMatch) return;

      const major = Number(verMatch[1]) || 0;
      const minor = Number(verMatch[2]) || 0;
      const isPreview = lower.indexOf('preview') !== -1;
      // 같은 버전이면 정식(stable) 버전을 preview보다 우선
      const score = major * 10000 + minor * 100 + (isPreview ? 0 : 10);

      if (score > bestScore) {
        bestScore = score;
        bestModel = fullName;
      }
    });

    if (bestModel) {
      cache.put(MODEL_CACHE_KEY, bestModel, MODEL_CACHE_TTL_SEC);
    }
    return bestModel;
  } catch (_) {
    return '';
  }
}

/**
 * 호출에 사용할 무료 고속 모델 후보 체인을 중복 없이 구성합니다.
 * 1순위: 실시간 탐지된 최신 Flash-Lite 버전 (개선작 출시 시 자동 반영)
 * 2순위: gemini-flash-lite-latest (구글 공식 자동 업데이트 별칭)
 * 3순위 이후: 안정적인 무료 고속 폴백 체인
 */
function resolveFastestFreeCandidates_(apiKey) {
  const candidates = [];
  const discovered = discoverNewestFastFreeModel_(apiKey);
  if (discovered) candidates.push(discovered);

  FAST_FREE_FALLBACK_CHAIN.forEach(function (m) {
    if (candidates.indexOf(m) === -1) candidates.push(m);
  });
  return candidates;
}

function handleCallGemini_(payload) {
  const props = PropertiesService.getScriptProperties();
  const scriptApiKey = String(props.getProperty('GEMINI_API_KEY') || '').trim();
  const clientApiKey = String((payload && payload.apiKey) || '').trim();
  const apiKey = clientApiKey || scriptApiKey;

  if (!apiKey) {
    return { ok: false, error: 'GAS 스크립트 속성(GEMINI_API_KEY) 또는 [🔑 GAS·AI 설정]의 Gemini API Key가 설정되지 않았습니다.' };
  }

  const prompt = String(payload.prompt || '').trim();
  if (!prompt) {
    return { ok: false, error: '프롬프트가 비어 있습니다.' };
  }

  const requestedModel = String(payload.model || props.getProperty('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL).trim();
  const isAuto = !requestedModel || requestedModel.toLowerCase() === 'auto';
  const candidates = isAuto
    ? resolveFastestFreeCandidates_(apiKey)
    : [requestedModel].concat(
        resolveFastestFreeCandidates_(apiKey).filter(function (m) { return m !== requestedModel; })
      );

  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: typeof payload.temperature === 'number' ? payload.temperature : 0.45
    }
  };

  if (payload.systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: String(payload.systemInstruction) }]
    };
  }
  if (payload.responseMimeType) {
    body.generationConfig.responseMimeType = String(payload.responseMimeType);
  }

  const serializedBody = JSON.stringify(body);
  let lastError = '';

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey);

    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: serializedBody,
      muteHttpExceptions: true
    });

    const code = res.getResponseCode();
    const textBody = res.getContentText();

    if (code >= 200 && code < 300) {
      const data = JSON.parse(textBody);
      const outText = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;

      if (outText) {
        return {
          ok: true,
          text: String(outText).trim(),
          model: model,
          modelVersion: (data && data.modelVersion) ? String(data.modelVersion) : model,
          autoResolved: isAuto
        };
      }
      lastError = 'Gemini 응답 텍스트가 비어 있습니다. (' + model + ')';
      continue;
    }

    lastError = 'Gemini API 오류 (' + code + ', ' + model + '): ' + textBody.slice(0, 220);

    // 404(지원 종료/미존재), 429(무료 한도 초과), 503(일시 과부하) 시 캐시를 비우고 다음 무료 고속 모델로 자동 전환
    if (code === 404 || code === 429 || code === 503) {
      if (code === 404 && i === 0) {
        try { CacheService.getScriptCache().remove(MODEL_CACHE_KEY); } catch (_) {}
      }
      continue;
    }

    // 키 오류(401/403)나 요청 형식 오류(400)는 즉시 반환
    break;
  }

  return { ok: false, error: lastError || 'Gemini 호출에 실패했습니다.' };
}`.trim();

  // =========================================================================
  // 2. 상태 및 공용 헬퍼
  // =========================================================================
  const backendState = {
    activeTab: 'settings', // 'settings' | 'backend'
    previewOpen: false,
    copyResetTimer: null
  };

  let boundEvents = false;

  function $(id) {
    return document.getElementById(id);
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

  function notify(msg, type = 'info') {
    if (global.ApiIO && typeof global.ApiIO.showToast === 'function') {
      global.ApiIO.showToast(msg, type);
    }
  }

  function copyTextSafe(text) {
    if (global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') {
      return global.ApiIO.copyTextSafe(text);
    }
    const ta = document.createElement('textarea');
    ta.value = String(text == null ? '' : text);
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    } finally {
      ta.remove();
    }
    return ok;
  }

  // =========================================================================
  // 3. [📋 GAS 백엔드 복사] 탭 내부 UI 마운트 & 상태 제어
  // =========================================================================
  function buildBackendPanelInnerHtml() {
    const lineCount = GAS_BACKEND_CODE.split('\n').length;
    return `
      <div class="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-50 via-white to-violet-50 border border-indigo-200 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="font-extrabold text-indigo-950 text-xs">🚀 Google Apps Script 백엔드 (Code.gs)</div>
          <span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-extrabold tabular-nums">최신판 · ${lineCount}줄</span>
        </div>
        <ul class="space-y-1 text-[11px] text-slate-600 leading-relaxed">
          <li>• 구글시트 상단 <strong>'도움말' 옆 [🔑 워크스페이스·토큰]</strong> 커스텀 메뉴 포함</li>
          <li>• 시트 자동 순번 채번(<code>N-A / N-B</code>) 및 <code>sheetId</code> 양방향 동기화 지원</li>
          <li>• 무료 티어 최고속 Flash-Lite 최신 모델 자동 탐지 및 폴백 내장</li>
        </ul>
        <button type="button" id="copyGasBackendCodeBtn" class="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition flex items-center justify-center gap-1.5">
          <span>📋 Code.gs 전체 코드 원클릭 복사</span>
        </button>
      </div>

      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-[11px] text-slate-700 leading-relaxed">
        <div class="font-extrabold text-slate-900">📌 1분 초간단 구글시트 연결 순서</div>
        <ol class="list-decimal list-inside space-y-1">
          <li>새 구글 스프레드시트 열기 → 상단 <strong>[확장 프로그램] → [Apps Script]</strong> 클릭</li>
          <li>편집기의 기존 코드 전체 삭제 후 복사한 <strong>Code.gs 붙여넣기 · 저장(Ctrl+S)</strong></li>
          <li>우측 상단 <strong>[배포] → [새 배포]</strong> → 유형: <strong>웹 앱</strong> · 액세스 권한: <strong>모든 사용자</strong></li>
          <li>발급된 <strong>웹앱 URL</strong>을 복사해 <strong>[🔗 연결 설정]</strong> 탭에 붙여넣고 <strong>[저장 및 연결]</strong></li>
        </ol>
        <p class="text-[10px] text-slate-500 pt-1 border-t border-slate-200/80">
          💡 스프레드시트로 돌아가 새로고침(F5)하면 상단 <strong>'도움말' 옆 [🔑 워크스페이스·토큰]</strong> 메뉴에서 접근 토큰과 Gemini 키를 바로 설정할 수 있습니다.
        </p>
      </div>

      <div class="space-y-1.5">
        <button type="button" id="toggleGasBackendPreviewBtn" class="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-slate-600 hover:text-indigo-700 transition">
          <span id="gasBackendPreviewArrow">▸</span>
          <span>Code.gs 소스 미리보기 (펼치기/접기)</span>
        </button>
        <div id="gasBackendPreviewWrap" class="hidden rounded-xl border border-slate-300 bg-slate-900 text-slate-100 overflow-hidden">
          <div class="px-3 py-1.5 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-[10px] text-slate-300 font-bold">
            <span>Code.gs (읽기 전용 미리보기)</span>
            <button type="button" id="copyGasBackendMiniBtn" class="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold">복사</button>
          </div>
          <pre id="gasBackendCodePreviewPre" class="p-3 text-[11px] leading-relaxed overflow-auto max-h-56 font-mono select-all"></pre>
        </div>
      </div>
    `;
  }

  function resetCopyButtonLabel() {
    const btn = $('copyGasBackendCodeBtn');
    if (!btn) return;
    btn.className = 'w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition flex items-center justify-center gap-1.5';
    btn.innerHTML = '<span>📋 Code.gs 전체 코드 원클릭 복사</span>';
  }

  function copyCode() {
    const ok = copyTextSafe(GAS_BACKEND_CODE);
    const btn = $('copyGasBackendCodeBtn');

    if (btn) {
      if (backendState.copyResetTimer) {
        clearTimeout(backendState.copyResetTimer);
        backendState.copyResetTimer = null;
      }
      if (ok) {
        btn.className = 'w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition flex items-center justify-center gap-1.5';
        btn.innerHTML = '<span>✅ 복사 완료! Apps Script 편집기에 붙여넣으세요</span>';
        backendState.copyResetTimer = setTimeout(() => {
          resetCopyButtonLabel();
          backendState.copyResetTimer = null;
        }, 3200);
      }
    }

    if (ok) {
      notify('📋 최신 Code.gs 전체 코드를 클립보드에 복사했습니다. Apps Script에 붙여넣어 주세요.', 'success');
    } else {
      togglePreview(true);
      notify('클립보드 자동 복사가 차단되었습니다. 아래 소스 미리보기에서 전체 선택(Ctrl+A) 후 복사해 주세요.', 'warn');
    }
    return ok;
  }

  function togglePreview(forceOpen) {
    const wrap = $('gasBackendPreviewWrap');
    const arrow = $('gasBackendPreviewArrow');
    if (!wrap) return;
    backendState.previewOpen = typeof forceOpen === 'boolean' ? forceOpen : !backendState.previewOpen;
    wrap.classList.toggle('hidden', !backendState.previewOpen);
    if (arrow) arrow.textContent = backendState.previewOpen ? '▾' : '▸';
  }

  function switchTab(tabName) {
    const nextTab = tabName === 'backend' ? 'backend' : 'settings';
    backendState.activeTab = nextTab;
    const isBackend = nextTab === 'backend';

    const settingsTabBtn = $('connTabSettingsBtn');
    const backendTabBtn = $('connTabBackendBtn');
    const settingsPanel = $('connTabSettingsPanel');
    const backendPanel = $('connTabBackendPanel');
    const footerSettings = $('connFooterSettingsWrap');
    const footerBackend = $('connFooterBackendWrap');

    if (settingsTabBtn) {
      settingsTabBtn.className = `px-3 py-1.5 rounded-xl text-xs transition ${
        !isBackend ? 'font-extrabold bg-white text-indigo-700 shadow-sm' : 'font-bold text-slate-600 hover:text-slate-900'
      }`;
    }
    if (backendTabBtn) {
      backendTabBtn.className = `px-3 py-1.5 rounded-xl text-xs transition ${
        isBackend ? 'font-extrabold bg-indigo-600 text-white shadow-sm' : 'font-bold text-slate-600 hover:text-slate-900'
      }`;
    }

    if (settingsPanel) settingsPanel.classList.toggle('hidden', isBackend);
    if (backendPanel) backendPanel.classList.toggle('hidden', !isBackend);
    if (footerSettings) footerSettings.classList.toggle('hidden', isBackend);
    if (footerBackend) footerBackend.classList.toggle('hidden', !isBackend);
  }

  // =========================================================================
  // 4. DOM 마운트 및 이벤트 바인딩 (1회 안전 등록)
  // =========================================================================
  function mount() {
    const panel = $('connTabBackendPanel');
    if (panel && !panel.dataset.mounted) {
      panel.dataset.mounted = '1';
      panel.innerHTML = buildBackendPanelInnerHtml();
    }
    const pre = $('gasBackendCodePreviewPre');
    if (pre && !pre.textContent) {
      pre.textContent = GAS_BACKEND_CODE;
    }
  }

  function bindEvents() {
    mount();
    if (boundEvents) return;
    boundEvents = true;

    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    // 모달이 열릴 때마다 기본 탭([🔗 연결 설정])으로 안전 초기화
    on('openConnModalBtn', 'click', () => {
      mount();
      resetCopyButtonLabel();
      togglePreview(false);
      switchTab('settings');
    });

    on('connTabSettingsBtn', 'click', () => switchTab('settings'));
    on('connTabBackendBtn', 'click', () => {
      mount();
      switchTab('backend');
    });
    on('goToConnSettingsTabBtn', 'click', () => {
      switchTab('settings');
      const urlInp = $('connGasUrlInput');
      if (urlInp) {
        urlInp.focus();
        urlInp.select();
      }
    });

    on('copyGasBackendCodeBtn', 'click', () => copyCode());
    on('copyGasBackendMiniBtn', 'click', () => copyCode());
    on('toggleGasBackendPreviewBtn', 'click', () => togglePreview());
  }

  function getCode() {
    return GAS_BACKEND_CODE;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEvents);
  } else {
    bindEvents();
  }

  global.GasBackend = {
    getCode,
    copyCode,
    switchTab,
    togglePreview,
    mount,
    bindEvents
  };
})(window);
