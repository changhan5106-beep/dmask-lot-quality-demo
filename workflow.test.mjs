import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDemoLot,
  acknowledgeAlert,
  requestAdditionalInspection,
  recordInspectionResult,
  reconcileInspectionResults,
  closeInitial,
} from './workflow.mjs';

const inspectorResult = {
  inspectedQty: 200,
  defectQty: 10,
  defectCounts: { seal: 4, shape: 3, visual: 3 },
  inspector: '교육용 검사담당',
};

function readyForInspection() {
  let state = createDemoLot();
  state = acknowledgeAlert(state, { acknowledgedBy: '교육용 현장반장' });
  return requestAdditionalInspection(state, {
    requestedQty: 200,
    requestedBy: '교육용 현장반장',
    reason: '예측경보 확인용 추가 표본검사',
  });
}

test('시작 상태는 합성 경보가 열린 상태다', () => {
  const state = createDemoLot();
  assert.equal(state.status, 'ALERTED');
  assert.equal(state.synthetic, true);
  assert.ok(state.lotId);
});

test('경보 확인 후 추가 검사 요청을 남긴다', () => {
  const state = readyForInspection();
  assert.equal(state.status, 'INSPECTION_REQUESTED');
  assert.equal(state.inspectionRequest.requestedQty, 200);
});

test('검사수량이 요청수량과 다르면 결과를 기록할 수 없다', () => {
  const state = readyForInspection();
  assert.throws(() => recordInspectionResult(state, {
    ...inspectorResult,
    inspectedQty: 199,
  }), /요청 수량/);
});

test('불량 유형 합계가 검사 불량수와 다르면 결과를 기록할 수 없다', () => {
  const state = readyForInspection();
  assert.throws(() => recordInspectionResult(state, {
    ...inspectorResult,
    defectCounts: { seal: 4, shape: 3, visual: 2 },
  }), /불량 유형 합계/);
});

test('독립 확인 결과가 다르면 초기 마감을 막는다', () => {
  let state = readyForInspection();
  state = recordInspectionResult(state, inspectorResult);
  state = reconcileInspectionResults(state, {
    checkedQty: 200,
    checkedDefectQty: 10,
    defectCounts: { seal: 4, shape: 3, visual: 2 },
    checkedBy: '교육용 반장 확인',
  });
  assert.equal(state.reconciliation.status, 'MISMATCH');
  assert.throws(() => closeInitial(state, {
    decision: 'NEXT_PROCESS',
    closedBy: '교육용 현장반장',
  }), /일치 확인/);
});

test('결과가 일치하면 초기 마감과 의사결정 이력을 남긴다', () => {
  let state = readyForInspection();
  state = recordInspectionResult(state, inspectorResult);
  state = reconcileInspectionResults(state, {
    checkedQty: 200,
    checkedDefectQty: 10,
    defectCounts: { seal: 4, shape: 3, visual: 3 },
    checkedBy: '교육용 반장 확인',
  });
  assert.equal(state.reconciliation.status, 'MATCHED');
  state = closeInitial(state, {
    decision: 'HOLD',
    note: '실제 합격 판정 전 교육용 보류',
    closedBy: '교육용 현장반장',
  });
  assert.equal(state.status, 'INITIALLY_CLOSED');
  assert.equal(state.initialClose.decision, 'HOLD');
});

test('초기 마감 후 기록을 다시 변경할 수 없다', () => {
  let state = readyForInspection();
  state = recordInspectionResult(state, inspectorResult);
  state = reconcileInspectionResults(state, {
    checkedQty: 200,
    checkedDefectQty: 10,
    defectCounts: { seal: 4, shape: 3, visual: 3 },
    checkedBy: '교육용 반장 확인',
  });
  state = closeInitial(state, {
    decision: 'NEXT_PROCESS',
    note: '',
    closedBy: '교육용 현장반장',
  });
  assert.throws(() => acknowledgeAlert(state, { acknowledgedBy: '다른 사용자' }), /마감/);
});

