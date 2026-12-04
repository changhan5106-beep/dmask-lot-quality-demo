import {
  demoLots,
  defectTypeLabels,
  createDemoLot,
  acknowledgeAlert,
  requestAdditionalInspection,
  recordInspectionResult,
  reconcileInspectionResults,
  closeInitial,
} from './workflow.mjs';

const storagePrefix = 'dmask-quality-demo-v1:';
const root = document.querySelector('#app');
const stageLabel = document.querySelector('#current-stage-label');
const stageHint = document.querySelector('#current-stage-hint');
let currentLotId = new URLSearchParams(location.search).get('lot') || 'M03-L02';
let state = loadState(currentLotId);

function loadState(lotId) {
  try {
    const raw = localStorage.getItem(storagePrefix + lotId);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved?.synthetic && saved.lotId === lotId) return saved;
    }
  } catch { /* 손상된 교육용 상태는 새 시연 상태로 시작 */ }
  return createDemoLot(lotId);
}

function persist() {
  try { localStorage.setItem(storagePrefix + currentLotId, JSON.stringify(state)); }
  catch { /* 브라우저가 파일 주소의 저장소를 제한해도 이번 탭에서 시연 가능 */ }
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function number(value) { return new Intl.NumberFormat('ko-KR').format(value); }
function getStage() {
  if (state.status === 'ALERTED') return 1;
  if (state.status === 'ALERT_ACKNOWLEDGED') return 2;
  if (state.status === 'INSPECTION_REQUESTED') return 3;
  if (state.status === 'RESULT_RECORDED' && state.reconciliation?.status !== 'MATCHED') return 3;
  return 4;
}
function getStageCopy() {
  const stage = getStage();
  const labels = ['경보 확인', '추가 검사 요청', '두 기록 맞추기', '초기 마감'];
  const hints = ['경보 숫자는 교육용 예시입니다. 실제 품질 판단에는 쓰지 마세요.', '검사 수량과 이유를 적으세요. 실제 표본 수는 품질 담당자가 정해야 합니다.', '검사 담당자 기록과 반장 확인값을 맞춰 보세요.', '두 기록이 모두 맞으면 교육용 초기 마감을 남기세요.'];
  return [labels[stage - 1], hints[stage - 1]];
}

function statusText(lotId) {
  const lotState = lotId === currentLotId ? state : loadState(lotId);
  const map = {
    ALERTED: ['미확인', 'open'],
    ALERT_ACKNOWLEDGED: ['경보 확인', 'open'],
    INSPECTION_REQUESTED: ['검사 요청', 'open'],
    RESULT_RECORDED: [lotState.reconciliation?.status === 'MISMATCH' ? '결과 불일치' : '결과 대조', 'open'],
    INITIALLY_CLOSED: ['초기 마감', 'done'],
  };
  return map[lotState.status] ?? ['미확인', 'open'];
}

function makeStep(number, label, index, current) {
  const cls = index < current ? 'complete' : index === current ? 'active' : '';
  const mark = index < current ? '✓' : number;
  return `<div class="step ${cls}"><span class="step-number">${mark}</span><span>${label}</span></div>`;
}

function defectFields(values = { seal: 4, shape: 3, visual: 3 }, prefix = 'count') {
  return Object.entries(defectTypeLabels).map(([key, label]) => `
    <div class="field"><label for="${prefix}-${key}">${label}</label><input id="${prefix}-${key}" name="${prefix}-${key}" type="number" min="0" step="1" value="${Number(values[key] ?? 0)}" required /></div>
  `).join('');
}

function defectSummary(values = {}) {
  return Object.entries(defectTypeLabels).map(([key, label]) => `${label} ${number(values[key] ?? 0)}개`).join(' · ');
}

function renderLotList() {
  return demoLots.map((lot) => {
    const [label, statusClass] = statusText(lot.lotId);
    return `<button class="lot-option ${lot.lotId === currentLotId ? 'selected' : ''}" type="button" data-action="select-lot" data-lot="${lot.lotId}">
      <span class="lot-row"><span class="lot-name">${lot.lotId}</span><span class="status-chip ${statusClass}">${label}</span></span>
      <span class="lot-meta"><span>${lot.month} · ${number(lot.productionQty)}개 생산</span><span>불량 ${lot.defectRatePct.toFixed(1)}%</span></span>
    </button>`;
  }).join('');
}

function renderAlert() {
  const lot = state.lot;
  return `<section class="alert-card">
    <div class="alert-copy">
      <h3>이 로트에 추가 확인이 필요합니다</h3>
      <p><b>${lot.lotId}</b>의 합성 불량률은 ${lot.defectRatePct.toFixed(1)}%입니다. 시연 기준보다 높아 추가 검사를 요청하도록 만들었습니다. 실제 경보 기준은 현장 불량 정의와 충분한 검사 자료를 확인한 뒤 정해야 합니다.</p>
      <p class="alert-source">${state.alert.source} · 생산 ${number(lot.productionQty)}개 · 합성 불량 ${number(lot.defectQty)}개</p>
      ${state.status === 'ALERTED' ? '<div class="alert-actions"><button class="button button-primary" type="button" data-action="ack">경보 확인</button></div>' : `<div class="alert-actions"><span class="status-label complete"><i></i>${escapeHtml(state.acknowledgedBy)} 확인</span></div>`}
    </div>
    <div class="risk-score"><span>시연 위험점수</span><strong>${state.alert.riskScore}</strong><em>${state.alert.riskBand}</em></div>
  </section>`;
}

function renderRequestCard(stage) {
  const req = state.inspectionRequest;
  let content = '';
  if (state.status === 'ALERT_ACKNOWLEDGED') {
    content = `<form id="request-form" class="workflow-form">
      <div class="form-grid">
        <div class="field"><label for="requested-qty">추가 검사 요청 수량</label><input id="requested-qty" name="requestedQty" type="number" min="1" max="${state.lot.productionQty}" value="200" required /></div>
        <div class="field"><label for="requestor">요청자</label><input id="requestor" name="requestedBy" value="교육용 현장반장" required /></div>
        <div class="field full"><label for="request-reason">요청 사유</label><textarea id="request-reason" name="reason" required>경보 로트 추가 표본검사로 위험도 확인</textarea></div>
      </div>
      <div class="form-error" id="request-error"></div>
      <div class="form-actions"><span class="form-hint">요청 수량은 시연용입니다. 실제로 몇 개를 검사할지는 품질 담당자가 정해야 합니다.</span><button class="button button-primary" type="submit">추가 검사 요청</button></div>
    </form>`;
  } else if (req) {
    content = `<div class="summary-line"><span>요청 수량 <b>${number(req.requestedQty)}개</b></span><span>요청자 <b>${escapeHtml(req.requestedBy)}</b></span><span>사유 <b>${escapeHtml(req.reason)}</b></span></div>`;
  } else {
    content = '<p class="form-hint">먼저 위 경보를 확인하면 검사 요청을 등록할 수 있습니다.</p>';
  }
  const cls = stage === 2 ? 'current' : state.inspectionRequest ? 'done' : 'locked';
  return `<section class="workflow-card ${cls}"><div class="workflow-card-header"><span class="workflow-icon">2</span><h3>추가 검사 요청</h3><span>${req ? '요청 완료' : stage === 2 ? '입력 필요' : '대기'}</span></div>${content}</section>`;
}

function renderResultCard(stage) {
  const result = state.inspectorResult;
  const reconciliation = state.reconciliation;
  let content = '';
  if (state.status === 'INSPECTION_REQUESTED') {
    content = `<form id="result-form" class="workflow-form">
      <div class="form-grid three">
        <div class="field"><label for="inspected-qty">실제 검사 수량</label><input id="inspected-qty" name="inspectedQty" type="number" min="0" value="${state.inspectionRequest.requestedQty}" required /></div>
        <div class="field"><label for="defect-qty">총 불량 수량</label><input id="defect-qty" name="defectQty" type="number" min="0" value="10" required /></div>
        <div class="field"><label for="inspector">검사 담당자</label><input id="inspector" name="inspector" value="교육용 검사담당" required /></div>
        ${defectFields(undefined, 'insp')}
      </div>
      <div class="form-error" id="result-error"></div>
      <div class="form-actions"><span class="form-hint">유형별 수량 합계가 총 불량 수량 및 요청 수량과 맞아야 저장됩니다.</span><button class="button button-primary" type="submit">검사결과 기록</button></div>
    </form>`;
  } else if (result && !reconciliation) {
    content = `<div class="comparison-grid">
      <div class="comparison-box"><h4>검사 담당자가 센 수량</h4><div class="summary-line"><span>검사 <b>${number(result.inspectedQty)}개</b></span><span>총 불량 <b>${number(result.defectQty)}개</b></span></div><p class="form-hint">${defectSummary(result.defectCounts)}</p></div>
      <form id="reconcile-form" class="comparison-box"><h4>반장이 다시 센 수량</h4>
        <div class="form-grid"><div class="field"><label for="checked-qty">재확인 수량</label><input id="checked-qty" name="checkedQty" type="number" min="0" value="${result.inspectedQty}" required /></div><div class="field"><label for="checked-defect-qty">재확인 총 불량</label><input id="checked-defect-qty" name="checkedDefectQty" type="number" min="0" value="${result.defectQty}" required /></div><div class="field full"><label for="checker">확인자</label><input id="checker" name="checkedBy" value="교육용 반장 확인" required /></div>${defectFields(result.defectCounts, 'check')}</div>
        <div class="form-error" id="reconcile-error"></div><div class="form-actions"><span class="form-hint">확인값을 바꾸면 두 기록이 다른 상황도 연습할 수 있습니다.</span><button class="button button-primary" type="submit">두 기록 맞춰 보기</button></div>
      </form>
    </div>`;
  } else if (result && reconciliation) {
    const mismatch = reconciliation.status === 'MISMATCH';
    content = `<div class="comparison-grid">
      <div class="comparison-box"><h4>검사 담당자가 센 수량</h4><div class="summary-line"><span>검사 <b>${number(result.inspectedQty)}개</b></span><span>총 불량 <b>${number(result.defectQty)}개</b></span></div><p class="form-hint">${defectSummary(result.defectCounts)}</p></div>
      <div class="comparison-box"><h4>반장이 다시 센 수량</h4><div class="summary-line"><span>확인 <b>${number(reconciliation.checkedQty)}개</b></span><span>총 불량 <b>${number(reconciliation.defectQty)}개</b></span></div><p class="form-hint">${defectSummary(reconciliation.defectCounts)}</p><p class="form-hint">확인자: ${escapeHtml(reconciliation.checkedBy)}</p></div>
    </div>
    <div class="comparison-result ${mismatch ? 'mismatch' : 'matched'}"><span class="result-icon">${mismatch ? '!' : '✓'}</span><div><strong>${mismatch ? '두 기록이 다릅니다. 초기 마감할 수 없습니다.' : '두 사람의 검사 결과가 같습니다.'}</strong><br />${mismatch ? '검사 수량, 총 불량 수, 불량 종류를 다시 확인하고 고쳐 주세요.' : '요청한 검사 수량과 불량 수, 불량 종류가 모두 같습니다.'}</div></div>
    ${mismatch ? `<form id="reconcile-form" class="comparison-box"><h4>확인값을 고치고 다시 맞춰 보기</h4><div class="form-grid three"><div class="field"><label for="checked-qty">재확인 수량</label><input id="checked-qty" name="checkedQty" type="number" min="0" value="${reconciliation.checkedQty}" required /></div><div class="field"><label for="checked-defect-qty">재확인 총 불량</label><input id="checked-defect-qty" name="checkedDefectQty" type="number" min="0" value="${reconciliation.defectQty}" required /></div><div class="field"><label for="checker">확인자</label><input id="checker" name="checkedBy" value="${escapeHtml(reconciliation.checkedBy)}" required /></div>${defectFields(reconciliation.defectCounts, 'check')}</div><div class="form-error" id="reconcile-error"></div><div class="form-actions"><span class="form-hint">고친 기록은 작업 이력에 남습니다.</span><button class="button button-secondary" type="submit">다시 맞춰 보기</button></div></form>` : ''}`;
  } else {
    content = '<p class="form-hint">추가 검사 요청 후 검사 결과를 입력할 수 있습니다.</p>';
  }
  const cls = stage === 3 ? 'current' : result ? 'done' : 'locked';
  const status = reconciliation?.status === 'MATCHED' ? '일치 확인' : reconciliation?.status === 'MISMATCH' ? '불일치' : result ? '결과 등록' : '대기';
  return `<section class="workflow-card ${cls}"><div class="workflow-card-header"><span class="workflow-icon">3</span><h3>추가 검사 결과 확인</h3><span>${status}</span></div>${content}</section>`;
}

function renderCloseCard(stage) {
  const close = state.initialClose;
  const allowed = state.reconciliation?.status === 'MATCHED';
  const decisionLabels = { NEXT_PROCESS: '다음 공정 진행', HOLD: '보류', QUALITY_REVIEW: '품질책임자 검토' };
  let content = '';
  if (close) {
    content = `<div class="comparison-result matched"><span class="result-icon">✓</span><div><strong>초기 마감 완료</strong><br />결정: ${decisionLabels[close.decision]} · 마감자: ${escapeHtml(close.closedBy)}${close.note ? `<br />기록: ${escapeHtml(close.note)}` : ''}</div></div>`;
  } else if (allowed) {
    content = `<div class="decision-note">결과 대조는 통과했습니다. 아래 선택은 교육용 초기 마감 기록이며 실제 품질 승인이나 출하 지시가 아닙니다.</div>
      <form id="close-form"><div class="form-grid"><div class="field"><label for="decision">초기 조치 결정</label><select id="decision" name="decision"><option value="HOLD">보류</option><option value="NEXT_PROCESS">다음 공정 진행</option><option value="QUALITY_REVIEW">품질책임자 검토</option></select></div><div class="field"><label for="closed-by">마감 담당자</label><input id="closed-by" name="closedBy" value="교육용 현장반장" required /></div><div class="field full"><label for="close-note">마감 메모</label><textarea id="close-note" name="note">검사 결과 일치 확인 후 교육용 초기 마감</textarea></div></div><div class="form-error" id="close-error"></div><div class="form-actions"><span class="form-hint">마감 후에는 이 로트의 실습 상태를 수정할 수 없습니다.</span><button class="button button-primary" type="submit">초기 마감 확정</button></div></form>`;
  } else {
    content = '<p class="form-hint">검사담당 기록과 반장 확인 결과가 일치해야 마감할 수 있습니다.</p>';
  }
  const cls = stage === 4 && !close ? 'current' : close ? 'done' : 'locked';
  return `<section class="workflow-card ${cls}"><div class="workflow-card-header"><span class="workflow-icon">4</span><h3>초기 마감</h3><span>${close ? '마감 완료' : allowed ? '마감 가능' : '결과 일치 후 가능'}</span></div>${content}</section>`;
}

function renderHistory() {
  return `<section class="panel history-panel"><div class="panel-heading"><div><h3>작업 이력</h3><p>경보부터 초기 마감까지 로트 단위로 기록됩니다.</p></div><span class="tiny-count">${state.history.length}개 이벤트</span></div><ol class="history-list">${[...state.history].reverse().map((item) => `<li class="history-item"><span class="history-dot">✓</span><span><span class="history-event">${escapeHtml(item.event)}</span><span class="history-detail">${escapeHtml(item.detail ?? '')}</span></span><span class="history-actor">${escapeHtml(item.actor)}</span></li>`).join('')}</ol></section>`;
}

function render() {
  const stage = getStage();
  const [label, hint] = getStageCopy();
  stageLabel.textContent = label;
  stageHint.textContent = hint;
  const isClosed = state.status === 'INITIALLY_CLOSED';
  const statusLabel = isClosed ? '초기 마감 완료' : state.reconciliation?.status === 'MISMATCH' ? '두 기록이 다름' : state.status === 'RESULT_RECORDED' && state.reconciliation?.status === 'MATCHED' ? '두 기록 일치' : `진행 ${stage}/4`;
  root.innerHTML = `<div class="workspace">
    <aside class="panel lot-panel"><div class="panel-heading"><div><h2>실습 로트</h2><p>교육용 로트를 골라 주세요</p></div><span class="tiny-count">6 LOTS</span></div><nav class="lot-list" aria-label="교육용 합성 로트 선택">${renderLotList()}</nav><p class="lot-note">월별 2개씩, 모두 6개인 교육용 합성 로트입니다. 불량·전력 수치는 D사의 실제 실적이 아닙니다.</p></aside>
    <section class="panel workbench"><div class="workbench-head"><div class="workbench-title"><h2>${state.lot.lotId} · 품질 확인 작업</h2><p>${state.lot.month} · 생산 ${number(state.lot.productionQty)}개 · 합성 불량 ${number(state.lot.defectQty)}개 (${state.lot.defectRatePct.toFixed(1)}%)</p></div><span class="status-label ${isClosed ? 'complete' : ''}"><i></i>${statusLabel}</span></div>
      <div class="stepper">${makeStep(1, '경보 확인', 1, stage)}${makeStep(2, '추가 검사 요청', 2, stage)}${makeStep(3, '두 기록 맞추기', 3, stage)}${makeStep(4, '초기 마감', 4, stage)}</div>
      ${renderAlert()}<div class="section-kicker">작업자 조치 흐름</div>${renderRequestCard(stage)}${renderResultCard(stage)}${renderCloseCard(stage)}
    </section>
  </div>${renderHistory()}<div class="toast" id="toast" role="status"></div>`;
}

function showError(id, error) {
  const box = document.querySelector(`#${id}`);
  if (!box) return;
  box.textContent = error.message;
  box.classList.add('visible');
}

function formObject(form) { return Object.fromEntries(new FormData(form).entries()); }
function parseCounts(data, prefix) {
  return Object.fromEntries(Object.keys(defectTypeLabels).map((key) => [key, Number(data[`${prefix}-${key}`])]));
}
function formNumber(data, name) { return Number(data[name]); }

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action], #reset-demo');
  if (!button) return;
  if (button.id === 'reset-demo') {
    try { for (const lot of demoLots) localStorage.removeItem(storagePrefix + lot.lotId); }
    catch { /* 저장소가 제한된 경우 현재 로트 상태만 새로 시작 */ }
    state = createDemoLot(currentLotId);
    persist();
    render();
    return;
  }
  if (button.dataset.action === 'select-lot') {
    currentLotId = button.dataset.lot;
    state = loadState(currentLotId);
    render();
    return;
  }
  if (button.dataset.action === 'ack') {
    try { state = acknowledgeAlert(state, { acknowledgedBy: '교육용 현장반장' }); persist(); render(); }
    catch (error) { window.alert(error.message); }
  }
});

document.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const data = formObject(form);
  try {
    if (form.id === 'request-form') {
      state = requestAdditionalInspection(state, { ...data, requestedQty: formNumber(data, 'requestedQty') });
    } else if (form.id === 'result-form') {
      state = recordInspectionResult(state, {
        inspectedQty: formNumber(data, 'inspectedQty'),
        defectQty: formNumber(data, 'defectQty'),
        defectCounts: parseCounts(data, 'insp'),
        inspector: data.inspector,
      });
    } else if (form.id === 'reconcile-form') {
      state = reconcileInspectionResults(state, {
        checkedQty: formNumber(data, 'checkedQty'),
        checkedDefectQty: formNumber(data, 'checkedDefectQty'),
        defectCounts: parseCounts(data, 'check'),
        checkedBy: data.checkedBy,
      });
    } else if (form.id === 'close-form') {
      state = closeInitial(state, data);
    }
    persist();
    render();
  } catch (error) {
    const errorIds = { 'request-form': 'request-error', 'result-form': 'result-error', 'reconcile-form': 'reconcile-error', 'close-form': 'close-error' };
    showError(errorIds[form.id], error);
  }
});

render();

