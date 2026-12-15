/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 나이스(NEIS) 반자동 입력 도우미 모듈 (neis-helper.js)
 *
 * [역할]
 * - 모드 1: Windows 내장 PowerShell 기반 일회용 반자동 입력 스크립트(.bat) 생성 및 다운로드
 *   · 교과 수행평가 모드: 기본 Tab 3회 (평가결과 → 체크박스 → 임의입력 드롭다운 → 다음 학생)
 *   · 창체(자율·동아리·진로) · 행동특성·종합의견 모드: 기본 Tab 2회 (특기사항 → 글자수/바이트 → 다음 학생)
 *   · 기본 순수 Ctrl+V 단독 입력 (Ctrl+A 미사용으로 나이스 전체선택·그리드 충돌 원천 차단)
 *   · 도움반·평가 미실시(빈 평가문) 학생은 붙여넣기·Enter 없이 Tab×N으로 안전하게 건너뜀
 *   · 기본값으로 '마지막 평가문이 있는 학생'까지만 자동 입력 후 종료 (뒤쪽 빈 행 헛돔 방지)
 *   · UTF-8 Base64 데이터 내장 + 환경변수 SELF_BAT 로드 방식으로 한글 경로·문장 깨짐 0% 보장
 * - 모드 2: 항상 위 순차 복사 미니창 (Chrome/Edge Document PiP 우선, 미지원 시 경량 팝업 폴백)
 * - 모드 3: 기존 전체 줄바꿈(\n) 일괄 복사 (빈 평가문은 빈 줄 유지로 엑셀·한글 표 행 정렬 보존)
 */
(function (global) {
  'use strict';

  const SPEED_PRESETS = Object.freeze({
    fast: { label: '빠름 (250ms)', delayMs: 250 },
    normal: { label: '보통 (400ms · 권장)', delayMs: 400 },
    slow: { label: '느림 (650ms · 안정)', delayMs: 650 }
  });

  const helperState = {
    tabCount: 3,
    lastAutoMode: '',
    speedKey: 'normal',
    countdownSec: 5,
    startIndex: 0,
    stopAtLastFilled: true,
    overwriteCell: false, // 기본 OFF (켤 때도 Ctrl+A 대신 End→Shift+Home→Backspace만 사용)
    activePipWindow: null
  };

  let ctxResolver = null;
  let boundEvents = false;

  // =========================================================================
  // 1. 공용 헬퍼 & 모드 판별 · 인코딩 유틸리티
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

  function notify(ctx, msg, type = 'info') {
    if (ctx && typeof ctx.showToast === 'function') {
      ctx.showToast(msg, type);
      return;
    }
    if (global.ApiIO && typeof global.ApiIO.showToast === 'function') {
      global.ApiIO.showToast(msg, type);
    }
  }

  function resolveWorkspaceMode(ctx) {
    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    if (global.WorkspaceCommon && typeof global.WorkspaceCommon.normalizeWorkspaceMode === 'function') {
      return global.WorkspaceCommon.normalizeWorkspaceMode(m.mode);
    }
    const raw = String(m.mode || 'subject').trim();
    if (raw === 'creative' || raw === 'creative_auto_club' || raw === 'creative_career') return 'creative';
    if (raw === 'behavior') return 'behavior';
    return 'subject';
  }

  function getDefaultTabCountForMode(normMode) {
    return (normMode === 'creative' || normMode === 'behavior') ? 2 : 3;
  }

  function getModeDisplayShortName(meta, normMode) {
    const m = meta || {};
    if (String(m.shortTitle || '').trim()) return String(m.shortTitle).trim();
    if (normMode === 'creative') {
      const area = (global.WorkspaceCommon && typeof global.WorkspaceCommon.inferCreativeArea === 'function')
        ? global.WorkspaceCommon.inferCreativeArea(m)
        : (m.creativeArea || 'autonomy');
      const areaLabel = area === 'club' ? '창체_동아리' : area === 'career' ? '창체_진로' : '창체_자율';
      return areaLabel;
    }
    if (normMode === 'behavior') {
      return '행동특성_종합의견';
    }
    return String(m.subject || '수행평가').trim();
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

  /**
   * 특정 문서(document) 컨텍스트 안에서 안전하게 클립보드 복사 수행
   * - 메인 창과 Document PiP / 팝업 미니창 모두에서 안정적으로 작동
   */
  function copyTextInDocument(doc, text) {
    const targetDoc = doc || document;
    const out = String(text == null ? '' : text);
    if (targetDoc === document && global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') {
      return global.ApiIO.copyTextSafe(out);
    }
    try {
      const ta = targetDoc.createElement('textarea');
      ta.value = out;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      targetDoc.body.appendChild(ta);
      ta.select();
      const ok = targetDoc.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  /**
   * UTF-8 문자열을 순수 ASCII Base64로 안전 변환 (한글·특수문자 깨짐 원천 차단)
   */
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(String(str == null ? '' : str));
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }

  /**
   * 나이스 입력칸(단일행) 호환을 위해 내부 줄바꿈을 공백 1칸으로 정규화
   */
  function normalizeNeisSingleLine(text) {
    return String(text == null ? '' : text)
      .replace(/\r?\n+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // =========================================================================
  // 2. 현재 워크스페이스 학생 평가문 목록 추출 및 범위 계산
  // =========================================================================
  function collectStudentEntries(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return [];
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
      ctx.syncTab2RowsFromTab1();
    } else if (typeof ctx.getSyncContext === 'function') {
      const syncCtx = ctx.getSyncContext();
      if (syncCtx && typeof syncCtx.syncTab2RowsFromTab1 === 'function') {
        syncCtx.syncTab2RowsFromTab1();
      }
    }

    const rows2 = ctx.state.ws.tab2Rows || [];
    return rows2.map((r2, idx) => {
      const no = r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : idx + 1;
      const name = String(r2['이름'] || '').trim() || '(이름 없음)';
      const rawText = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '');
      const text = normalizeNeisSingleLine(rawText);
      const bytes = calcNeisBytes(text);
      const guardStatus = r2._guardDetail && r2._guardDetail.status;
      return {
        idx,
        no,
        name,
        text,
        isEmpty: text.length === 0,
        chars: text.length,
        bytes,
        hasFail: text.length > 0 && guardStatus === 'fail',
        overBytes: bytes > 1500
      };
    });
  }

  function computeActiveSlice(entries, startIndex, stopAtLastFilled) {
    if (!entries.length) {
      return { slice: [], endIndex: -1, filledCount: 0, skipCount: 0 };
    }
    const safeStart = Math.max(0, Math.min(entries.length - 1, Number(startIndex) || 0));
    let endIndex = entries.length - 1;

    if (stopAtLastFilled) {
      let lastFilled = -1;
      for (let i = entries.length - 1; i >= safeStart; i--) {
        if (!entries[i].isEmpty) {
          lastFilled = i;
          break;
        }
      }
      endIndex = lastFilled;
    }

    if (endIndex < safeStart) {
      return { slice: [], endIndex: -1, filledCount: 0, skipCount: 0 };
    }

    const slice = entries.slice(safeStart, endIndex + 1);
    const filledCount = slice.filter((x) => !x.isEmpty).length;
    const skipCount = slice.length - filledCount;
    return { slice, endIndex, filledCount, skipCount };
  }

  // =========================================================================
  // 3. 모드 1: Windows 내장 PowerShell 일회용 반자동 입력 스크립트(.bat) 생성
  // =========================================================================
  function buildBatchScriptContent(meta, slice, options) {
    const normMode = options.normMode || 'subject';
    const tabCount = Math.max(1, Math.min(5, Number(options.tabCount) || getDefaultTabCountForMode(normMode)));
    const delayMs = Math.max(150, Math.min(1500, Number(options.delayMs) || 400));
    const countdownSec = Math.max(3, Math.min(15, Number(options.countdownSec) || 5));
    const overwriteCell = Boolean(options.overwriteCell);
    const modeLabel = normMode === 'creative'
      ? '창의적 체험활동'
      : normMode === 'behavior'
        ? '행동특성·종합의견'
        : '교과 수행평가';
    const targetCellLabel = (normMode === 'creative' || normMode === 'behavior')
      ? '특기사항(또는 행동특성)'
      : '평가결과';

    const payloadObj = {
      title: `${meta.grade || ''}학년 ${meta.classNo || 1}반 ${getModeDisplayShortName(meta, normMode)}`.trim(),
      modeLabel,
      targetCellLabel,
      tabCount,
      delayMs,
      countdownSec,
      overwriteCell,
      items: slice.map((item) => ({
        no: String(item.no),
        name: item.name,
        text: item.text
      }))
    };

    // 순수 ASCII Base64로 내장하여 Windows CP949/UTF-8 충돌 및 특수문자 이스케이프 오류 원천 차단
    const payloadB64 = utf8ToBase64(JSON.stringify(payloadObj));

    const psLines = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      `$b64 = '${payloadB64}'`,
      '$json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b64))',
      '$cfg = $json | ConvertFrom-Json',
      '$items = @($cfg.items)',
      '$tabCount = [int]$cfg.tabCount',
      '$delayMs = [int]$cfg.delayMs',
      '$countdownSec = [int]$cfg.countdownSec',
      '$overwriteCell = [bool]$cfg.overwriteCell',
      '$pasteWait = [Math]::Max(130, [int]($delayMs * 0.5))',
      '$rowWait = [Math]::Max(90, [int]($delayMs * 0.5))',
      '',
      'function Set-ClipboardSafe([string]$val) {',
      '  for ($r = 0; $r -lt 4; $r++) {',
      '    try {',
      '      [System.Windows.Forms.Clipboard]::SetText($val)',
      '      return $true',
      '    } catch {',
      '      Start-Sleep -Milliseconds 45',
      '    }',
      '  }',
      '  return $false',
      '}',
      '',
      'Clear-Host',
      'Write-Host "========================================================" -ForegroundColor Cyan',
      'Write-Host ("  나이스(NEIS) 반자동 입력 도우미 [" + $cfg.modeLabel + "]") -ForegroundColor Yellow',
      'Write-Host ("  대상: " + $cfg.title + " (총 " + $items.Count + "명 / Tab " + $tabCount + "회 이동)") -ForegroundColor White',
      'Write-Host "========================================================" -ForegroundColor Cyan',
      'Write-Host ""',
      'if ($items.Count -eq 0) {',
      '  Write-Host "입력할 평가문이 없습니다." -ForegroundColor Red',
      '  Read-Host "종료하려면 Enter 키를 누르세요"',
      '  exit',
      '}',
      '$first = $items[0]',
      '$last = $items[$items.Count - 1]',
      'Write-Host ("  시작 학생: " + $first.no + "번 " + $first.name) -ForegroundColor Green',
      'Write-Host ("  종료 학생: " + $last.no + "번 " + $last.name) -ForegroundColor Green',
      'Write-Host ("  방식: 순수 Ctrl+V + Tab " + $tabCount + "회" + $(if ($overwriteCell) { " (기존 글 지우고 덮어쓰기 ON)" } else { " (빈 칸 입력 기본)" })) -ForegroundColor Gray',
      'Write-Host "  비상 정지: 언제든 Ctrl+C 또는 이 창 닫기" -ForegroundColor DarkYellow',
      'Write-Host ""',
      'Write-Host ("지금 나이스 창으로 이동해 [" + $first.no + "번 " + $first.name + "] " + $cfg.targetCellLabel + " 칸을 마우스로 클릭하세요!") -ForegroundColor Yellow',
      'Write-Host ""',
      '',
      'for ($sec = $countdownSec; $sec -ge 1; $sec--) {',
      '  Write-Host ("  " + $sec + "초 후 입력을 시작합니다...") -ForegroundColor Cyan',
      '  Start-Sleep -Seconds 1',
      '}',
      '',
      'Write-Host ""',
      'Write-Host ">>> 반자동 입력을 시작합니다. 완료될 때까지 마우스·키보드 조작을 잠시 멈춰 주세요." -ForegroundColor Green',
      '$filledCnt = 0',
      '$skipCnt = 0',
      '',
      'for ($i = 0; $i -lt $items.Count; $i++) {',
      '  $row = $items[$i]',
      '  $txt = ""',
      '  if ($null -ne $row.text) { $txt = [string]$row.text }',
      '  $label = "[" + ($i + 1) + "/" + $items.Count + "] " + $row.no + "번 " + $row.name',
      '',
      '  if ($txt.Trim().Length -gt 0) {',
      '    $copied = Set-ClipboardSafe $txt',
      '    Start-Sleep -Milliseconds 60',
      '    if ($overwriteCell) {',
      '      [System.Windows.Forms.SendKeys]::SendWait("{END}")',
      '      Start-Sleep -Milliseconds 35',
      '      [System.Windows.Forms.SendKeys]::SendWait("+{HOME}")',
      '      Start-Sleep -Milliseconds 35',
      '      [System.Windows.Forms.SendKeys]::SendWait("{BACKSPACE}")',
      '      Start-Sleep -Milliseconds 45',
      '    }',
      '    if ($copied) {',
      '      [System.Windows.Forms.SendKeys]::SendWait("^v")',
      '      $filledCnt++',
      '      Write-Host ("  OK   " + $label + " (" + $txt.Length + "자)") -ForegroundColor White',
      '    } else {',
      '      Write-Host ("  FAIL " + $label + " (클립보드 접근 지연)") -ForegroundColor Red',
      '    }',
      '    Start-Sleep -Milliseconds $pasteWait',
      '  } else {',
      '    $skipCnt++',
      '    Write-Host ("  SKIP " + $label + " (빈 평가문 - 칸 비워 두고 이동)") -ForegroundColor DarkGray',
      '    Start-Sleep -Milliseconds 70',
      '  }',
      '',
      '  if ($i -lt ($items.Count - 1)) {',
      '    for ($t = 0; $t -lt $tabCount; $t++) {',
      '      [System.Windows.Forms.SendKeys]::SendWait("{TAB}")',
      '      Start-Sleep -Milliseconds 55',
      '    }',
      '    Start-Sleep -Milliseconds $rowWait',
      '  }',
      '}',
      '',
      'try { [System.Windows.Forms.Clipboard]::Clear() } catch {}',
      'Write-Host ""',
      'Write-Host "========================================================" -ForegroundColor Green',
      'Write-Host ("  완료! 입력 " + $filledCnt + "명 / 빈 칸 건너뜀 " + $skipCnt + "명") -ForegroundColor Green',
      'Write-Host "  클립보드를 안전하게 비웠습니다." -ForegroundColor Gray',
      'Write-Host "  나이스 화면에서 내용을 확인한 뒤 직접 [저장] 버튼을 눌러 주세요." -ForegroundColor Yellow',
      'Write-Host "========================================================" -ForegroundColor Green',
      'Write-Host ""',
      'Read-Host "종료하려면 Enter 키를 누르세요"'
    ];

    // .bat 헤더는 순수 ASCII로 구성 (SELF_BAT 환경변수로 한글 경로 100% 보존 + cmd 8191자 제한 우회)
    const batHeader = [
      '@echo off',
      'setlocal',
      'set "SELF_BAT=%~f0"',
      'chcp 65001 >nul',
      'title NEIS Semi-Auto Input Helper',
      'powershell -STA -NoProfile -ExecutionPolicy Bypass -Command "$raw=[IO.File]::ReadAllText($env:SELF_BAT,[Text.Encoding]::UTF8); $m=\'###\'+\'PS_BEGIN\'+\'###\'; $idx=$raw.IndexOf($m); if($idx -ge 0){ Invoke-Expression $raw.Substring($idx+$m.Length) }"',
      'endlocal',
      'exit /b',
      '###PS_BEGIN###'
    ];

    // Windows 배치파일은 반드시 CRLF(\r\n) 줄바꿈 사용, UTF-8 무BOM으로 저장
    return batHeader.concat(psLines).join('\r\n') + '\r\n';
  }

  function downloadBatchScript(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return false;

    const normMode = resolveWorkspaceMode(ctx);
    if (helperState.lastAutoMode !== normMode) {
      helperState.tabCount = getDefaultTabCountForMode(normMode);
      helperState.lastAutoMode = normMode;
    }

    const entries = collectStudentEntries(ctx);
    const { slice, filledCount, skipCount } = computeActiveSlice(
      entries,
      helperState.startIndex,
      helperState.stopAtLastFilled
    );

    if (!slice.length || filledCount === 0) {
      notify(ctx, '입력할 평가문이 없습니다. 먼저 탭 2에서 평가문을 생성하거나 입력해 주세요.', 'warn');
      return false;
    }

    const m = ctx.state.ws.meta || {};
    const speedCfg = SPEED_PRESETS[helperState.speedKey] || SPEED_PRESETS.normal;
    const batText = buildBatchScriptContent(m, slice, {
      normMode,
      tabCount: helperState.tabCount,
      delayMs: speedCfg.delayMs,
      countdownSec: helperState.countdownSec,
      overwriteCell: helperState.overwriteCell
    });

    try {
      const blob = new Blob([batText], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeTitle = getModeDisplayShortName(m, normMode).replace(/[\\/?*:"<>|]/g, '_');
      const fname = `나이스반자동_${m.grade || ''}학년_${safeTitle}.bat`;
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);

      const skipHint = skipCount > 0 ? ` · 빈 칸 ${skipCount}명 자동 건너뜀` : '';
      const targetHint = (normMode === 'creative' || normMode === 'behavior') ? '특기사항 칸' : '평가결과 칸';
      notify(
        ctx,
        `🚀 '${fname}' 다운로드 완료! (Tab ${helperState.tabCount}회 · 입력 ${filledCount}명${skipHint} · 실행 후 ${helperState.countdownSec}초 안에 나이스 첫 ${targetHint} 클릭)`,
        'success'
      );
      return true;
    } catch (err) {
      notify(ctx, `파일 생성 중 오류: ${(err && err.message) || err}`, 'error');
      return false;
    }
  }

  // =========================================================================
  // 4. 모드 2: 항상 위 순차 복사 미니창 (Document PiP + 팝업 자동 폴백)
  // =========================================================================
  function buildMiniPipMarkup(titleText) {
    return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>나이스 순차 복사 도우미</title>
  <style>
    * { box-sizing: border-box; font-family: 'Malgun Gothic', -apple-system, BlinkMacSystemFont, sans-serif; }
    body { margin: 0; padding: 12px; background: #f8fafc; color: #0f172a; font-size: 12px; }
    .card { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 12px; box-shadow: 0 4px 12px rgba(15,23,42,0.06); }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 8px; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; background: #eef2ff; color: #3730a3; font-weight: 800; font-size: 11px; }
    .sub { color: #64748b; font-size: 10px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
    .student-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .student-name { font-size: 15px; font-weight: 900; color: #1e1b4b; }
    .jump-sel { border: 1px solid #cbd5e1; border-radius: 8px; padding: 3px 6px; font-size: 11px; font-weight: 700; background: #fff; max-width: 135px; }
    .preview { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 9px; min-height: 76px; max-height: 110px; overflow-y: auto; line-height: 1.48; color: #1e293b; word-break: keep-all; margin-bottom: 8px; }
    .preview.empty { color: #94a3b8; font-style: italic; display: flex; align-items: center; justify-content: center; text-align: center; }
    .meta { display: flex; justify-content: space-between; font-size: 10px; color: #64748b; font-weight: 700; margin-bottom: 10px; }
    .btn-primary { width: 100%; border: none; border-radius: 10px; padding: 10px 12px; background: #4f46e5; color: #fff; font-weight: 900; font-size: 13px; cursor: pointer; }
    .btn-primary:hover { background: #4338ca; }
    .btn-primary.skip { background: #64748b; }
    .btn-row { display: flex; gap: 6px; margin-top: 7px; }
    .btn-sub { flex: 1; border: 1px solid #cbd5e1; border-radius: 9px; padding: 6px 8px; background: #fff; color: #334155; font-weight: 800; font-size: 11px; cursor: pointer; }
    .btn-sub:hover { background: #f1f5f9; }
    .btn-sub:disabled { opacity: 0.4; cursor: default; }
    .status { margin-top: 8px; min-height: 16px; text-align: center; font-size: 11px; font-weight: 800; color: #059669; }
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <span id="pipPosBadge" class="badge">1 / 1</span>
      <span class="sub" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</span>
    </div>
    <div class="student-row">
      <div id="pipStudentName" class="student-name">-</div>
      <select id="pipJumpSelect" class="jump-sel" title="학생 바로 이동"></select>
    </div>
    <div id="pipPreviewBox" class="preview"></div>
    <div class="meta">
      <span id="pipLenInfo">0자 · 0B</span>
      <span>Space/Enter: 복사+다음</span>
    </div>
    <button type="button" id="pipCopyNextBtn" class="btn-primary">📋 복사하고 다음 학생으로</button>
    <div class="btn-row">
      <button type="button" id="pipPrevBtn" class="btn-sub">◀ 이전</button>
      <button type="button" id="pipCopyOnlyBtn" class="btn-sub">📄 현재만 복사</button>
      <button type="button" id="pipNextBtn" class="btn-sub">다음 ▶</button>
    </div>
    <div id="pipStatusMsg" class="status"></div>
  </div>
</body>
</html>`;
  }

  async function openPipWindow(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return false;

    const normMode = resolveWorkspaceMode(ctx);
    const defaultTabs = getDefaultTabCountForMode(normMode);
    const entries = collectStudentEntries(ctx);
    const { slice, filledCount } = computeActiveSlice(
      entries,
      helperState.startIndex,
      helperState.stopAtLastFilled
    );
    const list = slice.length ? slice : entries;

    if (!list.length || filledCount === 0) {
      notify(ctx, '복사할 평가문이 없습니다. 먼저 탭 2에서 평가문을 생성해 주세요.', 'warn');
      return false;
    }

    // 기존 미니창이 열려 있으면 정리 후 새로 열기
    try {
      if (helperState.activePipWindow && !helperState.activePipWindow.closed) {
        helperState.activePipWindow.close();
      }
    } catch (_) {}

    const m = ctx.state.ws.meta || {};
    const titleText = `${m.grade || ''}학년 ${m.classNo || 1}반 · ${getModeDisplayShortName(m, normMode)}`;
    let miniWin = null;
    let isDocPip = false;

    try {
      if (global.documentPictureInPicture && typeof global.documentPictureInPicture.requestWindow === 'function') {
        miniWin = await global.documentPictureInPicture.requestWindow({ width: 360, height: 345 });
        isDocPip = true;
      }
    } catch (_) {
      miniWin = null;
    }

    if (!miniWin) {
      miniWin = global.open('', 'neisSeqCopyMiniWin', 'width=370,height=370,resizable=yes,scrollbars=no');
      if (!miniWin) {
        notify(ctx, '팝업이 차단되었습니다. 브라우저 주소창 우측에서 팝업을 허용해 주세요.', 'warn');
        return false;
      }
    }

    helperState.activePipWindow = miniWin;
    const doc = miniWin.document;
    doc.open();
    doc.write(buildMiniPipMarkup(titleText));
    doc.close();

    let curIdx = 0;
    const posBadge = doc.getElementById('pipPosBadge');
    const nameEl = doc.getElementById('pipStudentName');
    const jumpSel = doc.getElementById('pipJumpSelect');
    const previewEl = doc.getElementById('pipPreviewBox');
    const lenEl = doc.getElementById('pipLenInfo');
    const copyNextBtn = doc.getElementById('pipCopyNextBtn');
    const copyOnlyBtn = doc.getElementById('pipCopyOnlyBtn');
    const prevBtn = doc.getElementById('pipPrevBtn');
    const nextBtn = doc.getElementById('pipNextBtn');
    const statusEl = doc.getElementById('pipStatusMsg');

    if (jumpSel) {
      jumpSel.innerHTML = list.map((it, idx) =>
        `<option value="${idx}">${escapeHtml(it.no)}번 ${escapeHtml(it.name)}${it.isEmpty ? ' (빈칸)' : ''}</option>`
      ).join('');
    }

    const renderMini = (statusText = '') => {
      const item = list[curIdx];
      if (!item) return;
      if (posBadge) posBadge.textContent = `${curIdx + 1} / ${list.length}`;
      if (nameEl) nameEl.textContent = `${item.no}번 ${item.name}`;
      if (jumpSel) jumpSel.value = String(curIdx);

      if (previewEl) {
        if (item.isEmpty) {
          previewEl.className = 'preview empty';
          previewEl.textContent = `(평가문 없음 · 도움반/미실시 — 나이스에서 Tab ${defaultTabs}회로 건너뛰세요)`;
        } else {
          previewEl.className = 'preview';
          previewEl.textContent = item.text;
        }
      }

      if (lenEl) lenEl.textContent = `${item.chars}자 · ${item.bytes}B`;
      if (prevBtn) prevBtn.disabled = curIdx <= 0;
      if (nextBtn) nextBtn.disabled = curIdx >= list.length - 1;
      if (copyOnlyBtn) copyOnlyBtn.disabled = item.isEmpty;

      if (copyNextBtn) {
        const isLast = curIdx >= list.length - 1;
        if (item.isEmpty) {
          copyNextBtn.className = 'btn-primary skip';
          copyNextBtn.textContent = isLast ? '⏭ 빈 칸 (마지막 학생)' : '⏭ 빈 칸 건너뛰고 다음 학생으로';
        } else {
          copyNextBtn.className = 'btn-primary';
          copyNextBtn.textContent = isLast ? '📋 마지막 학생 복사 완료' : '📋 복사하고 다음 학생으로';
        }
      }

      if (statusEl && statusText) {
        statusEl.textContent = statusText;
      }
    };

    const doCopyCurrent = (advanceAfter) => {
      const item = list[curIdx];
      if (!item) return;
      let msg = '';
      if (!item.isEmpty) {
        copyTextInDocument(doc, item.text);
        msg = `✓ ${item.no}번 ${item.name} 복사됨 → 나이스에서 Ctrl+V`;
      } else {
        msg = `⏭ ${item.no}번 ${item.name} 빈 칸 건너뜀`;
      }

      if (advanceAfter && curIdx < list.length - 1) {
        curIdx += 1;
      } else if (advanceAfter && curIdx === list.length - 1) {
        msg = `🎉 ${item.no}번 ${item.name} 복사 완료! (마지막 학생)`;
      }
      renderMini(msg);
    };

    if (copyNextBtn) copyNextBtn.addEventListener('click', () => doCopyCurrent(true));
    if (copyOnlyBtn) copyOnlyBtn.addEventListener('click', () => doCopyCurrent(false));
    if (prevBtn) prevBtn.addEventListener('click', () => { if (curIdx > 0) { curIdx--; renderMini(''); } });
    if (nextBtn) nextBtn.addEventListener('click', () => { if (curIdx < list.length - 1) { curIdx++; renderMini(''); } });
    if (jumpSel) {
      jumpSel.addEventListener('change', (e) => {
        curIdx = Math.max(0, Math.min(list.length - 1, Number(e.target.value) || 0));
        renderMini('');
      });
    }

    doc.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'SELECT') return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        doCopyCurrent(true);
      } else if (e.key === 'ArrowLeft' && curIdx > 0) {
        e.preventDefault();
        curIdx--;
        renderMini('');
      } else if (e.key === 'ArrowRight' && curIdx < list.length - 1) {
        e.preventDefault();
        curIdx++;
        renderMini('');
      }
    });

    renderMini(isDocPip ? '항상 위 미니창 준비 완료' : '미니 팝업창 준비 완료');
    notify(
      ctx,
      isDocPip
        ? '🪟 항상 위 순차 복사 미니창(PiP)을 열었습니다. 나이스 옆에 두고 클릭해 보세요.'
        : '🪟 순차 복사 미니창을 열었습니다. 나이스 창 옆에 나란히 배치해 사용해 보세요.',
      'success'
    );
    return true;
  }

  // =========================================================================
  // 5. 모드 3: 전체 줄바꿈 일괄 복사 (기존 기능 유지)
  // =========================================================================
  function copyAllLines(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return false;

    const entries = collectStudentEntries(ctx);
    if (!entries.length) {
      notify(ctx, '복사할 학생 행이 없습니다.', 'warn');
      return false;
    }

    // 빈 평가문 학생도 빈 줄 그대로 유지하여 엑셀·한글 표 붙여넣기 시 행 밀림 방지
    const out = entries.map((e) => e.text).join('\n');
    copyTextInDocument(document, out);
    const filled = entries.filter((e) => !e.isEmpty).length;
    notify(ctx, `📋 전체 ${entries.length}줄(작성 ${filled}명 · 빈 줄 포함)을 클립보드에 복사했습니다.`, 'success');
    return true;
  }

  // =========================================================================
  // 6. 나이스 입력 도우미 모달 HTML 마운트 & 실시간 요약 갱신
  // =========================================================================
  function buildModalHtml() {
    return `
  <div id="neisHelperModal" class="hidden fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
    <div class="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-xs">
      <!-- 헤더 -->
      <div class="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-white">
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">📋 나이스(NEIS) 입력 도우미</span>
            <span id="neisSummaryBadges" class="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-bold"></span>
          </div>
          <h2 class="text-base font-extrabold text-slate-900">반자동 일괄 입력 · 항상 위 순차 복사 · 전체 복사</h2>
        </div>
        <button type="button" id="closeNeisHelperModalBtn" class="px-2.5 py-1.5 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 font-extrabold">✕</button>
      </div>

      <!-- 본문 -->
      <div class="p-5 overflow-y-auto space-y-4 flex-1">
        <!-- 공통 범위 설정 (시작 학생 & 마지막 평가 학생 자동 중단) -->
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <label class="font-extrabold text-slate-700">시작 학생:</label>
            <select id="neisStartStudentSelect" class="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-white font-bold text-slate-800 min-w-[155px]"></select>
            <span id="neisRangeSummaryText" class="text-[11px] font-extrabold text-indigo-700"></span>
          </div>
          <label class="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
            <input type="checkbox" id="neisStopAtLastFilledChk" checked class="accent-indigo-600" />
            <span>마지막 평가 학생까지만 입력</span>
          </label>
        </div>

        <!-- 모드 1: 반자동 입력 도우미 (.bat) -->
        <section class="p-4 rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-extrabold">추천 ⭐</span>
                <h3 class="text-sm font-extrabold text-slate-900">1. 반자동 입력 도우미 (.bat 내려받기 · 설치 없음)</h3>
                <span id="neisTabAutoHintBadge" class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">📘 교과 수행평가 · Tab 3회 자동 설정</span>
              </div>
              <p id="neisBatModeDesc" class="text-[11px] text-slate-600 mt-1">
                실행 후 첫 학생 칸만 마우스로 클릭하면 <strong>순수 Ctrl+V → Tab×3</strong>으로 마지막 평가 학생까지 자동 입력합니다. (도움반·미실시 빈 칸은 자동 건너뜀)
              </p>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div class="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <label class="block text-[10px] font-bold text-slate-500 mb-1">다음 학생 이동 Tab 횟수</label>
              <select id="neisTabCountSelect" class="w-full font-extrabold text-slate-800 bg-white focus:outline-none">
                <option value="1">Tab 1회</option>
                <option value="2">Tab 2회 (창체·행발 특기사항 기본)</option>
                <option value="3" selected>Tab 3회 (교과 임의입력 기본)</option>
                <option value="4">Tab 4회</option>
                <option value="5">Tab 5회</option>
              </select>
            </div>
            <div class="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <label class="block text-[10px] font-bold text-slate-500 mb-1">입력 속도 (학생당 간격)</label>
              <select id="neisSpeedSelect" class="w-full font-extrabold text-slate-800 bg-white focus:outline-none">
                <option value="fast">빠름 (250ms)</option>
                <option value="normal" selected>보통 (400ms · 권장)</option>
                <option value="slow">느림 (650ms · 안정)</option>
              </select>
            </div>
            <div class="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <label class="block text-[10px] font-bold text-slate-500 mb-1">시작 전 클릭 대기 시간</label>
              <select id="neisCountdownSelect" class="w-full font-extrabold text-slate-800 bg-white focus:outline-none">
                <option value="3">3초 대기</option>
                <option value="5" selected>5초 대기 (권장)</option>
                <option value="7">7초 대기</option>
                <option value="10">10초 대기</option>
              </select>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label class="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer" title="Ctrl+A 대신 입력칸 전용 End→Shift+Home→Backspace로 기존 글만 지웁니다">
              <input type="checkbox" id="neisOverwriteChk" class="accent-indigo-600" />
              <span>기존 글이 있는 칸 덮어쓰기 (기본 OFF · Ctrl+A 미사용)</span>
            </label>
            <button type="button" id="neisDownloadBatBtn" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm whitespace-nowrap">⬇️ 반자동 입력 도우미 (.bat) 다운로드</button>
          </div>

          <div class="p-2.5 rounded-xl bg-white/90 border border-indigo-100 text-[11px] text-slate-600 leading-relaxed space-y-0.5">
            <div id="neisBatStepGuide"><strong>사용 순서:</strong> ① 내려받은 <code>.bat</code> 실행 → ② 5초 안에 나이스에서 <strong>임의입력</strong> 선택 후 <strong>시작 학생 평가결과 칸 클릭</strong> → ③ 완료 후 나이스에서 직접 <strong>[저장]</strong> 클릭</div>
            <div class="text-[10px] text-slate-500">※ Windows 파란 경고창(SmartScreen)이 뜨면 <strong>[추가 정보] → [실행]</strong>을 눌러 주세요. 진행 중 <strong>Ctrl+C</strong>로 언제든 즉시 중단됩니다.</div>
          </div>
        </section>

        <!-- 모드 2 & 모드 3 (2열 카드) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <section class="p-4 rounded-2xl border border-slate-200 bg-white flex flex-col justify-between gap-3">
            <div class="space-y-1">
              <h3 class="text-sm font-extrabold text-slate-900">2. 🪟 항상 위 순차 복사 미니창</h3>
              <p class="text-[11px] text-slate-500 leading-relaxed">
                학교 PC 보안으로 <code>.bat</code> 실행이 막혀 있거나 몇 명만 수정할 때 사용하세요. 나이스 옆에 작은 창을 띄워 버튼 한 번으로 학생별 순차 복사가 가능합니다.
              </p>
            </div>
            <button type="button" id="neisOpenPipBtn" class="w-full px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold shadow-sm">🪟 순차 복사 미니창 열기</button>
          </section>

          <section class="p-4 rounded-2xl border border-slate-200 bg-white flex flex-col justify-between gap-3">
            <div class="space-y-1">
              <h3 class="text-sm font-extrabold text-slate-900">3. 📄 전체 줄바꿈 일괄 복사</h3>
              <p class="text-[11px] text-slate-500 leading-relaxed">
                모든 학생 평가문을 줄바꿈(<code>\n</code>)으로 묶어 한 번에 복사합니다. 빈 평가문은 빈 줄로 유지되어 엑셀·구글시트·한글 표에 행이 밀리지 않습니다.
              </p>
            </div>
            <button type="button" id="neisCopyAllLinesBtn" class="w-full px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold">📋 전체 줄바꿈 복사 (기존)</button>
          </section>
        </div>
      </div>

      <!-- 푸터 -->
      <div class="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>🛡️ 나이스 [저장] 버튼은 자동 클릭하지 않으며, 입력 완료 후 클립보드는 자동 정리됩니다.</span>
        <button type="button" id="doneNeisHelperModalBtn" class="px-3.5 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold">닫기</button>
      </div>
    </div>
  </div>`;
  }

  function refreshModeSpecificHints(normMode) {
    const isCreativeOrBehavior = normMode === 'creative' || normMode === 'behavior';
    const tabCnt = helperState.tabCount;
    const badgeEl = $('neisTabAutoHintBadge');
    const descEl = $('neisBatModeDesc');
    const guideEl = $('neisBatStepGuide');

    if (badgeEl) {
      if (normMode === 'creative') {
        badgeEl.className = 'px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold';
        badgeEl.textContent = `🌱 창체 모드 · Tab ${tabCnt}회 자동 설정`;
      } else if (normMode === 'behavior') {
        badgeEl.className = 'px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold';
        badgeEl.textContent = `💛 행발 모드 · Tab ${tabCnt}회 자동 설정`;
      } else {
        badgeEl.className = 'px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-extrabold';
        badgeEl.textContent = `📘 교과 수행평가 · Tab ${tabCnt}회 자동 설정`;
      }
    }

    if (descEl) {
      const cellName = isCreativeOrBehavior ? '특기사항' : '평가결과';
      descEl.innerHTML = `실행 후 첫 학생 <strong>${cellName}</strong> 칸만 마우스로 클릭하면 <strong>순수 Ctrl+V → Tab×${tabCnt}</strong>으로 마지막 평가 학생까지 자동 입력합니다. (도움반·미실시 빈 칸은 자동 건너뜀)`;
    }

    if (guideEl) {
      if (isCreativeOrBehavior) {
        guideEl.innerHTML = `<strong>사용 순서:</strong> ① 내려받은 <code>.bat</code> 실행 → ② 5초 안에 나이스 창체·행발 화면에서 <strong>시작 학생 특기사항 칸 클릭</strong> → ③ 완료 후 나이스에서 직접 <strong>[저장]</strong> 클릭`;
      } else {
        guideEl.innerHTML = `<strong>사용 순서:</strong> ① 내려받은 <code>.bat</code> 실행 → ② 5초 안에 나이스에서 <strong>임의입력</strong> 선택 후 <strong>시작 학생 평가결과 칸 클릭</strong> → ③ 완료 후 나이스에서 직접 <strong>[저장]</strong> 클릭`;
      }
    }
  }

  function refreshModalSummary(ctx) {
    const entries = collectStudentEntries(ctx);
    const total = entries.length;
    const totalFilled = entries.filter((e) => !e.isEmpty).length;
    const totalEmpty = total - totalFilled;
    const failEntries = entries.filter((e) => e.hasFail);
    const overByteEntries = entries.filter((e) => e.overBytes);

    const badgesEl = $('neisSummaryBadges');
    if (badgesEl) {
      const failTip = escapeHtml(failEntries.map((e) => `${e.no}번 ${e.name}`).join(', '));
      const byteTip = escapeHtml(overByteEntries.map((e) => `${e.no}번 ${e.name}(${e.bytes}B)`).join(', '));
      const failBadgeHtml = failEntries.length > 0
        ? `<span title="위반 학생: ${failTip}" class="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-rose-800 font-extrabold">❌ 위반 ${failEntries.length}명</span>`
        : '';
      const byteBadgeHtml = overByteEntries.length > 0
        ? `<span title="1,500B 초과 학생: ${byteTip}" class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 font-extrabold">⚠️ 1,500B 초과 ${overByteEntries.length}명</span>`
        : '';

      badgesEl.innerHTML = `
        <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">전체 ${total}명</span>
        <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">작성 ${totalFilled}명</span>
        ${totalEmpty > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">빈 칸 ${totalEmpty}명</span>` : ''}
        ${failBadgeHtml}
        ${byteBadgeHtml}
      `;
    }

    const startSel = $('neisStartStudentSelect');
    if (startSel) {
      const prevIdx = Math.max(0, Math.min(Math.max(0, total - 1), helperState.startIndex));
      helperState.startIndex = prevIdx;
      startSel.innerHTML = entries.length
        ? entries.map((e, i) =>
            `<option value="${i}" ${i === prevIdx ? 'selected' : ''}>${escapeHtml(e.no)}번 ${escapeHtml(e.name)}${e.isEmpty ? ' (빈 칸)' : ''}</option>`
          ).join('')
        : '<option value="0">학생 없음</option>';
    }

    const { slice, filledCount, skipCount } = computeActiveSlice(
      entries,
      helperState.startIndex,
      helperState.stopAtLastFilled
    );
    const rangeEl = $('neisRangeSummaryText');
    if (rangeEl) {
      if (!slice.length || filledCount === 0) {
        rangeEl.textContent = '입력 가능한 평가문이 없습니다.';
        rangeEl.className = 'text-[11px] font-extrabold text-rose-600';
      } else {
        const first = slice[0];
        const last = slice[slice.length - 1];
        const skipTxt = skipCount > 0 ? ` · 중간 빈 칸 ${skipCount}명 건너뜀` : '';
        rangeEl.textContent = `${first.no}번 ${first.name} ~ ${last.no}번 ${last.name} (입력 ${filledCount}명${skipTxt})`;
        rangeEl.className = 'text-[11px] font-extrabold text-indigo-700';
      }
    }

    const batBtn = $('neisDownloadBatBtn');
    const pipBtn = $('neisOpenPipBtn');
    const disabled = !slice.length || filledCount === 0;
    if (batBtn) batBtn.disabled = disabled;
    if (pipBtn) pipBtn.disabled = disabled;
  }

  function mount(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    if ($('neisHelperModal')) return;
    const host = $('frameModalsMount') || document.body;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildModalHtml().trim();
    if (wrapper.firstElementChild) {
      host.appendChild(wrapper.firstElementChild);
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

    on('closeNeisHelperModalBtn', 'click', close);
    on('doneNeisHelperModalBtn', 'click', close);

    on('neisStartStudentSelect', 'change', (e) => {
      helperState.startIndex = Math.max(0, Number(e.target.value) || 0);
      refreshModalSummary(resolveCtx());
    });

    on('neisStopAtLastFilledChk', 'change', (e) => {
      helperState.stopAtLastFilled = Boolean(e.target.checked);
      refreshModalSummary(resolveCtx());
    });

    on('neisTabCountSelect', 'change', (e) => {
      helperState.tabCount = Math.max(1, Math.min(5, Number(e.target.value) || 3));
      refreshModeSpecificHints(resolveWorkspaceMode(resolveCtx()));
    });

    on('neisSpeedSelect', 'change', (e) => {
      const val = e.target.value;
      helperState.speedKey = SPEED_PRESETS[val] ? val : 'normal';
    });

    on('neisCountdownSelect', 'change', (e) => {
      helperState.countdownSec = Math.max(3, Math.min(15, Number(e.target.value) || 5));
    });

    on('neisOverwriteChk', 'change', (e) => {
      helperState.overwriteCell = Boolean(e.target.checked);
    });

    on('neisDownloadBatBtn', 'click', () => downloadBatchScript(resolveCtx()));
    on('neisOpenPipBtn', 'click', () => openPipWindow(resolveCtx()));
    on('neisCopyAllLinesBtn', 'click', () => copyAllLines(resolveCtx()));
  }

  function open(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx) return;
    bindEvents(ctxOrGetter);

    if (typeof ctx.revalidateAllTab2Rows === 'function') {
      ctx.revalidateAllTab2Rows(true);
    }

    const normMode = resolveWorkspaceMode(ctx);
    helperState.tabCount = getDefaultTabCountForMode(normMode);
    helperState.lastAutoMode = normMode;
    helperState.startIndex = 0;

    if ($('neisTabCountSelect')) $('neisTabCountSelect').value = String(helperState.tabCount);
    if ($('neisSpeedSelect')) $('neisSpeedSelect').value = helperState.speedKey;
    if ($('neisCountdownSelect')) $('neisCountdownSelect').value = String(helperState.countdownSec);
    if ($('neisStopAtLastFilledChk')) $('neisStopAtLastFilledChk').checked = Boolean(helperState.stopAtLastFilled);
    if ($('neisOverwriteChk')) $('neisOverwriteChk').checked = Boolean(helperState.overwriteCell);

    refreshModeSpecificHints(normMode);
    refreshModalSummary(ctx);
    if ($('neisHelperModal')) $('neisHelperModal').classList.remove('hidden');
  }

  function close() {
    if ($('neisHelperModal')) $('neisHelperModal').classList.add('hidden');
  }

  global.NeisHelper = {
    mount,
    bindEvents,
    open,
    close,
    downloadBatchScript,
    openPipWindow,
    copyAllLines
  };
})(window);
