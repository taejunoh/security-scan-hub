import { desktopToolName, initializeExecutionView } from './execution-view.mjs';
import { translate } from './i18n.mjs';
import { categoryLabel, compactPath, comparisonControlState, dependencyGraphView, dependencyMapAvailable, filterArtifacts, filterFindings, findingAction, findingPackage, findingSeverity, gateLabel, layoutDependencyGraph, pageItems, reportedDependencyPackages, runStatusLabel, sortFindingsBySeverity, toolStatusLabel, verificationLabel, transitionFindingView } from './view-model.mjs';

const $ = (id) => document.getElementById(id);
const desk = () => document.querySelector('.desk');
const el = (tag, className, value) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined && value !== null) node.textContent = String(value);
  return node;
};
function advisoryText(node, value) {
  for (const [index, text] of String(value).split(/\x60([^\x60\n]+)\x60/).entries()) {
    node.append(index % 2 ? el('code', '', text) : text);
  }
  return node;
}
const field = (label, value, className = '', isPath = false) => {
  const cell = el('div', 'summary-cell');
  const content = el('dd', className);
  if (isPath && typeof value === 'string') content.append(pathDetails(value));
  else content.textContent = value ?? t('기록 없음');
  cell.append(el('dt', '', label), content);
  return cell;
};
const jsonText = (value) => {
  try { return JSON.stringify(value, null, 2); } catch { return t('표시할 수 없는 자료'); }
};
const starterExampleId = 'SYNTHETIC-EXAMPLE-NOT-A-NEW-SCAN';
const starterExample = (artifact) => artifact.summary?.runId === starterExampleId;
const explicitExample = () => window.location.hash === '#saved-example';
const nativeSavedView = () => explicitExample() || window.location.hash === '#saved-results';
const labelFor = (artifact) => executionMode.desktop && starterExample(artifact) ? t('저장된 예제 보고서')
  : artifact.summary?.projectKind === 'demo' ? t('예제 검사 결과')
  : artifact.kind === 'run' ? t('검사 실행') : artifact.kind === 'comparison' ? t('저장된 비교') : t('자료 오류');
const statusFor = (artifact) => artifact.state === 'error' ? t('자료 오류') : artifact.summary?.status === 'partial' ? t('부분 완료') : artifact.summary?.status === 'failed' ? t('실패') : artifact.summary?.status === 'completed' ? t('실행 완료') : artifact.summary?.status === 'incomplete' ? t('불완전') : t('준비됨');

let locale = 'ko';
const t = (key, values) => translate(locale, key, values);
let findingView = { query: '', severity: 'all', tool: 'all', page: 1, selectedIndex: null, locale };
let selectedArtifact;
let savedComparison;
let localComparison;
let listScroll = 0;
let listFocusIndex = null;
let catalog;
let catalogGeneration = 0;
let catalogRequest = 0;
let executionView;
let executionMode = { enabled: false, expired: false, lastRefresh: null };
let historyLoading = false;
let selectedId = null;
let detailController;
let compareController;
let catalogController;
let detailRequest = 0;
let compareRequest = 0;
let findingPage = 1;
let comparisonPending = false;
let allFindings = [];
let searchableFindings = [];
let activeRun;
let filteredFindings = [];
let reportedPackages = [];
let dependencyPage = 1;
let dependencyQuery = '';
let dependencyScope = 'all';
let selectedDependencyId = null;
let dependencyListPage = 1;
let dependencyRelationPage = { incoming: 1, outgoing: 1 };
let dependencyListOpen = false;
let dependencyDetailOpen = { incoming: false, outgoing: false, vulnerabilities: false };
let reportedPackagesOpen = false;
let dependencyGraphResizeObserver;
let dependencyZoom;
let evidenceOpener;
const wideResults = () => window.matchMedia('(min-width: 860px)').matches;

const severityKeys = { critical: '치명적', high: '높음', medium: '보통', low: '낮음', info: '정보', unknown: '알 수 없음' };
const severityName = (severity) => t(severityKeys[severity]);
const packageLabel = ({ name, version }) => name && (version ? `${name} ${version}` : name);
const toolName = (id) => desktopToolName(id, locale);
function projectName({ target, projectKind }) {
  if (projectKind === 'demo') return t('예제 프로젝트');
  const path = target?.path;
  return typeof path === 'string' && path.split(/[\\/]/).filter(Boolean).at(-1) || t('프로젝트 검사 결과');
}
function severityBadge(finding) {
  const severity = findingSeverity(finding);
  return el('span', `severity-badge severity-${severity}`, severityName(severity));
}

const chromeMessages = new Map();
function chromeMessage(id, key, values) {
  chromeMessages.set(id, { key, values });
  $(id).textContent = t(key, typeof values === 'function' ? values() : values);
}
function setCatalogState(key, visible = true, values) {
  const node = $('catalog-state');
  chromeMessage('catalog-state', key, values);
  node.hidden = !visible;
}
function safeStatusStamp(status) {
  const stamp = el('span', `status-stamp ${status ?? 'unknown'}`, t(runStatusLabel(status)));
  return stamp;
}
function focusResults() {
  const heading = $('workspace-title');
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function visibleArtifacts() {
  const items = catalog?.artifacts ?? [];
  return executionMode.desktop && !explicitExample() ? items.filter((item) => !starterExample(item)) : items;
}
function readyRuns() {
  return visibleArtifacts().filter((item) => item.state === 'ready' && item.kind === 'run');
}
function setOptions(select, runs, selected = '') {
  while (select.options.length > 1) select.remove(1);
  for (const run of runs) {
    const option = document.createElement('option');
    option.value = run.id;
    option.textContent = `${run.summary.runId} · ${run.label}`;
    select.append(option);
  }
  if (selected && runs.some((run) => run.id === selected)) select.value = selected;
}
function updateComparisonControls() {
  const hasInputs = Boolean($('baseline-select').value && $('current-select').value);
  const state = comparisonControlState(comparisonPending, hasInputs);
  $('baseline-select').disabled = state.inputsDisabled;
  $('current-select').disabled = state.inputsDisabled;
  $('fail-on').disabled = state.inputsDisabled;
  $('compare-button').disabled = state.compareDisabled;
}
function refreshRunOptions() {
  const runs = readyRuns();
  const b = $('baseline-select').value;
  const c = $('current-select').value;
  setOptions($('baseline-select'), runs, b);
  setOptions($('current-select'), runs, c);
  updateComparisonControls();
}
function updateToolOptions() {
  const tools = new Set();
  for (const item of visibleArtifacts()) {
    for (const tool of item.summary?.tools ?? []) if (tool?.id) tools.add(tool.id);
  }
  const select = $('tool-filter');
  const selected = select.value;
  while (select.options.length > 1) select.remove(1);
  for (const id of [...tools].sort()) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = id;
    select.append(option);
  }
  if (tools.has(selected)) select.value = selected;
}
function updateCounts(visible) {
  const items = visibleArtifacts();
  const runs = items.filter((x) => x.kind === 'run' && x.state === 'ready').length;
  const comparisons = items.filter((x) => x.kind === 'comparison' && x.state === 'ready').length;
  const invalid = items.filter((x) => x.state === 'error').length;
  chromeMessage('catalog-counts', '검사 {v0} · 저장 비교 {v1} · 오류 {v2} / 전체 {v3} · 현재 표시 {v4}', { v0: runs, v1: comparisons, v2: invalid, v3: items.length, v4: visible });
}
function drawCatalog() {
  const list = $('artifact-list');
  list.replaceChildren();
  if (!catalog) return;
  const items = visibleArtifacts();
  if (executionMode.desktop) drawRecent(items);
  const filtered = filterArtifacts(items, {
    query: $('catalog-search').value,
    kind: $('kind-filter').value,
    status: $('status-filter').value,
    tool: $('tool-filter').value,
  });
  updateCounts(filtered.length);
  const total = items.length;
  const errorCount = items.filter((x) => x.state === 'error').length;
  if (catalog.snapshot.truncated || catalog.snapshot.notices?.length) {
    $('truncation').hidden = false;
    $('truncation').textContent = catalog.snapshot.notices?.map((x) => t(x.message)).filter(Boolean).join(' ') || t('자료 수집 한도에 도달했습니다. 표시되지 않은 자료가 있을 수 있습니다.');
  } else {
    $('truncation').hidden = true;
    $('truncation').textContent = '';
  }
  if (total === 0) setCatalogState(executionMode.desktop ? '아직 이전 검사 결과가 없습니다.' : '저장된 자료가 없습니다. 지정된 시작 디렉터리에 run.json 또는 comparison.json을 확인하세요.');
  else if (filtered.length === 0) setCatalogState('현재 검색 및 필터에 맞는 자료가 없습니다.');
  else setCatalogState('', false);
  for (const artifact of filtered) {
    const li = el('li');
    const button = el('button', 'artifact-button');
    button.type = 'button';
    button.setAttribute('aria-current', artifact.id === selectedId ? 'true' : 'false');
    button.addEventListener('click', async () => {
      await selectArtifact(artifact.id);
      if (selectedId === artifact.id && $('detail-state').hidden) focusResults();
    });
    const name = el('span', 'artifact-name', artifact.kind === 'run' && artifact.summary ? projectName(artifact.summary) : artifact.label);
    const meta = el('span', 'artifact-meta');
    const kind = el('span', 'tag', labelFor(artifact));
    const state = el('span', artifact.state === 'error' ? 'tag alert' : 'tag', statusFor(artifact));
    meta.append(kind, state);
    button.append(name, meta);
    if (artifact.state === 'error') {
      const reason = el('span', 'artifact-meta', t(artifact.error?.message ?? '자료를 읽을 수 없습니다.'));
      button.append(reason);
    } else if (artifact.kind === 'run' && artifact.summary?.startedAt) {
      const date = new Date(artifact.summary.startedAt);
      if (!Number.isNaN(date.valueOf())) button.append(el('span', 'artifact-meta', date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })));
    } else if (artifact.kind === 'comparison') {
      button.append(el('span', 'artifact-meta', `${artifact.summary.baselineId} → ${artifact.summary.currentId}`));
    }
    li.append(button);
    list.append(li);
  }
  if (errorCount) $('catalog-state').setAttribute('aria-label', t('{v0}개의 오류 자료가 목록에 표시됩니다.', { v0: errorCount }));
  refreshRunOptions();
}
async function apiJson(url, signal) {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  let body;
  try { body = await response.json(); } catch { throw new Error('서버 응답을 읽을 수 없습니다.'); }
  if (!response.ok) throw new Error(body?.error?.message ?? '요청을 처리할 수 없습니다.');
  return body;
}
function updateSnapshotChrome() {
  if (!catalog) return;
  if (executionMode.enabled) {
    chromeMessage('snapshot-state', executionMode.lastRefresh || executionMode.generation > 0 ? '마지막 결과 반영 · {v0}' : '마지막 결과 반영 없음 · 시작 스냅샷 {v0}', { v0: executionMode.lastRefresh ?? catalog.snapshot.createdAt });
  } else chromeMessage('snapshot-state', '시작 스냅샷 · {v0} · 새 파일은 서버 재시작 후 반영', { v0: catalog.snapshot.createdAt });
}
function setReading(reading) {
  desk().dataset.reading = reading;
}
function uiIcon(name) {
  const paths = {
    network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
    list: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
    search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.5 15.5 21 21',
    maximize: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
    'arrow-right': 'M4 12h16m-6-6 6 6-6 6',
    folder: 'M2 19V5h7l3 3h10v11z',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ui-icon');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
function drawDesktopBar() {
  const view = document.body.dataset.desktopView;
  if (!view) return;
  const crumb = $('desktop-crumb');
  crumb.replaceChildren();
  if (activeRun && ['dependencies', 'results'].includes(view)) {
    crumb.append(uiIcon('folder'), el('span', '', projectName(activeRun)), el('span', '', ' / '));
  }
  crumb.append(el('strong', '', t(({ scan: '홈', results: '검사 결과', dependencies: 'Dependency Map', tools: '검사 도구' })[view])));
  $('desktop-new-scan').hidden = view === 'scan';
  $('desktop-ready-badge').hidden = view !== 'scan';
}
function drawRecent(items) {
  const recent = items.filter(a => a.kind === 'run' && a.summary && !starterExample(a))
    .sort((a, b) => Date.parse(b.summary.startedAt) - Date.parse(a.summary.startedAt)).slice(0, 3);
  $('home-history').hidden = !recent.length;
  $('home-recent').replaceChildren();
  for (const { id, summary } of recent) {
    const row = el('button', 'recent-row');
    row.type = 'button';
    const date = new Date(summary.startedAt);
    row.append(uiIcon('folder'), el('strong', '', projectName(summary)), safeStatusStamp(summary.status),
      el('span', '', isNaN(date.getTime()) ? '' : date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })), uiIcon('arrow-right'));
    row.addEventListener('click', async () => {
      showDesktopResults({ fresh: true });
      await selectArtifact(id);
      if (selectedId === id && $('detail-state').hidden) focusResults();
    });
    $('home-recent').append(row);
  }
}
function setDesktopView(view) {
  document.body.dataset.desktopView = view;
  $('desktop-tools-page').hidden = view !== 'tools';
  $('desktop-dependencies').hidden = view !== 'dependencies' || !dependencyMapAvailable(activeRun);
  $('map-empty').hidden = view !== 'dependencies' || dependencyMapAvailable(activeRun);
  drawDesktopBar();
  for (const [name, destination] of [['home', 'scan'], ['results', 'results'], ['dependencies', 'dependencies'], ['tools', 'tools']]) {
    const button = $(`desktop-nav-${name}`);
    if (view === destination) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
function showDesktopScan(options) {
  setDesktopView('scan');
  setReading('list');
  executionView.showStart(options);
}
function showDesktopResults({ fresh = false } = {}) {
  setDesktopView('results');
  document.body.dataset.desktopResults = fresh ? 'fresh' : 'history';
  setReading(wideResults() && findingView.selectedIndex !== null ? 'preview' : 'list');
}
function showDesktopDependencies() {
  setDesktopView('dependencies');
  if (!dependencyMapAvailable(activeRun)) return $('map-empty-title').focus();
  drawDesktopDependencies();
  $('desktop-dependencies-title').focus();
}
function showDesktopHistory() {
  showDesktopResults();
  $('catalog-disclosure').open = true;
  $('catalog-toggle').focus();
}
async function loadDesktopHistory({ focus = false } = {}) {
  if (focus) showDesktopHistory();
  // Native File actions already selected and loaded their own report source.
  if (nativeSavedView()) return loadCatalog();
  if (historyLoading) return;
  historyLoading = true;
  $('reload').disabled = true;
  $('desktop-results-history').disabled = true;
  setCatalogState('이전 결과를 불러오는 중…');
  chromeMessage('live-status', '이전 결과를 불러오는 중…');
  try {
    const result = await executionView.loadHistory();
    if (!result.ok) {
      setCatalogState(result.message);
      chromeMessage('live-status', result.message);
    } else {
      chromeMessage('live-status', '저장된 자료 {v0}개를 불러왔습니다.', { v0: visibleArtifacts().length });
    }
  } finally {
    historyLoading = false;
    $('reload').disabled = false;
    $('desktop-results-history').disabled = false;
  }
}
function updateExecutionMode(mode) {
  if (mode.desktop && !executionMode.desktop) {
    if (nativeSavedView()) showDesktopResults();
    else setDesktopView('scan');
    $('desktop-navigation').hidden = false;
    $('desktop-results-nav').hidden = false;
    $('desktop-bar').hidden = false;
  }
  executionMode = mode;
  $('execution-seal').dataset.i18n = mode.desktop ? '데스크톱 검사' : mode.enabled ? '로컬 실행 가능' : '읽기 전용';
  $('refresh-note').dataset.i18n = mode.desktop ? '검사 보고서가 준비되면 자동으로 엽니다.' : mode.enabled ? '검사 후 결과 반영을 누르면 새 파일을 읽습니다.' : '새 파일을 반영하려면 서버를 다시 시작하세요.';
  $('snapshot-note').dataset.i18n = mode.desktop ? '자동 결과 반영 / 저장된 결과는 안전 판정이 아닙니다' : mode.enabled ? '명시적 결과 반영 / 저장된 결과는 안전 판정이 아닙니다' : '고정 스냅샷 / 브라우저 새로고침은 디스크를 다시 읽지 않습니다';
  for (const id of ['execution-seal', 'refresh-note', 'snapshot-note']) $(id).textContent = t($(id).dataset.i18n);
  updateSnapshotChrome();
}
async function applyExecutionCatalog(value, artifactId, _generation, projectKind) {
  catalogController?.abort();
  detailController?.abort();
  compareController?.abort();
  ++catalogRequest;
  ++catalogGeneration;
  ++detailRequest;
  ++compareRequest;
  comparisonPending = false;
  localComparison = null;
  savedComparison = null;
  $('comparison-content').replaceChildren();
  delete $('comparison-content').dataset.comparisonPage;
  chromeMessage('comparison-state', '');
  catalog = value;
  clearDetail();
  updateToolOptions();
  drawCatalog();
  updateSnapshotChrome();
  if (artifactId && catalog.artifacts.some((item) => item.id === artifactId)) {
    if (executionMode.desktop) showDesktopResults({ fresh: true });
    await selectArtifact(artifactId, { projectKind });
    if (executionMode.desktop && selectedId === artifactId) focusResults();
  }
}
async function loadCatalog() {
  const request = ++catalogRequest;
  const generation = catalogGeneration;
  catalogController?.abort();
  catalogController = new AbortController();
  setCatalogState('시작 스냅샷을 불러오는 중…');
  chromeMessage('live-status', '저장된 자료 목록을 불러오는 중입니다.');
  try {
    const value = await apiJson('/api/catalog', catalogController.signal);
    if (request !== catalogRequest || generation !== catalogGeneration || historyLoading) return;
    if (catalog && catalog.snapshot.createdAt !== value.snapshot.createdAt) await applyExecutionCatalog(value, null);
    else catalog = value;
    updateSnapshotChrome();
    updateToolOptions();
    drawCatalog();
    chromeMessage('live-status', '저장된 자료 {v0}개를 불러왔습니다.', { v0: visibleArtifacts().length });
    if (selectedId && !catalog.artifacts.some((item) => item.id === selectedId)) clearDetail('선택한 자료가 스냅샷에 없습니다.');
  } catch (error) {
    if (error.name === 'AbortError' || request !== catalogRequest || generation !== catalogGeneration || historyLoading) return;
    catalog = undefined;
    chromeMessage('snapshot-state', '스냅샷을 불러오지 못함');
    chromeMessage('catalog-counts', '목록을 불러오지 못했습니다.');
    $('artifact-list').replaceChildren();
    $('truncation').hidden = true;
    setCatalogState('{v0} 다시 시도할 수 있습니다.', true, () => ({ v0: t(error.message) }));
    chromeMessage('live-status', '목록 요청에 실패했습니다.');
    refreshRunOptions();
  }
}
function clearDetail(message = '목록에서 저장된 검사 또는 비교를 선택하세요.') {
  detailController?.abort();
  ++detailRequest;
  selectedId = null;
  activeRun = null;
  selectedArtifact = null;
  selectedDependencyId = null;
  savedComparison = null;
  allFindings = [];
  updateReportedPackages();
  delete desk().dataset.artifact;
  $('catalog-disclosure').open = true;
  chromeMessage('workspace-title', '검사 기록');
  resetFindingView();
  $('detail-content').replaceChildren();
  delete $('detail-content').dataset.comparisonPage;
  $('detail-state').hidden = false;
  chromeMessage('detail-state', message);
  drawCatalog();
}
function detailHeading(title, note) {
  const heading = el('div', 'block-heading');
  heading.append(el('h3', '', title), el('small', '', note));
  return heading;
}
function appendDefinitionGrid(parent, pairs) {
  const dl = el('dl', 'record-summary');
  for (const [label, value, klass, isPath] of pairs) dl.append(field(label, value, klass, isPath));
  parent.append(dl);
}
function provenanceBlock(parent, value, title = t('출처 및 실행 기록')) {
  const block = el('section', 'block');
  block.append(detailHeading(title, t('저장된 기록')));
  if (value === undefined) block.append(el('p', 'muted', t('출처 기록이 없습니다.')));
  else {
    const details = el('details');
    details.append(el('summary', '', t('기록 펼치기')));
    details.append(el('pre', 'mono', jsonText(value)));
    block.append(details);
  }
  parent.append(block);
}
function drawTools(parent, run) {
  const section = el('section', 'block');
  const tools = Array.isArray(run.tools) ? run.tools : [];
  section.append(detailHeading(t('도구 실행 범위'), t('{v0}개 도구 · 상태는 저장된 주장', { v0: tools.length })));
  const ul = el('ul', 'tool-list');
  for (const tool of tools) {
    const li = el('li');
    const heading = el('div', 'tool-row-heading');
    heading.append(el('span', 'mono', tool.id), el('span', '', toolStatusLabel(tool.status, locale)));
    if (tool.selected === false) heading.append(el('span', 'muted', t('선택 안 됨')));
    const details = el('details', 'tool-record');
    details.append(el('summary', '', t('저장된 실행 정보 펼치기')));
    details.append(el('pre', 'mono', jsonText(tool)));
    li.append(heading, details);
    ul.append(li);
  }
  section.append(ul);
  parent.append(section);
}
function pathDetails(value) {
  const path = compactPath(value);
  const details = el('details', 'path-details');
  details.append(el('summary', 'path-summary mono', path.summary || t('빈 경로')));
  details.append(el('pre', 'path-full mono', path.full));
  return details;
}
function findingLocation(location) {
  const content = el('div', 'finding-location');
  if (typeof location === 'string') content.append(pathDetails(location));
  else if (typeof location?.path === 'string') {
    content.append(pathDetails(location.path));
    if (Object.keys(location).some((key) => key !== 'path')) {
      const metadata = el('details');
      metadata.append(el('summary', '', t('위치 메타데이터')), el('pre', 'path-full mono', jsonText(location)));
      content.append(metadata);
    }
  } else {
    const details = el('details', 'path-details');
    details.append(el('summary', 'path-summary', t('위치 기록 펼치기')), el('pre', 'path-full mono', jsonText(location ?? {})));
    content.append(details);
  }
  return content;
}
function findingCell(label, className = '') {
  const cell = el('td', className);
  cell.setAttribute('role', 'cell');
  const name = el('span', 'finding-cell-label', label);
  name.setAttribute('aria-hidden', 'true');
  cell.append(name);
  return cell;
}
function resetFindingView() {
  searchableFindings = [];
  $('inbox-severity').replaceChildren();
  findingView = { query: '', severity: 'all', tool: 'all', page: 1, selectedIndex: null, locale };
  findingPage = 1;
  setReading('list');
  drawEvidence();
}
function drawFindingAction(finding, dependency) {
  const action = findingAction(finding, dependency);
  const section = el('section', 'evidence-field evidence-advisory');
  section.append(el('h4', '', t('다음 조치')));
  const source = toolName(finding.toolId);
  if (source) section.append(el('p', 'muted', t('{v0} 검사 결과를 바탕으로 안내합니다.', { v0: source })));
  const steps = el('ol', 'finding-action-steps');
  const check = el('li');
  const fix = el('li');
  check.append(el('strong', '', t('먼저 확인할 것')));
  fix.append(el('strong', '', t('권장 조치')));

  if (action.kind === 'dependency') {
    check.append(el('p', '', t('기록된 의존성 파일에서 패키지와 설치 버전을 확인하세요.')));
    fix.append(el('p', '', action.fixedVersion
      ? t('권고문의 수정 버전 {v0}을 기준으로 호환되는 버전으로 업데이트한 뒤 다시 검사하세요.', { v0: action.fixedVersion })
      : t('패키지의 보안 권고문에서 영향 범위와 수정 버전을 확인하세요.')));
    if (dependency.advisoryUrl) {
      const link = el('a', '', t('보안 권고문 보기'));
      link.href = dependency.advisoryUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      fix.append(link);
    }
  } else if (action.kind === 'php') {
    check.append(el('p', '', t('HTTP 헤더는 단서입니다. 서버에서 실제 PHP 버전과 배포판의 보안 패치 적용 여부를 확인하세요.')));
    if (finding.location?.url) check.append(el('p', 'mono', finding.location.url));
    fix.append(el('p', '', t('영향받는 설치로 확인되면 공급업체의 보안 업데이트를 적용한 뒤 패치 상태를 다시 확인하세요.')));
  } else {
    check.append(el('p', '', t('보고된 위치와 근거를 살펴보고, 이 문제가 프로젝트에 실제로 영향을 주는지 확인하세요.')));
    if (finding.location?.line) check.append(el('p', 'mono', t('보고된 줄 {v0}', { v0: finding.location.line })));
    if (action.kind === 'code') {
      fix.append(el('p', '', t('문제를 확인한 뒤 도구의 제안을 검토하고, 적용할 변경을 테스트한 후 다시 검사하세요.')));
      if (action.guidance) {
        fix.append(el('p', 'muted', t('도구가 제시한 수정 방향')), el('p', 'finding-action-guidance', action.guidance));
      }
      const changes = action.changes ?? (action.suggestion ? [{ code: action.suggestion }] : []);
      for (const { path, code } of changes) {
        fix.append(el('p', 'muted', t('도구가 제시한 코드')));
        if (path) fix.append(el('p', 'mono', path));
        fix.append(el('pre', 'mono', code));
      }
    } else {
      fix.append(el('p', '', t('저장된 결과에 구체적인 수정안이 없습니다. 원본 근거로 원인을 확인한 뒤 변경을 결정하세요.')));
    }
  }
  if (finding.verification === 'candidate') section.append(el('p', 'muted', t('검증 상태: 후보')));
  steps.append(check, fix);
  section.append(steps);
  return section;
}
function openFullEvidence(opener, guidance) {
  evidenceOpener = opener;
  setReading('evidence');
  const target = guidance ? $('evidence-content').querySelector('.evidence-advisory h4') : $('evidence-title');
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start', behavior: 'instant' });
}
const inboxText = (ko, en) => locale === 'ko' ? ko : en;
const inboxAdvisories = new Map([
  ['GHSA-35jh-r3h4-6jhm', ['템플릿 함수의 명령어 삽입', '이 버전의 템플릿 함수에 문제가 보고됐습니다. 앱에서 이 함수를 쓰는지 개발자와 확인하세요.']],
  ['GHSA-r5fr-rjxr-66jc', ['템플릿의 imports 키를 통한 코드 삽입', '템플릿의 imports 키 이름을 외부 입력으로 정하는 부분이 있는지 확인하세요.']],
  ['GHSA-29mw-wpgm-hmr9', ['정규식 처리로 인한 서비스 거부', '특정 입력을 처리할 때 앱이 느려질 수 있습니다. 영향을 받는 함수를 사용하는지 확인하세요.']],
  ['GHSA-xxjr-mmjv-4gpg', ['객체 속성 변경 시 프로토타입 오염', '객체 속성을 변경할 때 다른 객체에 영향을 줄 수 있습니다. 권고문에 나온 함수를 사용하는지 확인하세요.']],
]);
function inboxAdvisory(finding, dependency) {
  return dependency.name === 'lodash' ? inboxAdvisories.get(finding.vulnerabilityId || finding.ruleId) : undefined;
}
function inboxTitle(finding, dependency) {
  const original = finding.title ?? t('제목 미기록');
  return locale === 'ko' ? inboxAdvisory(finding, dependency)?.[0] ?? original : original;
}
function inboxIcon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'inbox-icon');
  const line = document.createElementNS(svg.namespaceURI, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}
function inboxAdvice(finding, dependency) {
  const action = findingAction(finding, dependency);
  if (action.kind === 'dependency') {
    if (action.fixedVersion) {
      const name = dependency.name;
      return inboxText(`개발자에게 ${name} 업데이트를 요청하세요. 이 항목의 수정 버전은 ${action.fixedVersion}입니다. 업데이트 후 앱 동작을 확인하고 다시 검사하세요.`,
        `Ask your developer to update ${name}. The advisory lists ${action.fixedVersion} as the fixed version for this issue. Test the app and scan again.`);
    }
    return inboxText('개발자와 함께 권고문에서 영향을 받는 버전과 수정 버전을 확인하세요. 호환되는 업데이트를 적용한 뒤 앱을 테스트하고 다시 검사하세요.',
      'Check the affected and fixed versions in the advisory with your developer. Apply a compatible update, test the app and scan again.');
  }
  if (action.kind === 'php') return t('HTTP 헤더는 단서입니다. 서버에서 실제 PHP 버전과 배포판의 보안 패치 적용 여부를 확인하세요.');
  if (action.kind === 'code') return t('문제를 확인한 뒤 도구의 제안을 검토하고, 적용할 변경을 테스트한 후 다시 검사하세요.');
  return t('저장된 결과에 구체적인 수정안이 없습니다. 원본 근거로 원인을 확인한 뒤 변경을 결정하세요.');
}
function inboxDeveloperNote(finding, dependency) {
  // Only include bounded package coordinates and public advisory IDs. Never copy
  // raw messages, code, file paths, URLs or other free-form scanner output.
  const safePackage = /^(?:@[\w.-]+\/)?[\w.-]{1,100}$/;
  const safeVersion = /^v?\d[\w.+-]{0,63}$/;
  const name = dependency.name?.length <= 150 && safePackage.test(dependency.name) ? dependency.name : '';
  const version = name && safeVersion.test(dependency.version) ? dependency.version : '';
  const fixedVersion = name && safeVersion.test(dependency.fixedVersion) ? dependency.fixedVersion : '';
  const id = finding.vulnerabilityId || finding.ruleId;
  const publicId = /^(?:GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}|(?:CVE|GO|PYSEC|RUSTSEC|OSV)-\d{4}-\d{1,12})$/.test(id) ? id : '';
  const source = ['osv', 'skillspector', 'codex-security', 'open-code-review', 'cloudflare', 'anthropic', 'php2shell'].includes(finding.toolId) && toolName(finding.toolId);
  const line = finding.location?.line;
  return [
    inboxText('보안 검사 결과 검토 요청', 'Security finding for review'),
    [source, severityName(findingSeverity(finding)), packageLabel({ name, version }), publicId].filter(Boolean).join(' · '),
    Number.isSafeInteger(line) && line > 0 ? t('보고된 줄 {v0}', { v0: line }) : '',
    finding.verification === 'candidate' ? t('검증 상태: 후보') : '',
    inboxAdvice(finding, { name, fixedVersion }),
  ].filter(Boolean).join('\n');
}
function inboxCopyControl(finding, dependency) {
  const wrapper = el('div', 'inbox-copy');
  const button = el('button', 'primary-button', inboxText('개발자에게 전달할 내용 복사', 'Copy summary for developer'));
  button.type = 'button';
  button.prepend(inboxIcon('M9 10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2z M5 16H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1'));
  const status = el('p');
  status.setAttribute('role', 'status');
  const note = el('textarea');
  note.readOnly = true;
  note.hidden = true;
  note.setAttribute('aria-label', inboxText('개발자에게 전달할 내용', 'Developer summary'));
  button.addEventListener('click', async () => {
    note.value = inboxDeveloperNote(finding, dependency);
    note.hidden = false;
    note.classList.add('inbox-copy-pending');
    note.focus({ preventScroll: true });
    note.select();
    try {
      // A user-initiated selection copy also works with desktop permissions disabled.
      if (!document.execCommand?.('copy')) await navigator.clipboard.writeText(note.value);
      note.hidden = true;
      status.textContent = inboxText('복사했습니다.', 'Summary copied.');
      button.focus({ preventScroll: true });
    } catch {
      status.textContent = inboxText('자동 복사가 차단됐습니다. 아래 내용을 직접 복사하세요.', 'Copy was blocked. Copy the text below manually.');
    } finally {
      note.classList.remove('inbox-copy-pending');
    }
  });
  wrapper.append(button, status, note);
  return wrapper;
}
function inboxPreview(finding, dependency, summary) {
  const preview = el('article', 'evidence-preview');
  const source = el('div', 'inbox-source');
  source.append(severityBadge(finding), el('span', '', toolName(finding.toolId)));
  const heading = advisoryText(el('h3'), inboxTitle(finding, dependency));
  heading.tabIndex = -1;
  preview.append(source, heading);
  const path = typeof finding.location === 'string' ? finding.location : finding.location?.path;
  const filename = typeof path === 'string' ? path.split(/[\\/]/).at(-1) : '';
  const label = [packageLabel(dependency), filename].filter(Boolean).join('　·　');
  if (label) preview.append(el('p', 'evidence-package', label));
  const advice = el('section', 'inbox-advice');
  const guidance = el('button', 'evidence-view-guidance', inboxText('먼저 할 일', 'What to do first'));
  guidance.type = 'button';
  guidance.title = t('조치 안내 보기');
  guidance.prepend(inboxIcon('M3 6l2 2 4-4 M3 16l2 2 4-4 M13 6h8 M13 12h8 M13 18h8'));
  guidance.addEventListener('click', () => openFullEvidence('.evidence-view-guidance', true));
  advice.append(guidance, el('p', '', inboxAdvice(finding, dependency)));
  if (finding.verification === 'candidate') advice.append(el('p', 'inbox-candidate', t('검증 상태: 후보')));
  preview.append(advice, el('h4', '', inboxText('왜 확인해야 하나요?', 'Why review this?')));
  const reason = locale === 'ko' && inboxAdvisory(finding, dependency)?.[1];
  const fallback = finding.toolId === 'osv'
    ? inboxText('보고된 패키지 버전이 앱에서 실제로 사용되는지, 권고문의 영향 조건에 해당하는지 개발자와 확인하세요.',
      'Check whether the app uses the reported package version and whether the advisory applies.')
    : t('보고된 위치와 근거를 살펴보고, 이 문제가 프로젝트에 실제로 영향을 주는지 확인하세요.');
  preview.append(advisoryText(el('p', 'evidence-excerpt'), reason || summary || fallback));
  const details = el('button', 'evidence-view-details', inboxText('원문과 발견 근거', 'Original finding and evidence'));
  details.type = 'button';
  details.append(inboxIcon('M9 6l6 6-6 6'));
  details.addEventListener('click', () => openFullEvidence('.evidence-view-details', false));
  preview.append(details, inboxCopyControl(finding, dependency));
  return preview;
}
function drawEvidence() {
  const parent = $('evidence-content');
  parent.replaceChildren();
  const finding = allFindings[findingView.selectedIndex];
  if (!finding) {
    parent.append(el('p', 'evidence-empty empty-state', t('목록에서 항목을 선택하면 저장된 근거를 확인할 수 있습니다.')));
    return;
  }
  const dependency = findingPackage(finding);
  const title = finding.title ?? t('제목 미기록');
  const label = packageLabel(dependency);
  const summary = [finding.description, finding.message]
    .filter((value) => typeof value === 'string')
    .map((value) => value.trim().split(/\r?\n\s*\r?\n|(?:```|~~~)/, 1)[0].trim())
    .find((value) => value);
  const excerpt = (limit) => summary.length > limit ? `${summary.slice(0, limit).replace(/\s+\S*$/, '').trimEnd()}…` : summary;
  if (executionMode.desktop) parent.append(inboxPreview(finding, dependency, summary && excerpt(220)));
  const article = el('article', executionMode.desktop ? 'evidence-record evidence-full' : 'evidence-record');
  const lead = el('div', 'evidence-lead');
  lead.append(severityBadge(finding), advisoryText(el('h3'), title));
  if (label) lead.append(el('p', 'evidence-package', label));
  if (finding.ruleId) lead.append(el('p', 'evidence-id mono', finding.ruleId));
  article.append(lead);

  if (summary) {
    const description = el('section', 'evidence-field evidence-description');
    description.append(el('h4', '', t('문제 설명')), advisoryText(el('p'), excerpt(480)));
    article.append(description);
  }
  const locations = el('section', 'evidence-field');
  locations.append(el('h4', '', t('위치')), findingLocation(finding.location));
  article.append(locations);
  article.append(drawFindingAction(finding, dependency));
  const raw = el('details', 'evidence-raw');
  raw.append(el('summary', '', t('원본 근거 및 메타데이터')));
  appendDefinitionGrid(raw, [
    [t('규칙 ID'), finding.ruleId ?? t('규칙 미기록')],
    [t('도구'), toolName(finding.toolId) ?? t('도구 미기록')], [t('검증'), verificationLabel(finding.verification, locale)],
  ]);
  const pieces = [
    [t('메시지'), finding.message], [t('설명'), finding.description], [t('추가 위치'), finding.locations],
    [t('별칭'), finding.aliases], [t('원본 레코드'), finding.sourceRecords], [t('증거'), finding.evidence],
    [t('조치'), finding.remediation], [t('실행 메타데이터'), finding.execution],
    [t('출처'), finding.provenance ?? finding.source], [t('참고 자료'), finding.references],
  ];
  for (const [label, value] of pieces) {
    if (value === undefined || value === null) continue;
    const block = el('section', 'evidence-field');
    block.append(el('h4', '', label), el('pre', 'mono', typeof value === 'string' ? value : jsonText(value)));
    raw.append(block);
  }
  article.append(raw);
  parent.append(article);
}
function selectFinding(index, keyboard) {
  listScroll = window.scrollY;
  listFocusIndex = index;
  evidenceOpener = undefined;
  findingView = transitionFindingView(searchableFindings, findingView, { selectedIndex: index });
  drawFindingRows();
  drawEvidence();
  setReading(executionMode.desktop ? 'preview' : 'evidence');
  if (executionMode.desktop) {
    const heading = $('evidence-content').querySelector('.evidence-preview h3');
    if (!wideResults()) heading?.scrollIntoView({ block: 'start', behavior: 'instant' });
    heading?.focus({ preventScroll: true });
  } else if (window.matchMedia('(max-width: 1120px)').matches) {
    $('evidence-panel').scrollIntoView({ block: 'start', behavior: 'instant' });
    $('evidence-back').focus({ preventScroll: true });
  } else if (keyboard) {
    document.querySelector(`.finding-select[data-finding-index="${index}"]`)?.focus({ preventScroll: true });
  }
}
function updateReportedPackages() {
  if (!executionMode.desktop) return;
  dependencyPage = 1;
  reportedPackages = reportedDependencyPackages(allFindings);
  drawDesktopBar();
  if (!dependencyMapAvailable(activeRun) && document.body.dataset.desktopView === 'dependencies') showDesktopResults();
  if (document.body.dataset.desktopView === 'dependencies') drawDesktopDependencies();
}
function openDependencyFinding(index) {
  showDesktopResults({ fresh: document.body.dataset.desktopResults === 'fresh' });
  const finding = allFindings[index];
  if (!filteredFindings.includes(finding)) {
    resetFindingView();
    const parent = $('detail-content');
    parent.replaceChildren();
    drawRun(parent, activeRun, selectedArtifact);
  }
  findingPage = Math.floor(filteredFindings.indexOf(finding) / 100) + 1;
  selectFinding(index);
}
const mapCopy = (ko, en) => locale === 'ko' ? ko : en;
function mapButton(text, icon, action) {
  const button = el('button', 'dependency-button', text);
  button.type = 'button';
  if (icon) button.prepend(uiIcon(icon));
  button.addEventListener('click', action);
  return button;
}

function drawDependencyCanvas(graph, matchesFor, roleFor, selectPackage) {
  const layout = layoutDependencyGraph(graph, {
    nodeWidth: 154, nodeHeight: 80, columnGap: 76, rowGap: graph.nodes.length <= 4 ? 90 : 36,
    margin: 26, arrowTipGap: 6, selectedId: selectedDependencyId,
  });
  const svgElement = (name, attrs = {}) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
    return element;
  };
  const height = Math.max(360, layout.height + 58);
  const svg = svgElement('svg', {
    class: 'dependency-graph', role: 'group', 'aria-label': t('Dependency graph accessible label'),
    viewBox: `0 0 ${layout.width} ${height}`, width: layout.width * (dependencyZoom ?? 1), height: height * (dependencyZoom ?? 1),
  });
  const defs = svgElement('defs');
  for (const suffix of ['', '-selected', '-workspace']) {
    const marker = svgElement('marker', {
      id: 'dependency-arrow' + suffix, viewBox: '-2 -2 12 12', refX: 8, refY: 4,
      markerWidth: 12, markerHeight: 16, preserveAspectRatio: 'none', markerUnits: 'userSpaceOnUse', orient: 'auto',
    });
    marker.append(svgElement('path', { d: layout.markerPath, class: 'dependency-arrow' + suffix }));
    defs.append(marker);
  }
  svg.append(defs);
  const drawing = svgElement('g', { transform: `translate(0 ${(height - layout.height + 58) / 2})` });
  const edgeLayer = svgElement('g', { class: 'dependency-edge-layer', 'aria-hidden': true });
  for (const edge of layout.edges.sort((a, b) => Number(a.selected) - Number(b.selected))) {
    const workspace = ['workspaceLink', 'workspaceMember'].includes(edge.relationship);
    const suffix = edge.selected ? '-selected' : workspace ? '-workspace' : '';
    const line = svgElement('path', {
      d: edge.path, 'marker-end': `url(#dependency-arrow${suffix})`,
      class: `dependency-edge dependency-edge-${edge.kind} dependency-edge-route-${edge.route} dependency-edge-type-${edge.relationship}${edge.selected ? ' selected' : ''}`,
    });
    const title = svgElement('title');
    title.textContent = workspace ? t('Workspace dependency') : edge.relationship === 'peerDependency'
      ? t('Peer dependency') : t(edge.kind === 'direct' ? 'Direct dependency' : 'Transitive dependency');
    line.append(title);
    edgeLayer.append(line);
  }
  drawing.append(edgeLayer);
  const columns = new Map();
  const project = { id: '.', name: projectName(activeRun), ...graph.root };
  for (const node of [project, ...graph.nodes]) {
    const root = node.id === '.';
    const { x, y, width, height, level } = layout.positions.get(node.id);
    const role = root ? mapCopy('내 프로젝트', 'My project') : roleFor(node);
    const label = role === t('No recorded parent relationship') ? t('Packages') : role;
    columns.set(level, { x, label: columns.has(level) && columns.get(level).label !== label ? t('Packages') : label });
    const host = svgElement('foreignObject', { x, y, width, height, overflow: 'visible' });
    const card = el(root ? 'div' : 'button', root ? 'dependency-root' : 'dependency-node');
    const row = el('span', 'dependency-node-row');
    row.append(el('strong', '', root && activeRun.projectKind === 'demo' ? projectName(activeRun) : node.name));
    card.title = `${packageLabel(node)}\n${node.path ?? node.id}`;
    if (!root) {
      const count = matchesFor(node).length;
      if (count) row.append(el('span', 'dependency-node-count', mapCopy(`${count}건`, String(count))));
      card.type = 'button';
      card.classList.toggle('selected', node.id === selectedDependencyId);
      card.classList.toggle('dependency-workspace-node', ['workspace', 'workspace-link'].includes(node.kind));
      card.setAttribute('aria-pressed', String(node.id === selectedDependencyId));
      card.setAttribute('aria-label', [packageLabel(node), node.path ?? node.id, role, count && t('발견 항목 {v0}건', { v0: count })].filter(Boolean).join(' · '));
      card.addEventListener('click', () => selectPackage(node.id));
    }
    card.append(row, el('span', 'dependency-version', node.version || t('Version not recorded')));
    host.append(card);
    drawing.append(host);
  }
  for (const { x, label } of columns.values()) {
    const title = svgElement('text', { class: 'dependency-column', x: x + layout.nodeWidth / 2, y: 39, 'text-anchor': 'middle' });
    title.textContent = label;
    svg.append(title);
  }
  svg.append(drawing);
  const canvas = el('div', 'dependency-canvas');
  const scroll = el('div', 'dependency-graph-scroll');
  const zoom = el('div', 'dependency-zoom');
  const minus = mapButton('−', null, () => resize(-1));
  const reset = mapButton('', null, () => { dependencyZoom = 1; resize(); });
  const plus = mapButton('+', null, () => resize(1));
  const fit = mapButton(mapCopy('전체 보기', 'Fit to view'), 'maximize', () => { dependencyZoom = null; resize(); });
  minus.setAttribute('aria-label', mapCopy('축소', 'Zoom out'));
  plus.setAttribute('aria-label', mapCopy('확대', 'Zoom in'));
  reset.title = mapCopy('100%로 재설정', 'Reset to 100%');
  const hint = el('p', 'dependency-scroll-hint', t('Dependency graph scroll hint'));
  hint.hidden = true;
  hint.setAttribute('role', 'status');
  zoom.append(minus, reset, plus, fit);
  scroll.append(svg);
  canvas.append(scroll, zoom);
  const resize = (step = 0) => {
    if (!scroll.clientWidth) return;
    const auto = Math.min(1, scroll.clientWidth / layout.width, scroll.clientHeight / height);
    const scale = dependencyZoom === undefined ? Math.max(.82, auto) : dependencyZoom ?? auto;
    if (step) dependencyZoom = Math.max(.1, Math.min(3, Math.round((scale + step * .2) * 100) / 100));
    const next = dependencyZoom ?? scale;
    svg.setAttribute('width', String(layout.width * next));
    svg.setAttribute('height', String(height * next));
    reset.textContent = `${Math.round(next * 100)}%`;
    minus.disabled = next <= .1;
    plus.disabled = next >= 3;
    hint.hidden = scroll.scrollWidth <= scroll.clientWidth + 1;
  };
  dependencyGraphResizeObserver = new ResizeObserver(() => resize());
  dependencyGraphResizeObserver.observe(scroll);
  return [canvas, hint];
}

function drawDesktopDependencies() {
  dependencyGraphResizeObserver?.disconnect();
  dependencyGraphResizeObserver = undefined;
  const parent = $('desktop-dependency-content');
  parent.replaceChildren();
  const mode = $('dependency-modes');
  mode.replaceChildren();
  if (!activeRun) return;
  const graph = dependencyGraphView(activeRun.dependencyGraph, { query: dependencyQuery, scope: dependencyScope });
  const available = graph.status !== 'unavailable';
  const listMode = graph.tooLarge || dependencyListOpen;
  const byPackage = new Map(reportedPackages.filter((entry) => entry.ecosystem === 'npm' && entry.version)
    .map((entry) => [JSON.stringify([entry.name, entry.version]), entry.findingIndices]));
  const matchesFor = (node) => byPackage.get(JSON.stringify([node.name, node.version])) ?? [];
  const direct = new Set(graph.allEdges.filter((edge) => edge.from === '.').map((edge) => edge.to));
  const incomingIds = new Set(graph.allEdges.map((edge) => edge.to));
  const roleFor = (node) => t(direct.has(node.id) ? 'Direct dependency' : incomingIds.has(node.id) ? 'Transitive dependency' : 'No recorded parent relationship');
  const selectPackage = (id) => {
    selectedDependencyId = id;
    dependencyRelationPage = { incoming: 1, outgoing: 1 };
    dependencyDetailOpen = { incoming: false, outgoing: false, vulnerabilities: false };
    drawDesktopDependencies();
    const selected = parent.querySelector('.dependency-node.selected, .dependency-graph-list [aria-pressed="true"]');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    parent.querySelector('.dependency-detail')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
  if (available) {
    for (const [list, label, icon] of [[false, mapCopy('지도', 'Map'), 'network'], [true, mapCopy('목록', 'List'), 'list']]) {
      const button = mapButton(label, icon, () => {
        dependencyListOpen = list;
        drawDesktopDependencies();
        mode.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      });
      button.setAttribute('aria-pressed', String(listMode === list));
      button.disabled = !list && graph.tooLarge;
      mode.append(button);
    }
    const counts = el('p', 'dependency-totals');
    const file = graph.lockfiles?.[0]?.path;
    const source = file ? mapCopy(`${file} 기준`, `From ${file}`) : '';
    counts.append(el('span', '', mapCopy(`패키지 ${graph.totalNodes}개`, `${graph.totalNodes} package${graph.totalNodes === 1 ? '' : 's'}`)),
      el('span', '', mapCopy(`관계 ${graph.totalEdges}개`, `${graph.totalEdges} relationship${graph.totalEdges === 1 ? '' : 's'}`)));
    if (source) counts.append(el('span', '', source));
    parent.append(counts);
  }
  if (graph.status !== 'complete') {
    parent.append(el('h3', 'dependency-status-title', t(available ? 'Dependency graph partial' : 'Dependency graph unavailable')));
    if (!available) parent.append(el('p', 'dependency-state-note', t(activeRun.dependencyGraph ? 'Dependency graph unavailable detail' : 'Dependency graph not saved')));
  }
  const coverage = el('details', 'dependency-coverage');
  coverage.append(el('summary', '', mapCopy('기록 범위와 제한', 'Scope and limitations')));
  const coverageBody = el('div', 'dependency-coverage-body');
  const scopeField = el('div', 'dependency-coverage-field');
  scopeField.append(el('h4', '', t('Graph scope')), el('p', '', t('Dependency Map scope')));
  coverageBody.append(scopeField);
  if (graph.lockfiles?.length) {
    coverageBody.append(el('h4', 'dependency-coverage-label', t('Lockfiles')));
    const lockfiles = el('ul', 'dependency-lockfiles');
    lockfiles.setAttribute('aria-label', t('Lockfiles'));
    for (const file of graph.lockfiles) lockfiles.append(el('li', '', `${file.path} · ${t('Lockfile version')} ${file.lockfileVersion ?? t('Unknown')}`));
    coverageBody.append(lockfiles);
  }
  if (graph.limitations?.length) {
    coverageBody.append(el('h4', 'dependency-coverage-label', t('Limitations')));
    for (const limitation of graph.limitations) coverageBody.append(el('p', 'dependency-notice', t(limitation)));
  }
  coverage.append(coverageBody);
  const mapLayout = el('div', 'dependency-map-layout');
  const mapMain = el('div', 'dependency-map-main');
  const detailPanel = el('aside', 'dependency-detail-panel');
  detailPanel.setAttribute('aria-label', t('Selected package details'));
  mapLayout.append(mapMain, detailPanel);

  const controls = el('div', 'dependency-controls');
  const searchLabel = el('label', 'dependency-search');
  searchLabel.append(uiIcon('search'));
  const search = el('input');
  search.id = 'dependency-search-input'; search.type = 'search'; search.value = dependencyQuery; search.autocomplete = 'off';
  searchLabel.htmlFor = search.id;
  search.placeholder = t('Search packages');
  search.setAttribute('aria-label', t('Search packages'));
  search.addEventListener('input', (event) => {
    if (event.isComposing) return;
    const cursor = search.selectionStart;
    dependencyQuery = search.value; dependencyListPage = 1; selectedDependencyId = null; drawDesktopDependencies();
    const nextSearch = $('dependency-search-input'); nextSearch?.focus({ preventScroll: true });
    if (cursor !== null) nextSearch?.setSelectionRange(cursor, cursor);
  });
  searchLabel.append(search);
  const scopeLabel = el('label', 'dependency-filter');
  const scopeSelect = el('select');
  scopeSelect.setAttribute('aria-label', t('Relationship scope'));
  for (const [value, label] of [['all', 'All relationships'], ['direct', 'Direct dependencies'], ['transitive', 'Transitive dependencies']]) {
    const option = el('option', '', t(label)); option.value = value; scopeSelect.append(option);
  }
  scopeSelect.value = dependencyScope;
  scopeSelect.addEventListener('change', () => {
    dependencyScope = scopeSelect.value; dependencyListPage = 1;
    selectedDependencyId = null; drawDesktopDependencies();
    parent.querySelector('.dependency-filter select')?.focus({ preventScroll: true });
  });
  scopeLabel.append(scopeSelect);
  controls.append(searchLabel, scopeLabel);
  if (available) parent.append(controls);
  const reports = el('div', 'dependency-reports');
  parent.append(reports);
  if (available && graph.nodes.length) {
    parent.append(mapLayout);
    const graphPage = pageItems(graph.nodes, dependencyListPage);
    dependencyListPage = graphPage.page;
    const candidates = listMode ? graphPage.items : graph.nodes;
    const selected = candidates.find((node) => node.id === selectedDependencyId)
      ?? candidates.find((node) => matchesFor(node).length) ?? candidates[0];
    if (selectedDependencyId !== selected.id) {
      selectedDependencyId = selected.id;
      dependencyRelationPage = { incoming: 1, outgoing: 1 };
      dependencyDetailOpen = { incoming: false, outgoing: false, vulnerabilities: false };
    }
    if (graph.tooLarge) mapMain.append(el('p', 'dependency-notice dependency-fallback-note', t('Dependency graph relation fallback')));
    if (!listMode) {
      mapMain.append(...drawDependencyCanvas(graph, matchesFor, roleFor, selectPackage));
    } else {
      const packageList = el('ul', 'dependency-graph-list');
      packageList.setAttribute('aria-label', t('Dependency package list'));
      for (const node of graphPage.items) {
        const row = el('li');
        const button = el('button', 'quiet-button dependency-package-row');
        const packageName = el('span', 'dependency-row-name', node.name);
        const packageVersion = el('span', 'dependency-row-version', node.version || t('Version not recorded'));
        const packagePath = el('span', 'dependency-row-path mono', node.path ?? node.id);
        button.append(packageName, packageVersion, packagePath);
        button.type = 'button'; button.setAttribute('aria-pressed', String(selectedDependencyId === node.id));
        button.addEventListener('click', () => selectPackage(node.id));
        row.append(button); packageList.append(row);
      }
      mapMain.append(packageList);
      if (graphPage.pages > 1) drawPager(mapMain, graphPage, (number) => { dependencyListPage = number; drawDesktopDependencies(); });
    }

    const detail = el('section', 'dependency-detail'); detail.setAttribute('aria-live', 'polite');
    const packageHeading = el('div', 'dependency-detail-heading');
    packageHeading.append(el('h3', '', selected.name), el('span', 'dependency-role', roleFor(selected)));
    detail.append(packageHeading, el('p', 'dependency-selected-version', selected.version || t('Version not recorded')));
    const field = (label, value) => {
      const item = el('div', 'dependency-attribute');
      item.append(el('span', '', label), el('strong', '', value));
      detail.append(item);
    };
    const relationshipNames = {
      dependency: 'Dependency relationship', devDependency: 'Development dependency', optionalDependency: 'Optional dependency',
      peerDependency: 'Peer dependency', workspaceLink: 'Workspace dependency', workspaceMember: 'Workspace membership',
    };
    const drawRelations = (direction) => {
      const incoming = direction === 'incoming';
      const relationships = graph.allEdges.filter((edge) => incoming ? edge.to === selected.id : edge.from === selected.id);
      if (!relationships.length) {
        field(incoming ? t('Incoming relationships') : mapCopy('이 패키지가 사용하는 패키지', 'Dependencies'), mapCopy('없음', 'None'));
        return;
      }
      if (incoming && relationships.length === 1 && relationships[0].from === '.' && relationships[0].relationship === 'dependency') {
        field(mapCopy('사용하는 프로젝트', 'Used by project'), graph.root?.name || projectName(activeRun));
        return;
      }
      const section = el('details', 'dependency-relations');
      section.open = dependencyDetailOpen[direction];
      section.addEventListener('toggle', () => { dependencyDetailOpen[direction] = section.open; });
      section.append(el('summary', '', t(incoming ? 'Parent packages count' : 'Dependency packages count', { v0: relationships.length })));
      const page = pageItems(relationships, dependencyRelationPage[direction]);
      dependencyRelationPage[direction] = page.page;
      const list = el('ul', 'dependency-relations-list');
      for (const edge of page.items) {
        const otherId = incoming ? edge.from : edge.to;
        const other = otherId === '.' ? graph.root : graph.allNodes.find((node) => node.id === otherId);
        if (!other) continue;
        const item = el('li');
        const label = otherId === '.' ? el('span', 'dependency-relation-target') : el('button', 'quiet-button dependency-relation-target');
        const relationName = el('span', 'dependency-row-name', other.name);
        const relationVersion = el('span', 'dependency-row-version', other.version || t('Version not recorded'));
        const relationPath = el('span', 'dependency-row-path mono', other.path ?? other.id);
        label.append(relationName, relationVersion, relationPath);
        if (otherId !== '.') {
          label.type = 'button';
          label.addEventListener('click', () => {
            dependencyQuery = ''; dependencyScope = 'all';
            const index = graph.allNodes.findIndex((node) => node.id === otherId);
            dependencyListPage = Math.floor(Math.max(0, index) / 100) + 1;
            selectPackage(otherId);
          });
        }
        item.append(el('span', 'tag', t(relationshipNames[edge.relationship] ?? 'Unknown')), label);
        list.append(item);
      }
      section.append(list);
      if (page.pages > 1) drawPager(section, page, (number) => { dependencyRelationPage[direction] = number; dependencyDetailOpen[direction] = true; drawDesktopDependencies(); });
      detail.append(section);
    };
    drawRelations('incoming');
    field(mapCopy('패키지 위치', 'Package location'), selected.path ?? selected.id);
    drawRelations('outgoing');
    const matches = matchesFor(selected);
    if (matches.length) {
      const badges = el('div', 'dependency-severities');
      const counts = new Map();
      for (const index of matches) {
        const key = findingSeverity(allFindings[index]);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const key of Object.keys(severityKeys)) {
        if (counts.has(key)) badges.append(el('span', `severity-badge severity-${key}`, `${severityName(key)} ${counts.get(key)}`));
      }
      detail.append(badges);
      const vulnerabilityDetails = el('details', 'dependency-relations');
      vulnerabilityDetails.open = dependencyDetailOpen.vulnerabilities;
      vulnerabilityDetails.addEventListener('toggle', () => { dependencyDetailOpen.vulnerabilities = vulnerabilityDetails.open; });
      const action = el('summary', 'dependency-action', mapCopy(`발견 항목 ${matches.length}건 보기`, `View ${matches.length} finding${matches.length === 1 ? '' : 's'}`));
      action.append(uiIcon('arrow-right'));
      vulnerabilityDetails.append(action);
      const vulnerabilityList = el('ul', 'dependency-relations-list');
      for (const index of matches) {
        const finding = allFindings[index];
        const item = el('li');
        const button = advisoryText(el('button', 'quiet-button'), inboxTitle(finding, findingPackage(finding)));
        button.type = 'button'; button.addEventListener('click', () => openDependencyFinding(index));
        item.append(severityBadge(finding), button); vulnerabilityList.append(item);
      }
      vulnerabilityDetails.append(vulnerabilityList);
      detail.append(vulnerabilityDetails);
    } else detail.append(el('p', 'dependency-notice dependency-empty-vulnerabilities', t('No linked vulnerabilities')));
    detailPanel.append(detail);
  } else if (available) {
    parent.append(el('p', 'dependency-notice', t('No graph packages match')));
  }
  const footer = el('div', 'dependency-footer');
  if (available && graph.nodes.length && !listMode) {
    footer.append(el('p', '', mapCopy('화살표는 사용하는 쪽에서 필요한 패키지를 가리킵니다.', 'Arrows point from a project or package to its dependencies.')));
    if (graph.edges.some((edge) => ['workspaceLink', 'workspaceMember'].includes(edge.relationship))) {
      footer.append(el('span', 'dependency-workspace-key', t('Workspace dependency')));
    }
  }
  footer.append(coverage);
  parent.append(footer);
  if (!reportedPackages.length) {
    parent.append(el('p', 'dependency-empty-vulnerabilities', t('No reported vulnerable packages')));
    return;
  }
  const reportedDisclosure = el('div', 'dependency-reported-list');
  reportedDisclosure.id = 'dependency-reported-list';
  reportedDisclosure.hidden = available && !reportedPackagesOpen;
  const count = reportedPackages.length;
  const label = mapCopy(`발견 항목이 있는 패키지 ${count}개`, `${count} package${count === 1 ? '' : 's'} with findings`);
  if (available) {
    const toggle = mapButton(label, null, () => {
      reportedPackagesOpen = !reportedPackagesOpen;
      reportedDisclosure.hidden = !reportedPackagesOpen;
      toggle.setAttribute('aria-expanded', String(reportedPackagesOpen));
    });
    toggle.setAttribute('aria-expanded', String(reportedPackagesOpen));
    toggle.setAttribute('aria-controls', reportedDisclosure.id);
    controls.append(toggle);
  } else {
    reportedDisclosure.append(el('h3', '', label));
  }
  const page = pageItems(reportedPackages, dependencyPage);
  dependencyPage = page.page;
  const list = el('ul', 'dependency-list');
  for (const entry of page.items) {
    const record = el('li', 'dependency-record');
    record.append(el('h3', 'dependency-package', packageLabel(entry)));
    appendDefinitionGrid(record, [
      [t('생태계'), entry.ecosystem],
      [t('기록된 버전'), entry.version],
    ]);
    if (entry.sources.length) {
      const sources = el('ul', 'dependency-sources');
      sources.setAttribute('aria-label', t('기록된 출처'));
      for (const path of entry.sources) {
        const item = el('li');
        item.append(pathDetails(path));
        sources.append(item);
      }
      record.append(sources);
    }
    const findings = el('details', 'dependency-findings');
    const heading = el('summary', '', t('발견 항목 {v0}건', { v0: entry.findingIndices.length }));
    const findingsBody = el('div', 'dependency-findings-body');
    const renderFindings = (number) => {
      const current = pageItems(entry.findingIndices, number);
      const items = el('ul');
      for (const index of current.items) {
        const finding = allFindings[index];
        const item = el('li');
        const button = advisoryText(el('button', 'quiet-button'), inboxTitle(finding, findingPackage(finding)));
        button.type = 'button';
        button.addEventListener('click', () => openDependencyFinding(index));
        item.append(severityBadge(finding), button);
        items.append(item);
      }
      findingsBody.replaceChildren(items);
      if (current.pages > 1) drawPager(findingsBody, current, renderFindings);
    };
    findings.addEventListener('toggle', () => {
      if (findings.open && !findingsBody.hasChildNodes()) renderFindings(1);
    });
    findings.append(heading, findingsBody);
    record.append(findings);
    list.append(record);
  }
  reportedDisclosure.append(list);
  if (page.pages > 1) drawPager(reportedDisclosure, page, (number) => { dependencyPage = number; reportedPackagesOpen = true; drawDesktopDependencies(); });
  reports.append(reportedDisclosure);
}
function drawPager(parent, info, onPage) {
  const pager = el('div', 'pager');
  pager.append(el('span', '', t('{v0}개 결과 · {v1} / {v2}쪽 · 한 번에 최대 100개', { v0: info.total, v1: info.page, v2: info.pages })));
  const actions = el('div', 'pager-actions');
  const previous = el('button', 'page-button', t('이전'));
  previous.type = 'button';
  previous.disabled = info.page <= 1;
  previous.addEventListener('click', () => {
    onPage(info.page - 1);
    const buttons = parent.querySelectorAll('.pager .page-button');
    (buttons[0]?.disabled ? buttons[1] : buttons[0])?.focus();
  });
  const next = el('button', 'page-button', t('다음'));
  next.type = 'button';
  next.disabled = info.page >= info.pages;
  next.addEventListener('click', () => {
    onPage(info.page + 1);
    const buttons = parent.querySelectorAll('.pager .page-button');
    (buttons[1]?.disabled ? buttons[0] : buttons[1])?.focus();
  });
  actions.append(previous, next);
  pager.append(actions);
  parent.append(pager);
}
function drawFindingRows() {
  const section = $('finding-section');
  if (!section) return;
  const info = pageItems(filteredFindings, findingPage, 100);
  findingPage = info.page;
  findingView.page = info.page;
  const tbody = section.querySelector('tbody');
  tbody.replaceChildren();
  for (const finding of info.items) {
    const row = el('tr');
    row.setAttribute('role', 'row');
    const content = findingCell(t('항목 / 근거'), 'finding-cell--primary');
    const index = allFindings.indexOf(finding);
    row.dataset.selected = String(index === findingView.selectedIndex);
    const select = el('button', 'finding-select');
    const dependency = findingPackage(finding);
    const label = [packageLabel(dependency), executionMode.desktop && (finding.vulnerabilityId || finding.ruleId)].filter(Boolean).join('　·　');
    const title = executionMode.desktop ? inboxTitle(finding, dependency) : finding.title ?? t('제목 미기록');
    select.append(advisoryText(el('span', 'finding-title'), title));
    if (label) select.append(el('span', 'finding-package', label));
    select.type = 'button';
    select.dataset.findingIndex = String(index);
    select.setAttribute('aria-pressed', String(index === findingView.selectedIndex));
    select.setAttribute('aria-controls', 'evidence-panel');
    select.addEventListener('click', (event) => selectFinding(index, event.detail === 0));
    content.append(select);
    const severity = findingCell(t('심각도'), 'finding-cell--severity');
    severity.append(severityBadge(finding));
    row.append(content, severity);
    tbody.append(row);
  }
  const empty = section.querySelector('.finding-empty');
  empty.hidden = info.total > 0;
  empty.textContent = allFindings.length === 0
    ? t('이 실행에는 저장된 발견 항목이 없습니다.')
    : t('현재 검색·필터와 일치하는 항목이 없습니다. 조건을 변경하거나 결과 필터를 초기화하세요.');
  const pager = section.querySelector('.pager');
  if (pager) pager.remove();
  if (info.pages > 1) drawPager(section, info, (page) => {
    findingView = transitionFindingView(searchableFindings, findingView, { page });
    findingPage = findingView.page;
    if (executionMode.desktop && wideResults()) {
      findingView.selectedIndex = allFindings.indexOf(filteredFindings[(findingPage - 1) * 100]);
      drawEvidence();
    }
    drawFindingRows();
  });
  const count = section.querySelector('.block-heading small');
  if (count) count.textContent = info.total === allFindings.length ? '' : t('{v1}건 중 {v0}건 표시', { v0: info.total, v1: allFindings.length });
}
function drawFindings(parent, run) {
  const section = el('section', 'block');
  section.id = 'finding-section';
  const findingTools = (run.findings ?? []).map((finding) => finding.toolId);
  const selectedTools = executionMode.desktop ? (run.tools ?? []).filter((tool) => tool.selected !== false).map((tool) => tool.id) : [];
  const tools = [...new Set([...findingTools, ...selectedTools].filter(Boolean))].sort();
  const controls = el('div', 'finding-controls');
  const searchLabel = el('label', 'filters-label', t('검색'));
  const search = document.createElement('input');
  search.type = 'search'; search.placeholder = t('패키지, 제목, 권고문 ID'); search.setAttribute('aria-label', t('검사 결과 검색'));
  search.value = findingView.query; search.id = 'finding-search';
  if (executionMode.desktop) {
    search.placeholder = inboxText('패키지, 제목 또는 권고문 ID', 'Package, title or advisory ID');
    searchLabel.replaceChildren(inboxIcon('M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M16 16l6 6'));
  }
  searchLabel.append(search);
  const severityLabel = el('label', 'filters-label', t('심각도'));
  const severity = document.createElement('select');
  severity.setAttribute('aria-label', t('심각도 필터'));
  for (const [value, title] of [['all', t('전체')], ...Object.keys(severityKeys).map((key) => [key, severityName(key)])]) {
    const option = document.createElement('option'); option.value = value; option.textContent = title; severity.append(option);
  }
  severity.value = findingView.severity; severity.id = 'finding-severity';
  if (executionMode.desktop) {
    severity.options[0].textContent = inboxText('모든 심각도', 'All severities');
    severityLabel.replaceChildren();
  }
  severityLabel.append(severity);
  const toolLabel = el('label', 'filters-label', t('도구 ID'));
  const toolSelect = document.createElement('select'); toolSelect.setAttribute('aria-label', t('도구 ID 필터'));
  const all = document.createElement('option'); all.value = 'all'; all.textContent = t('전체'); toolSelect.append(all);
  for (const id of tools) { const option = document.createElement('option'); option.value = id; option.textContent = toolName(id); toolSelect.append(option); }
  toolSelect.value = findingView.tool; toolSelect.id = 'finding-tool';
  if (executionMode.desktop) {
    all.textContent = t('전체 도구');
    toolLabel.replaceChildren();
  }
  toolLabel.append(toolSelect);
  const reset = el('button', 'quiet-button filters-reset', t('결과 필터 초기화'));
  reset.type = 'button';
  controls.append(searchLabel, severityLabel);
  if (tools.length > 1) {
    controls.classList.add('has-tool-filter');
    controls.append(toolLabel);
  }
  controls.append(reset);
  const active = el('div', 'active-filters');
  active.setAttribute('aria-label', t('적용 중인 결과 필터'));
  section.append(detailHeading(t('발견 항목'), ''));
  if (!executionMode.desktop && findingTools.length) section.append(el('p', 'muted', t('치명적·높음 항목부터 검토하고, 후보는 실제 영향 여부를 먼저 확인하세요.')));
  section.append(controls, active);
  const scroll = el('div', 'table-scroll');
  const table = el('table', 'finding-table');
  table.setAttribute('role', 'table');
  table.setAttribute('aria-label', t('저장된 발견 항목'));
  const thead = document.createElement('thead');
  thead.setAttribute('role', 'rowgroup');
  const tr = document.createElement('tr');
  tr.setAttribute('role', 'row');
  const order = executionMode.desktop ? inboxText('심각도 높은 순 ↓', 'Severity ↓') : t('심각도');
  for (const heading of [t('발견 항목'), order]) {
    const th = el('th', '', heading);
    th.scope = 'col';
    th.setAttribute('role', 'columnheader');
    tr.append(th);
  }
  thead.append(tr);
  const tbody = document.createElement('tbody');
  tbody.setAttribute('role', 'rowgroup');
  table.append(thead, tbody); scroll.append(table); section.append(scroll);
  const empty = el('p', 'finding-empty notice');
  empty.hidden = true;
  section.append(empty);
  parent.append(section);
  allFindings = sortFindingsBySeverity(run.findings);
  // Keep the scanner's original title available for search in both languages.
  searchableFindings = allFindings.map((finding, index) => ({
    ...finding, index,
    title: [finding.title, finding.vulnerabilityId, executionMode.desktop && inboxAdvisory(finding, findingPackage(finding))?.[0]].filter(Boolean).join(' '),
  }));
  const apply = () => {
    active.replaceChildren();
    const conditions = [
      [t('검색'), search.value.trim()], [t('심각도'), severity.value === 'all' ? '' : severityName(severity.value)], [t('도구'), toolSelect.value === 'all' ? '' : toolName(toolSelect.value)],
    ].filter(([, value]) => value);
    for (const [label, value] of conditions) active.append(el('span', 'filter-chip', `${label}: ${value}`));
    active.hidden = reset.hidden = !conditions.length;
    findingView = transitionFindingView(searchableFindings, findingView, { query: search.value, severity: severity.value, tool: toolSelect.value });
    filteredFindings = filterFindings(searchableFindings, findingView).map(({ index }) => allFindings[index]);
    if (executionMode.desktop && wideResults() && findingView.selectedIndex === null && filteredFindings.length) {
      findingView.selectedIndex = allFindings.indexOf(filteredFindings[(findingView.page - 1) * 100]);
      setReading('preview');
    }
    findingPage = findingView.page;
    drawFindingRows();
    drawEvidence();
    if (findingView.selectedIndex === null) setReading('list');
  };
  search.addEventListener('input', apply);
  severity.addEventListener('change', apply);
  toolSelect.addEventListener('change', apply);
  reset.addEventListener('click', () => {
    search.value = ''; severity.value = 'all'; toolSelect.value = 'all';
    apply();
    search.focus();
  });
  apply();
}
function drawRun(parent, run, artifact) {
  const result = el('div', 'run-result');
  const top = el('div', 'run-context');
  const demo = run.projectKind === 'demo';
  const savedExample = executionMode.desktop && run.id === starterExampleId;
  if (demo || savedExample) {
    const banner = el('section', 'scan-result-example');
    banner.append(
      el('h3', '', t(demo ? '예제 검사 결과' : '저장된 예제 보고서')),
      el('p', '', t(demo ? '앱과 함께 제공된 예제 코드에서 발견한 문제입니다.' : '이 보고서는 설명용으로 만든 예제입니다. 새 검사를 실행한 결과가 아닙니다.')),
    );
    if (executionMode.desktop) {
      const next = el('button', 'quiet-button', t('이제 내가 만든 앱 검사'));
      next.type = 'button';
      next.addEventListener('click', () => showDesktopScan({ folderGuide: true }));
      banner.append(next);
    }
    top.append(banner);
  }
  const overview = el('div', 'run-overview');
  const runSummary = el('div', 'run-summary');
  const heading = el('div', 'section-heading');
  heading.append(el('h3', '', projectName(run)), safeStatusStamp(run.status));
  const selectedTools = (run.tools ?? []).filter((tool) => tool.selected !== false);
  const usedTools = selectedTools.filter((tool) => tool.status !== 'skipped');
  const findings = Array.isArray(run.findings) ? run.findings : [];
  const total = t('발견 항목 {v0}건', { v0: findings.length });
  const names = usedTools.map((tool) => toolName(tool.id)).filter(Boolean).join(', ');
  runSummary.append(heading, el('p', '', names && !executionMode.desktop ? `${names} · ${total}` : total));
  if (executionMode.desktop) {
    $('workspace-title').textContent = !findings.length && run.status !== 'completed'
      ? inboxText('검사를 완료하지 못했습니다', 'Scan incomplete')
      : inboxText(`검토할 문제 ${findings.length}건`, `${findings.length} ${findings.length === 1 ? 'issue' : 'issues'} to review`);
    const completed = selectedTools.filter((tool) => tool.status === 'completed').length;
    const complete = run.status === 'completed' && selectedTools.length && completed === selectedTools.length;
    const status = complete ? inboxText(`선택한 도구 ${completed}개 완료`, completed === 1 ? '1 selected tool completed' : `All ${completed} selected tools completed`) : t(runStatusLabel(run.status));
    const stamp = el('strong', complete ? 'inbox-complete' : 'inbox-incomplete', status);
    if (complete) stamp.prepend(inboxIcon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M8 12l3 3 5-6'));
    const date = new Date(run.endedAt || run.startedAt);
    const time = Number.isFinite(date.getTime()) && date.toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const context = [complete && names, time].filter(Boolean).join('　·　');
    overview.append(stamp);
    if (context) overview.append(el('span', '', '·　' + context));
  } else overview.append(runSummary);
  const counts = new Map();
  for (const finding of findings) {
    const severity = findingSeverity(finding);
    counts.set(severity, (counts.get(severity) ?? 0) + 1);
  }
  const severitySummary = el('ul', 'severity-summary');
  for (const severity of Object.keys(severityKeys)) {
    if (!counts.has(severity)) continue;
    const item = el('li', 'severity-summary-item');
    item.dataset.severity = severity;
    item.append(el('span', '', severityName(severity)), el('strong', '', counts.get(severity)));
    severitySummary.append(item);
  }
  if (executionMode.desktop) $('inbox-severity').replaceChildren(...severitySummary.children);
  else if (counts.size) overview.append(severitySummary);
  top.append(overview);
  if (executionMode.desktop) {
    const nextStep = run.status === 'failed'
      ? '검사를 완료하지 못했습니다. 검사 세부 정보를 확인한 뒤 연결과 폴더를 점검하고 다시 실행하세요.'
      : findings.length ? ''
        : run.status === 'completed' ? '검사한 범위에서 발견한 문제가 없습니다. 패키지가 업데이트되면 다시 검사하세요.' : '';
    if (nextStep) top.append(el('p', 'scan-result-advice', t(nextStep)));
  }
  if (executionMode.desktop && selectedTools.length && (run.status !== 'completed' || selectedTools.some((tool) => tool.status !== 'completed'))) {
    const coverage = el('ul', 'run-tool-coverage');
    coverage.setAttribute('aria-label', t('도구 실행 범위'));
    for (const tool of selectedTools) {
      const item = el('li', 'tag', `${toolName(tool.id)} · ${toolStatusLabel(tool.status, locale)}`);
      if (['failed', 'missing', 'skipped'].includes(tool.status)) item.classList.add('alert');
      coverage.append(item);
    }
    top.append(coverage);
  }
  const metadata = el('details', 'run-metadata');
  metadata.append(el('summary', '', t('검사 세부 정보')));
  const pairs = [
    [t('실행 ID'), run.id], [t('자료 ID'), artifact.id], [t('자료 SHA-256'), artifact.sha256], [t('대상 경로'), run.target?.path, '', true], [t('리비전'), run.target?.revision ?? t('기록 없음')],
    [t('작업 트리'), run.target?.dirty === true ? t('변경 있음') : run.target?.dirty === false ? t('변경 없음') : t('상태 미기록')],
    [t('시작'), run.startedAt], [t('종료'), run.endedAt],
    [t('저장된 발견 행'), run.findings?.length ?? 0], [t('결과 의미'), run.status === 'completed' ? t('실행 완료 · 안전 확인이 아님') : run.status === 'partial' ? t('부분 완료 · 범위가 제한됨') : t('실패 · 결과 범위 제한')],
  ];
  appendDefinitionGrid(metadata, pairs);
  drawTools(metadata, run);
  const imported = (run.tools ?? []).some((item) => item.status === 'imported');
  if (imported) top.append(el('p', 'notice', t('가져온 결과 · 로컬 실행 아님')));
  if (run.status === 'partial') top.append(el('p', 'notice', t('부분 실행입니다. 누락되거나 제한된 검사 범위를 확인하세요.')));
  if (run.verification === undefined && run.verificationPassed === undefined) metadata.append(el('p', 'muted', t('보고됨 · 검증 수준 미기록')));
  metadata.append(el('p', 'muted', t('SAVED RUN · 원본 검사 재실행 안 함')));
  provenanceBlock(metadata, run.provenance ?? run.source);
  top.append(metadata);
  result.append(top);
  parent.append(result);
  if (!executionMode.desktop || findings.length) drawFindings(result, run);
}
function comparisonTable(parent, entries, page, onPage) {
  const info = pageItems(entries ?? [], page, 100);
  const scroll = el('div', 'table-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', t('비교 항목 표 · 가로로 스크롤할 수 있습니다'));
  const table = el('table', 'comparison-table');
  const head = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const title of [t('범주'), t('ID / 정체성'), t('전'), t('후'), t('이유')]) {
    const th = el('th', '', title);
    th.scope = 'col';
    hr.append(th);
  }
  head.append(hr);
  const body = document.createElement('tbody');
  for (const entry of info.items) {
    const row = el('tr');
    row.append(el('td', '', t(categoryLabel(entry.category))));
    const identity = el('td');
    identity.append(el('span', 'mono', entry.id), el('br'), el('span', 'muted', t('{v0} · {v1}', { v0: entry.identityMethod ?? t('방법 미기록'), v1: entry.identity ?? '' })));
    row.append(identity);
    row.append(snapshotCell(entry.before), snapshotCell(entry.after));
    row.append(el('td', 'mono', (entry.reasons ?? []).join(', ') || t('이유 기록 없음')));
    body.append(row);
  }
  table.append(head, body); scroll.append(table); parent.append(scroll);
  drawPager(parent, info, onPage);
}
function snapshotCell(value) {
  const td = el('td');
  if (!value) { td.textContent = '—'; return td; }
  td.append(el('span', 'mono', t('{v0} · {v1} · {v2}', { v0: value.severity ?? 'unknown', v1: value.ruleId ?? t('규칙 미기록'), v2: verificationLabel(value.verification, locale) })));
  const details = el('details'); details.append(el('summary', '', value.title ?? t('상세 기록')));
  details.append(el('pre', 'mono', jsonText(value)));
  td.append(details);
  return td;
}
function drawComparison(parent, comparison, originLabel, inputs = undefined) {
  const c = comparison;
  const section = el('section', 'block');
  section.append(detailHeading(t('비교 판독'), originLabel));
  const gate = c.gate ?? {};
  const banner = el('div', `gate-banner ${gate.exitCode === 1 ? 'fail' : gate.exitCode === 2 ? 'unknown' : ''}`);
  banner.append(el('strong', '', t(gateLabel(gate.exitCode))), el('span', 'mono', t('failOn {v0} · 종료 코드 {v1}', { v0: gate.failOn ?? t('기록 없음'), v1: gate.exitCode ?? '—' })));
  section.append(banner);
  if (inputs) {
    const hashes = el('p', 'muted mono', t('기준 자료 SHA-256 {v0} · 현재 자료 SHA-256 {v1}', { v0: inputs.baseline?.sha256 ?? t('기록 없음'), v1: inputs.current?.sha256 ?? t('기록 없음') }));
    section.append(hashes);
  }
  const baseline = c.baseline ?? {};
  const current = c.current ?? {};
  appendDefinitionGrid(section, [
    [t('기준 실행'), baseline.id], [t('기준 대상'), baseline.target?.path, '', true], [t('기준 리비전'), baseline.target?.revision ?? t('기록 없음')],
    [t('기준 작업 트리'), baseline.target?.dirty === true ? t('변경 있음') : baseline.target?.dirty === false ? t('변경 없음') : t('상태 미기록')],
    [t('현재 실행'), current.id], [t('현재 대상'), current.target?.path, '', true], [t('현재 리비전'), current.target?.revision ?? t('기록 없음')],
    [t('현재 작업 트리'), current.target?.dirty === true ? t('변경 있음') : current.target?.dirty === false ? t('변경 없음') : t('상태 미기록')],
    [t('기준 상태'), t(runStatusLabel(baseline.status))], [t('현재 상태'), t(runStatusLabel(current.status))],
    [t('게이트 위반'), gate.violations?.length ?? 0], [t('판단 불명'), gate.unknown?.length ?? 0], [t('비교 범위'), c.status === 'complete' ? t('완료') : t('불완전 · 범위 부족')],
  ]);
  if (baseline.provenance !== undefined || current.provenance !== undefined) {
    provenanceBlock(section, { baseline: baseline.provenance, current: current.provenance }, t('기준 및 현재 출처'));
  }
  const counts = el('div', 'category-grid');
  for (const category of ['new', 'regressed', 'existing', 'resolved', 'unobserved']) {
    const item = el('div', 'category-count');
    item.append(el('strong', '', c.counts?.[category] ?? 0), el('span', '', t(categoryLabel(category))));
    counts.append(item);
  }
  section.append(counts);
  section.append(el('p', 'muted', t('새로 관측은 도입 증명이 아닙니다. 완료 검사에서 더 이상 보이지 않는 항목도 수정 증명이 아닙니다. 후보 항목은 비교 게이트에 포함될 수 있으며 계속 후보로 표시됩니다.')));
  if (Array.isArray(c.coverage)) {
    const cov = el('section', 'block');
    cov.append(detailHeading(t('도구 범위'), t('{v0}개 기록', { v0: c.coverage.length })));
    const ul = el('ul', 'tool-list');
    for (const entry of c.coverage) {
      const li = el('li');
      const heading = el('div', 'tool-row-heading');
      heading.append(el('span', 'mono', entry.toolId), el('span', '', entry.reasons?.length ? entry.reasons.join(', ') : t('제한 사유 기록 없음')));
      const details = el('details', 'tool-record');
      details.append(el('summary', '', t('기준·현재 도구 메타데이터 펼치기')));
      details.append(el('pre', 'mono', jsonText({ baseline: entry.baseline, current: entry.current })));
      li.append(heading, details);
      ul.append(li);
    }
    cov.append(ul); section.append(cov);
  }
  if (Array.isArray(c.notices) && c.notices.length) {
    const notice = el('ul', 'muted');
    for (const item of c.notices) notice.append(el('li', '', item));
    section.append(notice);
  }
  const entriesBlock = el('section', 'block');
  entriesBlock.append(detailHeading(t('비교 항목'), t('{v0}개 저장 결과', { v0: c.entries?.length ?? 0 })));
  section.append(entriesBlock);
  const pageOwner = parent.closest('#detail-content, #comparison-content') ?? parent;
  const entryPage = Number(pageOwner.dataset.comparisonPage || 1);
  const renderEntries = (page) => {
    entriesBlock.replaceChildren(detailHeading(t('비교 항목'), t('{v0}개 저장 결과', { v0: c.entries?.length ?? 0 })));
    pageOwner.dataset.comparisonPage = String(pageItems(c.entries, page).page);
    comparisonTable(entriesBlock, c.entries, page, (next) => renderEntries(next));
  };
  renderEntries(entryPage);
  parent.append(section);
}
function drawComparisonSummary(parent, comparison) {
  const section = el('section', 'block');
  section.append(detailHeading(t('저장된 비교'), t('저장된 비교 · 원본 검사 재검증 안 함')));
  appendDefinitionGrid(section, [
    [t('기준 실행 ID'), comparison.baseline?.id], [t('기준 대상'), comparison.baseline?.target?.path, '', true], [t('기준 상태'), t(runStatusLabel(comparison.baseline?.status))],
    [t('현재 실행 ID'), comparison.current?.id], [t('현재 대상'), comparison.current?.target?.path, '', true], [t('현재 상태'), t(runStatusLabel(comparison.current?.status))],
  ]);
  parent.append(section);
  drawComparison(section, comparison, t('저장된 비교 · 원본 검사 재검증 안 함'));
}
async function selectArtifact(id, { projectKind } = {}) {
  detailController?.abort();
  detailController = new AbortController();
  const request = ++detailRequest;
  const generation = catalogGeneration;
  selectedId = id;
  activeRun = null;
  dependencyQuery = '';
  dependencyScope = 'all';
  selectedDependencyId = null;
  dependencyListPage = 1;
  dependencyRelationPage = { incoming: 1, outgoing: 1 };
  dependencyListOpen = false;
  dependencyZoom = undefined;
  dependencyDetailOpen = { incoming: false, outgoing: false, vulnerabilities: false };
  reportedPackagesOpen = false;
  savedComparison = null;
  selectedArtifact = null;
  allFindings = [];
  updateReportedPackages();
  resetFindingView();
  $('detail-content').replaceChildren();
  delete $('detail-content').dataset.comparisonPage;
  $('detail-state').hidden = false;
  chromeMessage('detail-state', '저장 자료를 여는 중…');
  drawCatalog();
  chromeMessage('live-status', '선택한 저장 자료를 여는 중입니다.');
  try {
    const value = await apiJson(`/api/artifacts/${id}`, detailController.signal);
    if (request !== detailRequest || generation !== catalogGeneration) return;
    $('detail-state').hidden = true;
    const parent = $('detail-content');
    parent.replaceChildren();
    const artifact = value.artifact;
    selectedArtifact = artifact;
    if (artifact.kind === 'run' && value.run) {
      const run = projectKind === 'demo' ? { ...value.run, projectKind } : value.run;
      activeRun = run;
      desk().dataset.artifact = 'run';
      $('catalog-disclosure').open = false;
      chromeMessage('workspace-title', executionMode.desktop ? '검토할 문제' : '보안 받은편지함');
      drawRun(parent, activeRun, artifact);
      updateReportedPackages();
      if (allFindings.length && !executionMode.desktop && window.matchMedia('(min-width: 1121px)').matches) {
        findingView = transitionFindingView(searchableFindings, findingView, { selectedIndex: 0 });
        drawFindingRows();
        drawEvidence();
      }
      chromeMessage('live-status', '{v0} 검사 결과를 표시했습니다.', () => ({ v0: projectName(run) }));
    } else if (artifact.kind === 'comparison' && value.comparison) {
      savedComparison = value.comparison;
      desk().dataset.artifact = 'comparison';
      $('catalog-disclosure').open = true;
      chromeMessage('workspace-title', '저장 비교');
      drawComparisonSummary(parent, value.comparison);
      chromeMessage('live-status', '저장된 비교를 표시했습니다. 원본 검사를 재검증하지 않았습니다.');
    } else {
      $('detail-state').hidden = false;
      chromeMessage('detail-state', artifact.error?.message ?? '자료를 표시할 수 없습니다.');
    }
  } catch (error) {
    if (error.name === 'AbortError' || request !== detailRequest || generation !== catalogGeneration) return;
    $('detail-state').hidden = false;
    chromeMessage('detail-state', '{v0} 다시 목록에서 선택해 재시도하세요.', () => ({ v0: t(error.message) }));
    chromeMessage('live-status', '저장 자료를 열지 못했습니다.');
  }
}
async function compareSelected() {
  const baseline = $('baseline-select').value;
  const current = $('current-select').value;
  if (!baseline || !current) return;
  compareController?.abort();
  compareController = new AbortController();
  const request = ++compareRequest;
  const generation = catalogGeneration;
  comparisonPending = true;
  updateComparisonControls();
  chromeMessage('comparison-state', '비교 중…');
  $('comparison-content').replaceChildren();
  localComparison = null;
  delete $('comparison-content').dataset.comparisonPage;
  chromeMessage('live-status', '저장된 두 실행을 비교하고 있습니다.');
  try {
    const params = new URLSearchParams({ baseline, current, failOn: $('fail-on').value });
    const value = await apiJson(`/api/compare?${params}`, compareController.signal);
    if (request !== compareRequest || generation !== catalogGeneration) return;
    $('comparison-content').replaceChildren();
    localComparison = value;
    drawComparison($('comparison-content'), value.comparison, t('메모리 비교 · 저장되지 않음'), value.inputs);
    chromeMessage('comparison-state', '대상 {v0} · 입력 자료 해시를 함께 표시', { v0: value.comparison.baseline?.target?.path ?? t('기록 없음') });
    chromeMessage('live-status', gateLabel(value.comparison.gate.exitCode));
  } catch (error) {
    if (error.name === 'AbortError' || request !== compareRequest || generation !== catalogGeneration) return;
    chromeMessage('comparison-state', '{v0} 실행을 다시 선택하고 재시도하세요.', () => ({ v0: t(error.message) }));
    chromeMessage('live-status', '비교 요청에 실패했습니다.');
  } finally {
    if (request === compareRequest && generation === catalogGeneration) {
      comparisonPending = false;
      updateComparisonControls();
    }
  }
}

function applyLanguage() {
  drawDesktopBar();
  document.documentElement.lang = locale;
  document.title = t('Security Scan Hub / 개발자 워크벤치');
  for (const [id, { key, values }] of chromeMessages) $(id).textContent = t(key, typeof values === 'function' ? values() : values);
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) node.placeholder = t(node.dataset.i18nPlaceholder);
  for (const node of document.querySelectorAll('[data-i18n-aria]')) node.setAttribute('aria-label', t(node.dataset.i18nAria));
}
$('language-select').addEventListener('change', () => {
  locale = $('language-select').value === 'en' ? 'en' : 'ko';
  findingView = transitionFindingView(searchableFindings, findingView, { locale });
  const reading = desk().dataset.reading;
  const scroll = window.scrollY;
  const savedPage = $('detail-content').dataset.comparisonPage;
  applyLanguage();
  if (catalog) {
    updateSnapshotChrome();
    drawCatalog();
  }
  if (activeRun) {
    $('detail-content').replaceChildren();
    chromeMessage('workspace-title', executionMode.desktop ? '검토할 문제' : '보안 받은편지함');
    drawRun($('detail-content'), activeRun, selectedArtifact);
  } else if (savedComparison) {
    $('detail-content').replaceChildren();
    $('detail-content').dataset.comparisonPage = savedPage || '1';
    chromeMessage('workspace-title', '저장 비교');
    drawComparisonSummary($('detail-content'), savedComparison);
  }
  if (localComparison) {
    $('comparison-content').replaceChildren();
    drawComparison($('comparison-content'), localComparison.comparison, t('메모리 비교 · 저장되지 않음'), localComparison.inputs);
    chromeMessage('comparison-state', '대상 {v0} · 입력 자료 해시를 함께 표시', { v0: localComparison.comparison.baseline?.target?.path ?? t('기록 없음') });
  }
  drawEvidence();
  if (document.body.dataset.desktopView === 'dependencies') drawDesktopDependencies();
  executionView?.render();
  setReading(reading);
  window.scrollTo({ top: scroll, behavior: 'instant' });
});
$('evidence-back').addEventListener('click', () => {
  if (executionMode.desktop && desk().dataset.reading === 'evidence') {
    setReading('preview');
    $('evidence-content').querySelector(evidenceOpener ?? '.evidence-preview h3')?.focus();
    return;
  }
  setReading('list');
  if (executionMode.desktop) {
    findingView = transitionFindingView(searchableFindings, findingView, { selectedIndex: null });
    drawFindingRows();
    drawEvidence();
  }
  const button = document.querySelector(`.finding-select[data-finding-index="${listFocusIndex}"]`);
  (button ?? $('workspace-title')).focus({ preventScroll: true });
  window.scrollTo({ top: listScroll, behavior: 'instant' });
});

$('reload').addEventListener('click', () => {
  if (executionMode.desktop && document.body.dataset.desktopResults === 'history') return loadDesktopHistory();
  return loadCatalog();
});
$('catalog-filters').addEventListener('submit', (event) => event.preventDefault());
for (const id of ['catalog-search', 'kind-filter', 'status-filter', 'tool-filter']) $(id).addEventListener(id === 'catalog-search' ? 'input' : 'change', drawCatalog);
$('catalog-reset').addEventListener('click', () => {
  $('catalog-search').value = '';
  for (const id of ['kind-filter', 'status-filter', 'tool-filter']) $(id).value = 'all';
  drawCatalog();
  $('catalog-search').focus();
});
$('compare-button').addEventListener('click', compareSelected);
for (const id of ['baseline-select', 'current-select']) $(id).addEventListener('change', updateComparisonControls);
chromeMessage('detail-state', '목록에서 저장된 검사 또는 비교를 선택하세요.');
chromeMessage('workspace-title', '검사 기록');
$('desktop-nav-home').addEventListener('click', () => showDesktopScan({ resume: true }));
$('desktop-nav-results').addEventListener('click', () => {
  if (!selectedId) return loadDesktopHistory({ focus: true });
  showDesktopResults({ fresh: document.body.dataset.desktopResults === 'fresh' });
  focusResults();
});
for (const id of ['desktop-nav-tools', 'desktop-ready-badge']) $(id).addEventListener('click', () => {
  setDesktopView('tools');
  $('tools-page-title')?.focus();
});
$('map-history').addEventListener('click', () => loadDesktopHistory({ focus: true }));
$('desktop-nav-dependencies').addEventListener('click', showDesktopDependencies);
$('desktop-new-scan').addEventListener('click', () => showDesktopScan());
for (const id of ['desktop-saved-results', 'desktop-results-history']) $(id).addEventListener('click', () => loadDesktopHistory({ focus: true }));
async function loadNativeSavedView() {
  await loadCatalog();
  if (executionMode.desktop && explicitExample()) {
    const example = visibleArtifacts().find(starterExample);
    if (example) {
      await selectArtifact(example.id);
      if (selectedId === example.id && $('detail-state').hidden) focusResults();
    }
  }
}
window.addEventListener('hashchange', () => {
  if (executionMode.desktop && nativeSavedView()) {
    showDesktopHistory();
    void loadNativeSavedView();
  }
});
executionView = initializeExecutionView({ document, window, getLocale: () => locale, applyCatalog: applyExecutionCatalog, onModeChange: updateExecutionMode });
applyLanguage();
drawEvidence();
void loadNativeSavedView().then(async () => {
  if (executionMode.desktop && await executionView.hasSavedRuns() && !nativeSavedView()
    && document.body.dataset.desktopView === 'scan' && !selectedId) await loadDesktopHistory();
});
