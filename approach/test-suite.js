const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/config/db');

// Setup mock query harness
let queriesCalled = [];
let queryResponses = [];

const originalQuery = db.query;

db.query = async (text, params) => {
  queriesCalled.push({ text, params });
  const response = queryResponses.shift();
  if (response instanceof Error) {
    throw response;
  }
  return response || { rows: [], rowCount: 0 };
};

// Reset harness helper
function resetMock() {
  queriesCalled = [];
  queryResponses = [];
}

// ----------------------------------------------------
// ONBOARDING CONTROLLER TESTS
// ----------------------------------------------------
const onboarding = require('../src/controllers/onboardingController');

test('Registration - success with valid org.com domain', async () => {
  resetMock();
  
  // Mock check that user does not exist
  queryResponses.push({ rows: [] });
  // Mock insert query response
  queryResponses.push({
    rows: [{ id: 1, name: 'Alice', email: 'alice@org.com', role: 'EMP' }]
  });

  const req = {
    body: { name: 'Alice', email: 'alice@org.com', password: 'password123' }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await onboarding.register(req, res, () => {});

  assert.strictEqual(resStatus, 201);
  assert.strictEqual(resJson.status, 'success');
  assert.strictEqual(resJson.data.user.email, 'alice@org.com');
  assert.strictEqual(resJson.data.user.role, 'EMP');
});

test('Registration - reject non org.com domains', async () => {
  resetMock();
  const req = {
    body: { name: 'Alice', email: 'alice@gmail.com', password: 'password123' }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await onboarding.register(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /org.com/);
});

// ----------------------------------------------------
// EMPLOYEE CONTROLLER TESTS
// ----------------------------------------------------
const employee = require('../src/controllers/employeeController');

test('Assign Role - update role and clean assignments', async () => {
  resetMock();
  
  // User exists
  queryResponses.push({ rows: [{ id: 1, role: 'EMP' }] });
  // Update role
  queryResponses.push({ rowCount: 1 });
  // Delete assignments if no longer EMP
  queryResponses.push({ rowCount: 0 });
  // Delete manager assignments if no longer RM
  queryResponses.push({ rowCount: 0 });

  const req = {
    body: { userId: 1, role: 'RM' }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await employee.assignRole(req, res, () => {});

  assert.strictEqual(resStatus, 200);
  assert.strictEqual(resJson.status, 'success');
  assert.strictEqual(queriesCalled[1].text.trim().startsWith('UPDATE users SET role'), true);
});

test('Assign Manager - employee self-assignment guard', async () => {
  resetMock();
  const req = {
    body: { userId: 5, managerId: 5 }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await employee.assignManager(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /themselves/);
});

test('Assign Manager - verify role constraints', async () => {
  resetMock();
  // Employee check: is RM instead of EMP
  queryResponses.push({ rows: [{ role: 'RM' }] });

  const req = {
    body: { userId: 2, managerId: 3 }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await employee.assignManager(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /must have the role EMP/);
});

// ----------------------------------------------------
// REIMBURSEMENT CONTROLLER TESTS
// ----------------------------------------------------
const reimbursement = require('../src/controllers/reimbursementController');

test('Create Reimbursement - unassigned EMP guard', async () => {
  resetMock();
  // Mock assignment check: reports to nobody
  queryResponses.push({ rows: [] });

  const req = {
    user: { id: 10, role: 'EMP' },
    body: { title: 'Travel', amount: 500 }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await reimbursement.createReimbursement(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /Reporting Manager/);
});

test('Create Reimbursement - invalid amount', async () => {
  resetMock();
  const req = {
    user: { id: 10, role: 'EMP' },
    body: { title: 'Travel', amount: -50 }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await reimbursement.createReimbursement(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /positive number/);
});

test('Update Status - double-approval guard on terminal state', async () => {
  resetMock();
  // Mock existing reimbursement: already REJECTED
  queryResponses.push({
    rows: [{ id: 1, employee_id: 10, amount: 500, status: 'REJECTED', rm_approval: 'REJECTED' }]
  });

  const req = {
    user: { id: 2, role: 'RM' },
    body: { id: 1, status: 'APPROVED' }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await reimbursement.updateReimbursementStatus(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /already been rejected/);
});

test('Update Status - APE order verification (RM must approve first)', async () => {
  resetMock();
  // Mock existing reimbursement: RM still pending
  queryResponses.push({
    rows: [{ id: 1, employee_id: 10, amount: 500, status: 'PENDING', rm_approval: 'PENDING', ape_approval: 'PENDING' }]
  });

  const req = {
    user: { id: 3, role: 'APE' },
    body: { id: 1, status: 'APPROVED' }
  };
  let resStatus = 0;
  let resJson = null;
  const res = {
    status(code) { resStatus = code; return this; },
    json(data) { resJson = data; return this; }
  };

  await reimbursement.updateReimbursementStatus(req, res, () => {});

  assert.strictEqual(resStatus, 400);
  assert.strictEqual(resJson.status, 'error');
  assert.match(resJson.message, /Reporting Manager first/);
});

// Restore original db.query
test.after(() => {
  db.query = originalQuery;
});
