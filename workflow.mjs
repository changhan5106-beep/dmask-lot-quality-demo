export const demoLots = [
  { month: 'M01', lotId: 'M01-L01', productionQty: 500000, defectQty: 24500, defectRatePct: 4.9, runHours: 140, estimatedKwh: 14000 },
  { month: 'M01', lotId: 'M01-L02', productionQty: 500000, defectQty: 24500, defectRatePct: 4.9, runHours: 140, estimatedKwh: 14000 },
  { month: 'M02', lotId: 'M02-L01', productionQty: 500000, defectQty: 25000, defectRatePct: 5.0, runHours: 150, estimatedKwh: 15000 },
  { month: 'M02', lotId: 'M02-L02', productionQty: 500000, defectQty: 25000, defectRatePct: 5.0, runHours: 150, estimatedKwh: 15000 },
  { month: 'M03', lotId: 'M03-L01', productionQty: 500000, defectQty: 25500, defectRatePct: 5.1, runHours: 160, estimatedKwh: 16000 },
  { month: 'M03', lotId: 'M03-L02', productionQty: 500000, defectQty: 25500, defectRatePct: 5.1, runHours: 160, estimatedKwh: 16000 },
];

export const defectTypeLabels = {
  seal: '실링 불량',
  shape: '성형 불량',
  visual: '외관 불량',
};

const clone = (value) => structuredClone(value);
const allowedDecisions = new Set(['NEXT_PROCESS', 'HOLD', 'QUALITY_REVIEW']);

function assertNotClosed(state) {
  if (state.status === 'INITIALLY_CLOSED') throw new Error('초기 마감된 로트는 수정할 수 없습니다.');
}

function assertStatus(state, expected, message) {
  assertNotClosed(state);
  if (state.status !== expected) throw new Error(message);
}

function validCount(value, label) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label}은(는) 0 이상의 정수여야 합니다.`);
}

function sumDefects(defectCounts) {
  const entries = Object.entries(defectCounts ?? {});
  if (!entries.length) throw new Error('불량 유형별 수량을 입력해 주세요.');
  for (const [key, value] of entries) validCount(value, key);
  return entries.reduce((sum, [, count]) => sum + count, 0);
}

export function createDemoLot(lotId = 'M03-L02') {
  const lot = demoLots.find((item) => item.lotId === lotId);
  if (!lot) throw new Error('선택한 합성 로트를 찾을 수 없습니다.');
  const riskScore = Math.round(64 + ((lot.defectRatePct - 4.9) / 0.2) * 22);
  return {
    synthetic: true,
    lot: clone(lot),
    lotId: lot.lotId,
    status: 'ALERTED',
    alert: {
      riskScore,
      riskBand: riskScore >= 80 ? '높음' : riskScore >= 70 ? '주의' : '관찰',
      source: '교육용 합성 룰, 학습된 AI 모델 아님',
      createdAt: '시연 시작 시점',
    },
    acknowledgedBy: null,
    inspectionRequest: null,
    inspectorResult: null,
    reconciliation: null,
    initialClose: null,
    history: [{ event: '품질 위험 경보 생성', actor: '시연 시스템', detail: '교육용 합성 규칙으로 생성함' }],
  };
}

export function acknowledgeAlert(state, { acknowledgedBy, at = new Date().toISOString() }) {
  assertStatus(state, 'ALERTED', '열린 경보 상태에서만 확인할 수 있습니다.');
  if (!acknowledgedBy?.trim()) throw new Error('경보 확인자를 입력해 주세요.');
  const next = clone(state);
  next.status = 'ALERT_ACKNOWLEDGED';
  next.acknowledgedBy = acknowledgedBy.trim();
  next.history.push({ event: '경보 확인', actor: next.acknowledgedBy, at });
  return next;
}

export function requestAdditionalInspection(state, { requestedQty, requestedBy, reason, at = new Date().toISOString() }) {
  assertStatus(state, 'ALERT_ACKNOWLEDGED', '경보를 먼저 확인해야 추가 검사를 요청할 수 있습니다.');
  validCount(requestedQty, '검사 요청 수량');
  if (requestedQty < 1 || requestedQty > state.lot.productionQty) throw new Error('검사 요청 수량은 1개 이상 로트 생산량 이하여야 합니다.');
  if (!requestedBy?.trim() || !reason?.trim()) throw new Error('요청자와 추가 검사 사유를 입력해 주세요.');
  const next = clone(state);
  next.status = 'INSPECTION_REQUESTED';
  next.inspectionRequest = { requestedQty, requestedBy: requestedBy.trim(), reason: reason.trim(), at };
  next.history.push({ event: '추가 검사 요청', actor: next.inspectionRequest.requestedBy, detail: `${requestedQty}개 요청` });
  return next;
}

export function recordInspectionResult(state, { inspectedQty, defectQty, defectCounts, inspector, at = new Date().toISOString() }) {
  assertStatus(state, 'INSPECTION_REQUESTED', '추가 검사 요청 후에 검사 결과를 기록할 수 있습니다.');
  validCount(inspectedQty, '검사 완료 수량');
  if (inspectedQty !== state.inspectionRequest.requestedQty) throw new Error('검사 완료 수량이 요청 수량과 일치하지 않습니다.');
  const categoryTotal = sumDefects(defectCounts);
  validCount(defectQty, '총 불량수');
  if (categoryTotal !== defectQty) throw new Error('불량 유형 합계가 총 불량수와 일치하지 않습니다.');
  if (defectQty > inspectedQty) throw new Error('총 불량수가 검사 수량을 초과합니다.');
  if (!inspector?.trim()) throw new Error('검사 담당자를 입력해 주세요.');
  const next = clone(state);
  next.status = 'RESULT_RECORDED';
  next.inspectorResult = { inspectedQty, defectCounts: clone(defectCounts), defectQty, inspector: inspector.trim(), at };
  next.history.push({ event: '추가 검사 결과 등록', actor: next.inspectorResult.inspector, detail: `${inspectedQty}개 검사, 불량 ${defectQty}개` });
  return next;
}

export function reconcileInspectionResults(state, { checkedQty, checkedDefectQty, defectCounts, checkedBy, at = new Date().toISOString() }) {
  assertStatus(state, 'RESULT_RECORDED', '검사 결과를 등록한 뒤 대조할 수 있습니다.');
  validCount(checkedQty, '확인 수량');
  const checkedTypeTotal = sumDefects(defectCounts);
  validCount(checkedDefectQty, '확인 총 불량수');
  if (checkedDefectQty > checkedQty) throw new Error('확인 총 불량수가 확인 수량을 초과합니다.');
  if (!checkedBy?.trim()) throw new Error('독립 확인자를 입력해 주세요.');
  const checkedTypes = Object.fromEntries(Object.keys(state.inspectorResult.defectCounts).map((key) => [key, defectCounts[key] ?? 0]));
  const typesMatch = Object.keys(state.inspectorResult.defectCounts).length === Object.keys(defectCounts).length
    && Object.entries(state.inspectorResult.defectCounts).every(([key, value]) => value === checkedTypes[key]);
  const matched = checkedTypeTotal === checkedDefectQty
    && checkedQty === state.inspectorResult.inspectedQty
    && checkedDefectQty === state.inspectorResult.defectQty
    && typesMatch;
  const next = clone(state);
  next.reconciliation = {
    status: matched ? 'MATCHED' : 'MISMATCH',
    checkedQty,
    defectCounts: checkedTypes,
    defectQty: checkedDefectQty,
    categoryTotal: checkedTypeTotal,
    checkedBy: checkedBy.trim(),
    at,
  };
  next.history.push({ event: matched ? '검사 결과 일치 확인' : '검사 결과 불일치 발견', actor: next.reconciliation.checkedBy, detail: matched ? '요청수량·불량수량·유형 일치' : '수량 또는 불량유형 불일치' });
  return next;
}

export function closeInitial(state, { decision, note = '', closedBy, at = new Date().toISOString() }) {
  assertNotClosed(state);
  if (state.status !== 'RESULT_RECORDED' || state.reconciliation?.status !== 'MATCHED') {
    throw new Error('독립 확인자의 검사결과 일치 확인 후에 초기 마감할 수 있습니다.');
  }
  if (!allowedDecisions.has(decision)) throw new Error('초기 마감 결정을 선택해 주세요.');
  if (!closedBy?.trim()) throw new Error('초기 마감 담당자를 입력해 주세요.');
  const next = clone(state);
  next.status = 'INITIALLY_CLOSED';
  next.initialClose = { decision, note: note.trim(), closedBy: closedBy.trim(), at };
  next.history.push({ event: '초기 마감', actor: next.initialClose.closedBy, detail: decision });
  return next;
}

