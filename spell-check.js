(function (global) {
  'use strict';

  const IGNORE_STORAGE_KEY = 'ELEM_ASSESS_PROOFREAD_IGNORE_V1';

  const CATEGORY_META = Object.freeze({
    typo:      { label: '오탈자·철자',    cls: 'bg-rose-100 text-rose-800 border-rose-200' },
    spacing:   { label: '띄어쓰기',       cls: 'bg-sky-100 text-sky-800 border-sky-200' },
    punct:     { label: '문장 부호·쉼표', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
    grammar:   { label: '조사·어미 호응', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
    structure: { label: '중복·문장 구성', cls: 'bg-teal-100 text-teal-800 border-teal-200' }
  });

  const LOCAL_TYPO_RULES = Object.freeze([
    ['역활', '역할', '한글 맞춤법 — 표준어는 ‘역할’임', 'required'],
    ['되요', '돼요', '한글 맞춤법 — ‘되어요’의 준말은 ‘돼요’로 적음', 'required'],
    ['않됨', '안 됨', '한글 맞춤법 — 부정 부사 ‘안’은 ‘아니’의 준말로 띄어 씀(‘않’은 ‘아니하’의 준말)', 'required'],
    ['않되', '안 되', '한글 맞춤법 — 부정 부사 ‘안’을 쓰고 뒤의 용언과 띄어 씀', 'required'],
    ['않돼', '안 돼', '한글 맞춤법 — 부정 부사 ‘안’을 쓰고 ‘돼’와 띄어 씀', 'required'],
    ['어떻해', '어떻게', '표준어 규정 — 비표준어임(문맥에 따라 ‘어떻게’ 또는 ‘어떡해’로 적음)', 'required'],
    ['몇일', '며칠', '한글 맞춤법 제27항 — 발음이 [며칠]이므로 ‘며칠’로 적음', 'required'],
    ['깨끗히', '깨끗이', '한글 맞춤법 제51항 — ‘-ㅅ’ 받침 뒤에는 ‘-이’로 적음', 'required'],
    ['일일히', '일일이', '한글 맞춤법 제51항 — ‘일일’ 뒤 부사형 접미사는 ‘-이’로 적음', 'required'],
    ['곰곰히', '곰곰이', '한글 맞춤법 제51항 — ‘곰곰이’가 표준어임', 'required'],
    ['번번히', '번번이', '한글 맞춤법 제51항 — ‘번번이’가 표준어임', 'required'],
    ['웬지', '왠지', '한글 맞춤법 — ‘왜인지’의 준말은 ‘왠지’로 적음', 'required'],
    ['희안하', '희한하', '표준어 규정 — ‘희한하다’가 표준어임', 'required'],
    ['어의없', '어이없', '표준어 규정 — ‘어이없다’가 표준어임', 'required'],
    ['어의 없', '어이없', '표준어 규정 — ‘어이없다’가 표준어임(붙여 씀)', 'required'],
    ['설레임', '설렘', '표준어 규정 — ‘설레다’의 명사형은 ‘설렘’임', 'required'],
    ['오랫만', '오랜만', '한글 맞춤법 — ‘오래간만’의 준말은 ‘오랜만’임', 'required'],
    ['왠만하', '웬만하', '한글 맞춤법 — ‘웬만하다’가 표준어임', 'required'],
    ['부딛히', '부딪히', '한글 맞춤법 — ‘부딪히다’가 표준어임', 'required'],
    ['부딛치', '부딪치', '한글 맞춤법 — ‘부딪치다’가 표준어임', 'required'],
    ['뒤쳐지', '뒤처지', '한글 맞춤법 — ‘뒤처지다’가 표준어임', 'required'],
    ['뒷쳐지', '뒤처지', '한글 맞춤법 — ‘뒤처지다’가 표준어임', 'required'],
    ['갑짜기', '갑자기', '표준어 규정 — ‘갑자기’가 표준어임', 'required'],
    ['흐믓하', '흐뭇하', '표준어 규정 — ‘흐뭇하다’가 표준어임', 'required'],
    ['안절부절 못', '안절부절못', '국립국어원 표준국어대사전 — ‘안절부절못하다’는 한 단어로 붙여 씀', 'required'],
    ['케릭터', '캐릭터', '외래어 표기법 — ‘캐릭터’로 적음', 'required'],
    ['컨텐츠', '콘텐츠', '외래어 표기법 — ‘콘텐츠’로 적음', 'required'],
    ['오랜지', '오렌지', '외래어 표기법 — ‘오렌지’로 적음', 'required'],
    ['헷깔리', '헷갈리', '표준어 규정 — ‘헷갈리다’가 표준어임', 'required'],
    ['문안하', '무난하', '문맥 확인 — ‘어른께 인사하다’의 뜻이 아니라면 ‘무난하-’가 맞음', 'optional'],
    ['바램', '바람', '문맥 확인 — ‘색이 바래다’의 뜻이 아니라 ‘희망’의 뜻이면 ‘바람’이 맞음', 'optional']
  ]);

  const WORD_ONLY_TYPO_RULES = Object.freeze([
    ['구지', '굳이', '한글 맞춤법 — 부사 ‘굳이’는 원형을 밝혀 적음', 'required'],
    ['금새', '금세', '한글 맞춤법 — ‘금시에’의 준말은 ‘금세’로 적음', 'required']
  ]);

  const DOUBLE_PASSIVE_MAP = Object.freeze([
    ['되어지는', '되는'],
    ['되어지고', '되고'],
    ['되어지며', '되며'],
    ['되어졌', '됐'],
    ['되어짐', '됨'],
    ['보여지는', '보이는'],
    ['보여지고', '보이고'],
    ['보여지며', '보이며'],
    ['보여짐', '보임'],
    ['잊혀지는', '잊히는'],
    ['불려지는', '불리는'],
    ['쓰여지는', '쓰이는'],
    ['쓰여지고', '쓰이고']
  ]);

  const ALLOWED_REPEAT_WORDS = new Set(['조금', '점점', '천천']);

  const COMPOUND_REPEAT_WORDS = new Set([
    '하나', '둘', '서로', '차례', '하루', '따로', '차근', '차곡',
    '구석', '고루', '사이', '조각', '가지', '군데', '마디', '두근',
    '조심', '소곤', '소근', '살금', '엉금', '반짝', '사뿐', '폴짝',
    '아장', '듬성', '띄엄', '꼬박', '다닥', '송글', '주렁', '구불',
    '구비', '무럭', '토닥', '쓰담', '부랴', '소복', '포근', '따끈',
    '조잘', '재잘', '수군', '웅성', '부분', '시간', '단계'
  ]);

  const REDUNDANT_WORD_PAIRS = Object.freeze([
    ['매우 아주', '매우', '의미가 겹치는 부사 중복 표현임'],
    ['아주 매우', '매우', '의미가 겹치는 부사 중복 표현임'],
    ['가장 제일', '가장', '의미가 겹치는 최상급 부사 중복 표현임'],
    ['제일 가장', '가장', '의미가 겹치는 최상급 부사 중복 표현임'],
    ['역전앞', '역전', '‘역전(驛前)’에 이미 ‘앞’의 뜻이 포함되어 있음'],
    ['과반수 이상', '과반수', '‘과반수’에 이미 ‘절반 이상’의 뜻이 포함되어 있음'],
    ['미리 예습', '예습', '‘예습’에 이미 ‘미리 공부함’의 뜻이 포함되어 있음'],
    ['다시 복습', '복습', '‘복습’에 이미 ‘다시 공부함’의 뜻이 포함되어 있음']
  ]);

  let issueUidSeq = 1;

  function escapeHtml(s) {
    if (global.WorkspaceCommon && typeof global.WorkspaceCommon.escapeHtml === 'function') {
      return global.WorkspaceCommon.escapeHtml(s);
    }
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

  function loadIgnoreSet() {
    try {
      const raw = localStorage.getItem(IGNORE_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return new Set();
      return new Set(arr.map((w) => String(w || '').trim()).filter(Boolean));
    } catch (_) {
      return new Set();
    }
  }

  function saveIgnoreSet(ignoreSet) {
    try {
      const list = ignoreSet instanceof Set ? Array.from(ignoreSet) : [];
      localStorage.setItem(IGNORE_STORAGE_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function normalizeIgnoreToken(raw) {
    return String(raw || '').replace(/^[.,!?'"‘’“”()\[\]\s]+|[.,!?'"‘’“”()\[\]\s]+$/g, '').trim();
  }

  function isIgnoredIssue(issue, ignoreSet) {
    if (!issue || !(ignoreSet instanceof Set) || !ignoreSet.size) return false;
    const rawOrig = String(issue.original || '').trim();
    const normOrig = normalizeIgnoreToken(rawOrig);
    if (!rawOrig && !normOrig) return false;
    if (ignoreSet.has(rawOrig) || ignoreSet.has(normOrig)) return true;
    for (const word of ignoreSet) {
      if (word.length >= 2 && (normOrig === word || rawOrig === word)) {
        return true;
      }
    }
    return false;
  }

  function rangesOverlap(a, b) {
    if (!a || !b || !Number.isInteger(a.start) || !Number.isInteger(b.start)) return false;
    if (a.start < 0 || b.start < 0) return false;
    return a.start < b.end && b.start < a.end;
  }

  function makeIssue(fields) {
    const f = fields || {};
    const severity = f.severity === 'optional' ? 'optional' : 'required';
    const patchable = f.patchable !== false;
    return {
      uid: f.uid || `sc_${issueUidSeq++}`,
      source: f.source || 'local',
      category: CATEGORY_META[f.category] ? f.category : 'typo',
      severity,
      original: String(f.original == null ? '' : f.original),
      suggested: String(f.suggested == null ? '' : f.suggested),
      start: Number.isInteger(f.start) ? f.start : -1,
      end: Number.isInteger(f.end) ? f.end : -1,
      contextBefore: String(f.contextBefore == null ? '' : f.contextBefore),
      contextAfter: String(f.contextAfter == null ? '' : f.contextAfter),
      reason: String(f.reason || '').trim(),
      patchable,
      checked: typeof f.checked === 'boolean' ? (patchable && f.checked) : (patchable && severity === 'required')
    };
  }

  function visualizeWhitespaceAndPunct(str, isRemoved) {
    const src = String(str == null ? '' : str);
    if (!src) {
      return isRemoved
        ? '<span class="px-1 rounded bg-slate-100 text-slate-400 text-[10px]">(없음)</span>'
        : '<span class="px-1 rounded bg-slate-100 text-slate-400 text-[10px]">(삭제)</span>';
    }
    let out = '';
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === ' ' || ch === '\u00A0') {
        const cls = isRemoved
          ? 'bg-rose-200/90 text-rose-800 line-through'
          : 'bg-emerald-200/90 text-emerald-900';
        out += `<span class="inline-block px-0.5 rounded text-[11px] font-black leading-none ${cls}" title="띄어쓰기(공백)">␣</span>`;
      } else if (/[,.·!?()\[\]"'‘’“”;:]/.test(ch)) {
        const cls = isRemoved
          ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
          : 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300';
        out += `<span class="inline-block px-0.5 rounded font-black ${cls}">${escapeHtml(ch)}</span>`;
      } else {
        out += escapeHtml(ch);
      }
    }
    return out;
  }

  function renderSpaceVisibleDiff(original, suggested) {
    const a = String(original == null ? '' : original);
    const b = String(suggested == null ? '' : suggested);
    const beforeHtml = visualizeWhitespaceAndPunct(a, true);
    const afterHtml = visualizeWhitespaceAndPunct(b, false);
    return `<span class="inline-flex flex-wrap items-center gap-1.5 font-semibold">
      <span class="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 line-through decoration-rose-400/70">${beforeHtml}</span>
      <span class="text-slate-400 font-black">→</span>
      <span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">${afterHtml}</span>
    </span>`;
  }

  function buildHighlightedSourceHtml(sourceText, issues) {
    const text = String(sourceText == null ? '' : sourceText);
    const active = (Array.isArray(issues) ? issues : [])
      .filter((iss) => iss && iss.patchable !== false && Number.isInteger(iss.start) && Number.isInteger(iss.end) && iss.start >= 0 && iss.end <= text.length && iss.end > iss.start)
      .sort((a, b) => (a.start - b.start) || ((b.severity === 'required') - (a.severity === 'required')));

    let cursor = 0;
    let html = '';
    for (const iss of active) {
      if (iss.start < cursor) continue;
      if (iss.start > cursor) {
        html += escapeHtml(text.slice(cursor, iss.start));
      }
      const chunk = text.slice(iss.start, iss.end);
      const visChunk = chunk.replace(/ /g, '␣');
      const hlCls = iss.checked
        ? (iss.severity === 'required'
          ? 'bg-rose-100 text-rose-900 border-b-2 border-rose-500'
          : 'bg-amber-100 text-amber-900 border-b-2 border-amber-500')
        : 'bg-slate-100 text-slate-500 border-b border-dashed border-slate-400';
      html += `<mark class="px-0.5 rounded font-bold ${hlCls}" title="${escapeHtml(iss.reason || '')}">${escapeHtml(visChunk)}</mark>`;
      cursor = iss.end;
    }
    if (cursor < text.length) {
      html += escapeHtml(text.slice(cursor));
    }
    return html || '<span class="text-slate-400">(빈 문장)</span>';
  }

  function applyPatchesToText(sourceText, patches) {
    const base = String(sourceText == null ? '' : sourceText);
    if (!Array.isArray(patches) || !patches.length) {
      return { text: base, appliedCount: 0, skippedCount: 0, appliedPatches: [] };
    }

    const valid = patches
      .filter((p) => p && p.patchable !== false && Number.isInteger(p.start) && Number.isInteger(p.end) && p.start >= 0 && p.end >= p.start && p.end <= base.length)
      .sort((a, b) => (b.start - a.start) || (b.end - a.end));

    let out = base;
    let lastAppliedStart = base.length + 1;
    let appliedCount = 0;
    let skippedCount = 0;
    const appliedPatches = [];

    for (const p of valid) {
      if (p.end > lastAppliedStart) {
        skippedCount++;
        continue;
      }
      if (out.slice(p.start, p.end) !== p.original) {
        skippedCount++;
        continue;
      }
      out = out.slice(0, p.start) + String(p.suggested == null ? '' : p.suggested) + out.slice(p.end);
      lastAppliedStart = p.start;
      appliedCount++;
      appliedPatches.push(p);
    }

    return { text: out, appliedCount, skippedCount, appliedPatches };
  }

  function checkBalancedPairs(text) {
    const pairs = [
      { open: '(', close: ')', label: '소괄호 ()' },
      { open: '[', close: ']', label: '대괄호 []' },
      { open: '“', close: '”', label: '큰따옴표 “”' },
      { open: '‘', close: '’', label: '작은따옴표 ‘’' }
    ];
    const found = [];
    pairs.forEach(({ open, close, label }) => {
      let depth = 0;
      let broken = false;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === open) depth++;
        else if (text[i] === close) {
          depth--;
          if (depth < 0) broken = true;
        }
      }
      if (broken || depth !== 0) {
        found.push(makeIssue({
          source: 'local',
          category: 'punct',
          severity: 'required',
          original: label,
          suggested: '짝 확인 필요',
          start: -1,
          end: -1,
          patchable: false,
          reason: `문장 부호 규정 — ${label}의 여닫는 짝이 맞지 않음 (직접 수정 필요)`
        }));
      }
    });
    const straightDouble = (text.match(/"/g) || []).length;
    if (straightDouble % 2 !== 0) {
      found.push(makeIssue({
        source: 'local',
        category: 'punct',
        severity: 'required',
        original: '큰따옴표(")',
        suggested: '짝 확인 필요',
        start: -1,
        end: -1,
        patchable: false,
        reason: '문장 부호 규정 — 큰따옴표(")의 개수가 홀수여서 짝이 맞지 않음 (직접 수정 필요)'
      }));
    }
    return found;
  }

  function runLocalGrammarScan(sourceText, ignoreSet = null) {
    const text = String(sourceText == null ? '' : sourceText);
    if (!text.trim()) return [];
    const safeIgnore = ignoreSet instanceof Set ? ignoreSet : new Set();
    const issues = [];

    const pushIfNew = (cand) => {
      if (cand.original && isIgnoredIssue(cand, safeIgnore)) return;
      if (cand.patchable && cand.original === cand.suggested) return;
      if (cand.patchable && issues.some((x) => x.patchable && rangesOverlap(x, cand))) return;
      issues.push(cand);
    };

    const scanRegex = (regex, buildFn) => {
      regex.lastIndex = 0;
      let m;
      while ((m = regex.exec(text)) !== null) {
        const built = buildFn(m);
        if (built) pushIfNew(makeIssue(built));
        if (m[0].length === 0) regex.lastIndex++;
      }
    };

    LOCAL_TYPO_RULES.forEach(([bad, fix, reason, sev]) => {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(bad, from);
        if (idx === -1) break;
        pushIfNew(makeIssue({
          source: 'local',
          category: 'typo',
          severity: sev,
          original: bad,
          suggested: fix,
          start: idx,
          end: idx + bad.length,
          reason
        }));
        from = idx + bad.length;
      }
    });

    WORD_ONLY_TYPO_RULES.forEach(([bad, fix, reason, sev]) => {
      const re = new RegExp(`(^|[\\s.,!?'"‘’“”(])(${bad})(?=[\\s.,!?'"‘’“”)]|$)`, 'g');
      scanRegex(re, (m) => {
        const start = m.index + m[1].length;
        return {
          source: 'local',
          category: 'typo',
          severity: sev,
          original: m[2],
          suggested: fix,
          start,
          end: start + m[2].length,
          reason
        };
      });
    });

    scanRegex(
      /(^|[\s.,!?'"‘’“”(])(궁금해|기뻐|슬퍼|좋아|싫어|고마워|부러워|아쉬워|두려워|즐거워|재미있어|흥미로워|신기해|뿌듯해|자랑스러워|예뻐|귀여워|속상해|억울해|어색해|어려워|힘들어|무서워|편해|불편해|익숙해|자연스러워)\s+(하였다|하였음|하였고|하였으며|하였으나|하였던|하여서|하여도|하여|한다|한다면|한다는|하는데|하는|하니|하더니|하며|하면서|하고|하고자|하곤|하게|하기도|하기|할|한|함|했다|했음|했고|했으며|했으나|했던|해서|했|해)(?=[\s.,!?'"‘’“”)]|$)/g,
      (m) => {
        const start = m.index + m[1].length;
        const orig = m[0].slice(m[1].length);
        const aux = m[3];
        const after = text.slice(start + orig.length);
        if (aux === '한' && /^\s*(?:개|명|번|가지|권|장|줄|쪽|칸|곳|팀|모둠|층|마리|사람|글자|문장|단어)/.test(after)) {
          return null;
        }
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: orig,
          suggested: `${m[2]}${aux}`,
          start,
          end: start + orig.length,
          reason: '한글 맞춤법 제47항 — ‘-아/어하다’ 결합형은 반드시 붙여 씀'
        };
      }
    );

    scanRegex(
      /(^|[\s.,!?'"‘’“”(])(지워|이루어|이뤄|만들어|달라|좋아|나빠|커|작아|길어|짧아|밝아|어두워|빨라|느려|높아|낮아|깊어|넓어|좁아|많아|적어|예뻐|익숙해|자연스러워|친해|편해|가까워|멀어|뚜렷해|정확해|꼼꼼해|부드러워|단단해|강해|약해|쉬워|어려워|힘들어|즐거워|재미있어|흥미로워|풍부해|깔끔해|건강해|행복해|차분해|단정해|성실해|튼튼해|친근해|용감해|능숙해|자유로워|선명해|또렷해|조심스러워|바빠|아파|고파|슬퍼|기뻐)\s+(졌다|졌음|졌고|졌으며|졌으나|졌던|져서|졌는데|졌|진다|진다면|진다는|지는데|지는|지니|지며|지면서|지고|지곤|지게|지기도|지기|지도록|지려|지면|져도|져야|져|질|진|짐)(?=[\s.,!?'"‘’“”)]|$)/g,
      (m) => {
        const start = m.index + m[1].length;
        const orig = m[0].slice(m[1].length);
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: orig,
          suggested: `${m[2]}${m[3]}`,
          start,
          end: start + orig.length,
          reason: '한글 맞춤법 제47항 — ‘-아/어지다’ 결합형은 반드시 붙여 씀'
        };
      }
    );

    scanRegex(
      /(할|될|볼|갈|올|알|줄|쓸|풀|낼|읽을|찾을|배울|느낄|만들|이룰|있을|없을|나눌|지킬|도울|익힐|키울|다질|받을|얻을|잡을|적을|보낼|채울|세울|그릴|올릴|늘릴|줄일|높일|넓힐|맞힐|고칠|마칠|끝낼|드러낼|나타낼|알아낼|찾아낼|해낼|이겨낼|견뎌낼|거둘|먹을|담을|남을|참을|넘을|품을|고를|다룰|기를|누릴|버릴|살릴|들을|이끌|펼칠|견딜|버틸|살필)[ \t]*(수)[ \t]*(있|없)/g,
      (m) => {
        const target = `${m[1]} ${m[2]} ${m[3]}`;
        if (m[0] === target) return null;
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: m[0],
          suggested: target,
          start: m.index,
          end: m.index + m[0].length,
          reason: '한글 맞춤법 제42항 — 의존 명사 ‘수’는 앞뒤 말과 띄어 씀'
        };
      }
    );

    scanRegex(
      /(^|[\s.,!?'"‘’“”(])(살|들|칠|뛸|쉴)[ \t]*(수)[ \t]*(있|없)/g,
      (m) => {
        const start = m.index + m[1].length;
        const orig = m[0].slice(m[1].length);
        const target = `${m[2]} ${m[3]} ${m[4]}`;
        if (orig === target) return null;
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: orig,
          suggested: target,
          start,
          end: start + orig.length,
          reason: '한글 맞춤법 제42항 — 의존 명사 ‘수’는 앞뒤 말과 띄어 씀'
        };
      }
    );

    scanRegex(
      /(^|[\s.,!?'"‘’“”(])(수)(있|없)/g,
      (m) => {
        const start = m.index + m[1].length;
        const orig = m[0].slice(m[1].length);
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: orig,
          suggested: `${m[2]} ${m[3]}`,
          start,
          end: start + orig.length,
          reason: '한글 맞춤법 제42항 — 의존 명사 ‘수’는 앞뒤 말과 띄어 씀'
        };
      }
    );

    scanRegex(
      /(하는|있는|없는|되는|보는|가는|오는|주는|쓰는|읽는|듣는|배운|느낀|찾은|만든|익힌|할|한|될|된|볼|본|인)[ \t]*(것|거)[ \t]*(같)/g,
      (m) => {
        const target = `${m[1]} ${m[2]} ${m[3]}`;
        if (m[0] === target) return null;
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: m[0],
          suggested: target,
          start: m.index,
          end: m.index + m[0].length,
          reason: `한글 맞춤법 제42항 — 의존 명사 ‘${m[2]}’은(는) 앞말 및 뒤의 용언 ‘같다’와 각각 띄어 씀`
        };
      }
    );

    scanRegex(/(것)(같)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: '것 같',
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 의존 명사 ‘것’과 뒤의 용언 ‘같다’는 띄어 씀'
    }));

    scanRegex(/(거)(같)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: '거 같',
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 의존 명사 ‘거’와 뒤의 용언은 띄어 씀'
    }));

    scanRegex(
      /(하는|있는|없는|되는|보는|가는|오는|주는|쓰는|읽는|듣는|배운|느낀|찾은|만든|익힌|할|한|될|된|볼|본|인)(것)(?=[을를이가은는도만과와에의로\s.,!?]|$)/g,
      (m) => ({
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: `${m[1]} 것`,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제42항 — 의존 명사 ‘것’은 앞말과 띄어 씀'
      })
    );

    scanRegex(/(뿐만|뿐)(아니라)/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} 아니라`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 조사 ‘뿐만’·‘뿐’ 뒤의 ‘아니라’는 띄어 씀'
    }));

    scanRegex(
      /(있을|없을|할|갈|볼|올|될|쓸|들을|읽을|찾을|배울|느낄|만들|풀|어릴)(때)(?=[\s.,!?가은는도만에을를]|$)/g,
      (m) => ({
        source: 'local',
        category: 'spacing',
        severity: 'required',
        original: m[0],
        suggested: `${m[1]} 때`,
        start: m.index,
        end: m.index + m[0].length,
        reason: '한글 맞춤법 제42항 — 명사 ‘때’는 앞 관형어와 띄어 씀'
      })
    );

    scanRegex(/(할|볼|갈|알|될|쓸|읽을|들을|풀|만들)(줄)(?=\s*(?:알|모르))/g, (m) => ({
      source: 'local',
      category: 'spacing',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} 줄`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '한글 맞춤법 제42항 — 의존 명사 ‘줄’은 앞말과 띄어 씀'
    }));

    scanRegex(
      /(^|[\s.,!?'"‘’“”(])(한|두|세|네|몇)(\s*)(번)(\s*)(씩|이상|이하|만에)(?=[은는이가도만을에의]?[\s.,!?'"‘’“”)]|$)/g,
      (m) => {
        const start = m.index + m[1].length;
        const orig = m[0].slice(m[1].length);
        const num = m[2];
        const suffix = m[6];
        const target = suffix === '씩' ? `${num} 번씩` : `${num} 번 ${suffix}`;
        if (orig === target) return null;
        return {
          source: 'local',
          category: 'spacing',
          severity: 'required',
          original: orig,
          suggested: target,
          start,
          end: start + orig.length,
          reason: suffix === '씩'
            ? '한글 맞춤법 제43항 — 단위 명사 ‘번’은 앞말과 띄어 쓰고 접미사 ‘-씩’은 붙여 씀'
            : `한글 맞춤법 제43항 — 단위 명사 ‘번’은 앞말 및 뒤의 ‘${suffix}’와 각각 띄어 씀`
        };
      }
    );

    scanRegex(/ {2,}/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: ' ',
      start: m.index,
      end: m.index + m[0].length,
      reason: '띄어쓰기 규정 — 연속된 중복 공백을 한 칸으로 줄임'
    }));

    scanRegex(/(?:\.{2,}|,{2,}|,\.|\.,)/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: m[0].includes('.') ? '.' : ',',
      start: m.index,
      end: m.index + m[0].length,
      reason: '문장 부호 규정 — 중복되거나 잘못 붙은 문장 부호 정리'
    }));

    scanRegex(/ +([,.!?])/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: m[1],
      start: m.index,
      end: m.index + m[0].length,
      reason: '문장 부호 규정 — 마침표·쉼표 등 문장 부호는 앞말에 붙여 씀'
    }));

    scanRegex(/([,.])([가-힣])/g, (m) => ({
      source: 'local',
      category: 'punct',
      severity: 'required',
      original: m[0],
      suggested: `${m[1]} ${m[2]}`,
      start: m.index,
      end: m.index + m[0].length,
      reason: '문장 부호 규정 — 마침표·쉼표 뒤 한글 문장은 한 칸 띄어 씀'
    }));

    scanRegex(/(^|\s)(및|또는|혹은),\s+/g, (m) => {
      const start = m.index + m[1].length;
      const orig = m[0].slice(m[1].length);
      return {
        source: 'local',
        category: 'punct',
        severity: 'required',
        original: orig,
        suggested: `${m[2]} `,
        start,
        end: start + orig.length,
        reason: `문장 부호 규정 — 접속어 ‘${m[2]}’ 뒤에는 쉼표를 쓰지 않음`
      };
    });

    scanRegex(/(^|[.!?]\s+)(그리고|그러나|따라서|그러므로|하지만|그래서|또한),\s+/g, (m) => {
      const start = m.index + m[1].length;
      const orig = m[0].slice(m[1].length);
      return {
        source: 'local',
        category: 'punct',
        severity: 'optional',
        original: orig,
        suggested: `${m[2]} `,
        start,
        end: start + orig.length,
        reason: `문장 부호 규정 — 문장 첫머리 접속 부사 ‘${m[2]}’ 뒤 쉼표는 원칙적으로 쓰지 않으나, 휴지·강조가 필요하면 허용됨`
      };
    });

    if (/[가-힣]$/.test(text.trimEnd())) {
      const trimmedEnd = text.trimEnd();
      const lastPos = trimmedEnd.length - 1;
      pushIfNew(makeIssue({
        source: 'local',
        category: 'punct',
        severity: 'required',
        original: trimmedEnd[lastPos],
        suggested: `${trimmedEnd[lastPos]}.`,
        start: lastPos,
        end: lastPos + 1,
        reason: '문장 부호 규정 — 문장 끝에는 마침표(.)를 찍어 마무리함'
      }));
    }

    DOUBLE_PASSIVE_MAP.forEach(([bad, fix]) => {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(bad, from);
        if (idx === -1) break;
        pushIfNew(makeIssue({
          source: 'local',
          category: 'grammar',
          severity: 'required',
          original: bad,
          suggested: fix,
          start: idx,
          end: idx + bad.length,
          reason: '어법 교정 — 불필요한 이중 피동 표현을 바른 표현으로 고침'
        }));
        from = idx + bad.length;
      }
    });

    scanRegex(/(을를|를을|은는|는은)/g, (m) => ({
      source: 'local',
      category: 'grammar',
      severity: 'required',
      original: m[0],
      suggested: '조사 1개만 남김',
      start: m.index,
      end: m.index + m[0].length,
      patchable: false,
      reason: '조사 중복 오류 — 앞말 받침에 맞춰 조사 하나만 남겨야 함 (직접 수정 필요)'
    }));

    scanRegex(/(^|[\s.,!?'"‘’“”(])([가-힣]{2,})\s+\2(?=[\s.,!?'"‘’“”)]|$)/g, (m) => {
      const word = m[2];
      if (ALLOWED_REPEAT_WORDS.has(word)) return null;
      const start = m.index + m[1].length;
      const orig = m[0].slice(m[1].length);
      if (COMPOUND_REPEAT_WORDS.has(word)) {
        return {
          source: 'local',
          category: 'spacing',
          severity: 'optional',
          original: orig,
          suggested: `${word}${word}`,
          start,
          end: start + orig.length,
          reason: `한글 맞춤법 — 첩어 ‘${word}${word}’은(는) 한 단어로 붙여 씀`
        };
      }
      return {
        source: 'local',
        category: 'structure',
        severity: 'optional',
        original: orig,
        suggested: word,
        start,
        end: start + orig.length,
        reason: `중복 표현 확인 — 같은 어절 ‘${word}’이(가) 연속으로 반복됨 (강조 표현이 아니라면 정리 권장)`
      };
    });

    REDUNDANT_WORD_PAIRS.forEach(([bad, fix, reason]) => {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(bad, from);
        if (idx === -1) break;
        pushIfNew(makeIssue({
          source: 'local',
          category: 'structure',
          severity: 'optional',
          original: bad,
          suggested: fix,
          start: idx,
          end: idx + bad.length,
          reason
        }));
        from = idx + bad.length;
      }
    });

    checkBalancedPairs(text).forEach(pushIfNew);

    return issues.sort((a, b) => {
      const aPos = a.start >= 0 ? a.start : 999999;
      const bPos = b.start >= 0 ? b.start : 999999;
      return aPos - bPos;
    });
  }

  function collectProtectedNames(ws, ignoreSet = null) {
    const names = new Set();
    const rows = (ws && ws.tab1Rows) || [];
    rows.forEach((r) => {
      const raw = String((r && r['이름']) || '').trim();
      if (!raw) return;
      names.add(raw);
      if (/^[가-힣]{3,}$/.test(raw)) names.add(raw.slice(1));
    });
    if (ignoreSet instanceof Set) {
      ignoreSet.forEach((w) => names.add(w));
    }
    return Array.from(names).slice(0, 80);
  }

  function buildAiGrammarPrompt(batchEntries, protectedNames) {
    const systemInstruction = `당신은 국립국어원 규범에 정통한 대한민국 최고 수준의 순수 한국어 교정 전문가다.
[핵심 원칙 — 오직 순수 국어 문법·맞춤법·띄어쓰기·문장 부호만 검사]
- 생기부 기재요령, 금지어, 교사체 순화, 글자수 기준(80~120자/220자), 긍정·부정 톤 평가, 문체 취향 교정은 절대 하지 마라.
- [명사형 종결(음슴체) 100% 적법 보호]: ‘~함.’, ‘~임.’, ‘~음.’, ‘~됨.’, ‘~감.’, ‘~남.’, ‘~움.’, ‘~룸.’, ‘~듦.’, ‘~보임.’, ‘~나감.’, ‘~돋보임.’, ‘~기대됨.’ 등 명사형 어미로 끝나는 문장은 국립국어원 문장 부호 해설서에서 정식 인정하는 올바른 문체이므로 절대 종결 오류로 지적하거나 ‘~습니다.’, ‘~ㅂ니다.’, ‘~해요.’, ‘~한다.’로 바꾸라고 제안하지 마라.
- [전체 문장 재작성 금지]: 오직 틀린 최소 조각(original)과 교정 조각(suggested)만 반환하라.
- [필수(required) vs 참고(optional) 정밀 구분]:
  - required: 명백한 오탈자, 혼동 철자(로서/로써, -던/-든, 안/않, 되/돼, 맞히다/맞추다, 늘이다/늘리다, 가르치다/가리키다, 벌이다/벌리다 등), 필수 띄어쓰기 오류(의존명사·단위명사·조사·-아/어지다·-아/어하다), 쉼표/부호 오용, 조사·어미 호응 불일치, 이중 피동, 단어 누락/중복, 명백한 비문
  - optional: 한글 맞춤법 제47항 보조용언(띄어 씀 원칙·붙여 씀 허용), 합성 교육·체험 용어(민주 시민 교육 / 민주시민교육), 문두 접속어 쉼표처럼 복수 허용이 가능하거나 문맥상 선택적인 사항
- [category 값]: 오직 "typo", "spacing", "punct", "grammar", "structure" 중 하나만 사용하라.
- [환각 절대 금지]: original은 반드시 입력 원문에 한 글자도 다르지 않게 정확히 존재해야 하며, 위치가 중복될 수 있으므로 contextBefore(바로 앞 1~5자)와 contextAfter(바로 뒤 1~5자)를 반드시 채워라.
- 오류가 없는 학생은 issues를 빈 배열 []로 반환하라.`;

    const protectedLine = Array.isArray(protectedNames) && protectedNames.length
      ? `[보호 고유명사·예외 단어 — 오타로 지적 금지]\n${protectedNames.join(', ')}\n\n`
      : '';

    const itemsText = (Array.isArray(batchEntries) ? batchEntries : [])
      .map((e) => JSON.stringify({ id: e.rowId, text: e.sourceText }))
      .join('\n');

    const prompt = `${protectedLine}[교정 대상 학생 문장 목록]
${itemsText}

반드시 아래 JSON 스키마로만 응답하라:
{"results":[{"id":"학생id","issues":[{"category":"typo|spacing|punct|grammar|structure","severity":"required|optional","original":"원문의 틀린 최소 조각","suggested":"교정 조각","contextBefore":"바로 앞 1~5자","contextAfter":"바로 뒤 1~5자","reason":"국립국어원 규범 근거 1줄"}]}]}`;

    return {
      systemInstruction,
      prompt,
      responseMimeType: 'application/json',
      temperature: 0.1
    };
  }

  function parseAiJsonSafely(rawText) {
    const cleaned = String(rawText || '').replace(/`{3}json|`{3}/gi, '').trim();
    if (!cleaned) return [];
    const tryParse = (s) => {
      try { return JSON.parse(s); } catch (_) { return null; }
    };
    let parsed = tryParse(cleaned);
    if (!parsed) {
      const mObj = cleaned.match(/\{[\s\S]*\}/);
      if (mObj) parsed = tryParse(mObj[0]);
    }
    if (!parsed) {
      const mArr = cleaned.match(/\[[\s\S]*\]/);
      if (mArr) parsed = tryParse(mArr[0]);
    }
    if (parsed && Array.isArray(parsed.results)) return parsed.results;
    if (Array.isArray(parsed)) return parsed;
    return [];
  }

  function locateOriginalExact(sourceText, original, ctxBefore, ctxAfter) {
    const text = String(sourceText == null ? '' : sourceText);
    const orig = String(original == null ? '' : original);
    if (!orig || !text.includes(orig)) return -1;

    const first = text.indexOf(orig);
    const second = text.indexOf(orig, first + 1);
    if (second === -1) return first;

    const cb = String(ctxBefore || '');
    const ca = String(ctxAfter || '');

    if (cb && ca) {
      const combo = `${cb}${orig}${ca}`;
      const idx = text.indexOf(combo);
      if (idx !== -1 && text.indexOf(combo, idx + 1) === -1) return idx + cb.length;
    }
    if (cb) {
      const combo = `${cb}${orig}`;
      const idx = text.indexOf(combo);
      if (idx !== -1 && text.indexOf(combo, idx + 1) === -1) return idx + cb.length;
    }
    if (ca) {
      const combo = `${orig}${ca}`;
      const idx = text.indexOf(combo);
      if (idx !== -1 && text.indexOf(combo, idx + 1) === -1) return idx;
    }
    return -1;
  }

  function hasEumseumJongseongLocal(ch) {
    if (global.WritingRules && typeof global.WritingRules.hasEumseumJongseong === 'function') {
      return global.WritingRules.hasEumseumJongseong(ch);
    }
    const s = String(ch || '');
    if (!s) return false;
    const code = s.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return false;
    const jong = code % 28;
    return jong === 16 || jong === 10;
  }

  function isPoliteOrPlainSentenceEnding(str) {
    const s = String(str || '').trim().replace(/[.!?]+$/, '');
    if (!s) return false;
    if (/(?:합니다|습니다|해요|이에요|예요|입니다|한다|된다|이다|는다|있다|없다|좋다|많다|적다|높다|낮다|크다|작다|넓다|깊다|같다|다르다|뛰어나다|이었다|였다|했다|되었다|았다|었다)$/.test(s)) {
      return true;
    }
    if (/니다$/.test(s) && s.length >= 3) {
      const code = s.charCodeAt(s.length - 3) - 0xac00;
      if (code >= 0 && code <= 11171 && code % 28 === 17) return true;
    }
    if (/다$/.test(s) && s.length >= 2) {
      const code = s.charCodeAt(s.length - 2) - 0xac00;
      if (code >= 0 && code <= 11171 && code % 28 === 4) return true;
    }
    return false;
  }

  function isInvalidEumseumOverride(orig, sugg) {
    const o = String(orig || '').trim().replace(/[.!?]+$/, '');
    const s = String(sugg || '').trim();
    if (!o || !s || o.endsWith('않됨')) return false;
    const lastChar = o.charAt(o.length - 1);
    return hasEumseumJongseongLocal(lastChar) && isPoliteOrPlainSentenceEnding(s);
  }

  function mergeLayerIssues(localIssues, aiRawIssues, sourceText, ignoreSet = null) {
    const safeIgnore = ignoreSet instanceof Set ? ignoreSet : new Set();
    const merged = Array.isArray(localIssues) ? [...localIssues] : [];

    (Array.isArray(aiRawIssues) ? aiRawIssues : []).forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const original = String(raw.original == null ? '' : raw.original);
      const suggested = String(raw.suggested == null ? '' : raw.suggested);
      if (!original || original === suggested) return;
      if (isInvalidEumseumOverride(original, suggested)) return;

      const start = locateOriginalExact(sourceText, original, raw.contextBefore, raw.contextAfter);
      if (start === -1) return;
      const end = start + original.length;

      const aiIssue = makeIssue({
        source: 'ai',
        category: CATEGORY_META[raw.category] ? raw.category : 'grammar',
        severity: raw.severity === 'optional' ? 'optional' : 'required',
        original,
        suggested,
        start,
        end,
        contextBefore: String(raw.contextBefore || ''),
        contextAfter: String(raw.contextAfter || ''),
        reason: String(raw.reason || '국립국어원 규범 기준 확인 권장').trim()
      });

      if (isIgnoredIssue(aiIssue, safeIgnore)) return;

      const dupIdx = merged.findIndex((x) => x.patchable && rangesOverlap(x, aiIssue));
      if (dupIdx !== -1) {
        const existing = merged[dupIdx];
        if (existing.original === aiIssue.original && existing.suggested === aiIssue.suggested) {
          if (aiIssue.reason.length > existing.reason.length) {
            existing.reason = aiIssue.reason;
          }
          if (existing.severity === 'required' || aiIssue.severity === 'required') {
            existing.severity = 'required';
            existing.checked = true;
          }
          existing.source = 'both';
        }
        return;
      }

      merged.push(aiIssue);
    });

    return merged.sort((a, b) => {
      const aPos = a.start >= 0 ? a.start : 999999;
      const bPos = b.start >= 0 ? b.start : 999999;
      return aPos - bPos;
    });
  }

  function reconcileRemainingIssues(prevIssues, newSourceText, appliedPatches, ignoreSet = null) {
    const text = String(newSourceText == null ? '' : newSourceText);
    const safeIgnore = ignoreSet instanceof Set ? ignoreSet : new Set();
    const appliedList = Array.isArray(appliedPatches) ? appliedPatches : [];
    const appliedUids = new Set(appliedList.map((p) => p && p.uid).filter(Boolean));
    const sortedApplied = appliedList
      .filter((p) => p && Number.isInteger(p.start) && Number.isInteger(p.end))
      .sort((a, b) => a.start - b.start);

    const merged = runLocalGrammarScan(text, safeIgnore);
    const uncheckedLocalKeys = new Set();

    const calcShiftedRange = (iss) => {
      let shift = 0;
      for (const p of sortedApplied) {
        if (p.end <= iss.start) {
          shift += String(p.suggested == null ? '' : p.suggested).length - (p.end - p.start);
        }
      }
      let nextStart = iss.start + shift;
      let nextEnd = iss.end + shift;
      if (nextStart < 0 || nextEnd > text.length || text.slice(nextStart, nextEnd) !== iss.original) {
        const relocated = locateOriginalExact(text, iss.original, iss.contextBefore, iss.contextAfter);
        if (relocated === -1) return null;
        nextStart = relocated;
        nextEnd = relocated + iss.original.length;
      }
      return { start: nextStart, end: nextEnd };
    };

    (Array.isArray(prevIssues) ? prevIssues : []).forEach((iss) => {
      if (!iss || appliedUids.has(iss.uid)) return;
      if (isIgnoredIssue(iss, safeIgnore)) return;

      if (iss.source === 'local') {
        if (!iss.checked && iss.patchable && Number.isInteger(iss.start) && !sortedApplied.some((p) => rangesOverlap(iss, p))) {
          const moved = calcShiftedRange(iss);
          if (moved) uncheckedLocalKeys.add(`${moved.start}::${iss.original}::${iss.suggested}`);
        }
        return;
      }

      if (iss.patchable === false) {
        merged.push(makeIssue({ ...iss, uid: iss.uid, source: 'ai', checked: false }));
        return;
      }
      if (!Number.isInteger(iss.start) || !Number.isInteger(iss.end)) return;
      if (sortedApplied.some((p) => rangesOverlap(iss, p))) return;

      const moved = calcShiftedRange(iss);
      if (!moved) return;

      const kept = makeIssue({
        ...iss,
        uid: iss.uid,
        source: 'ai',
        start: moved.start,
        end: moved.end,
        checked: Boolean(iss.checked)
      });

      const dupIdx = merged.findIndex((x) => x.patchable && rangesOverlap(x, kept));
      if (dupIdx !== -1) {
        const existing = merged[dupIdx];
        if (existing.original === kept.original && existing.suggested === kept.suggested) {
          if (kept.reason.length > existing.reason.length) existing.reason = kept.reason;
          existing.source = 'both';
          existing.checked = Boolean(kept.checked);
        }
        return;
      }
      merged.push(kept);
    });

    if (uncheckedLocalKeys.size > 0) {
      merged.forEach((iss) => {
        if (uncheckedLocalKeys.has(`${iss.start}::${iss.original}::${iss.suggested}`)) {
          iss.checked = false;
        }
      });
    }

    return merged.sort((a, b) => {
      const aPos = a.start >= 0 ? a.start : 999999;
      const bPos = b.start >= 0 ? b.start : 999999;
      return aPos - bPos;
    });
  }

  global.SpellCheckCore = Object.freeze({
    IGNORE_STORAGE_KEY,
    CATEGORY_META,
    loadIgnoreSet,
    saveIgnoreSet,
    normalizeIgnoreToken,
    isIgnoredIssue,
    makeIssue,
    rangesOverlap,
    renderSpaceVisibleDiff,
    buildHighlightedSourceHtml,
    applyPatchesToText,
    runLocalGrammarScan,
    collectProtectedNames,
    buildAiGrammarPrompt,
    parseAiJsonSafely,
    locateOriginalExact,
    isInvalidEumseumOverride,
    mergeLayerIssues,
    reconcileRemainingIssues
  });
})(window);
