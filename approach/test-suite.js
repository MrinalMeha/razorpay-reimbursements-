const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db/index');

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
// AUTH SERVICE TESTS
// ----------------------------------------------------
const authService = require('../src/services/auth.service');

test('Registration - success with valid org.com domain', async () => {
  resetMock();
  
  // Mock check that user does not exist
  queryResponses.push({ rows: [] });
  // Mock insert query response
  queryResponses.push({
    rows: [{ id: 1, name: 'Alice', email: 'alice@org.com', role: 'EMP' }]
  });

  const user = await authService.registerUser('Alice', 'alice@org.com', 'password123');

  assert.strictEqual(user.email, 'alice@org.com');
  assert.strictEqual(user.role, 'EMP');
  assert.strictEqual(queriesCalled[0].text.trim(), 'SELECT id FROM users WHERE email = $1');
});

test('Registration - reject non org.com domains', async () => {
  resetMock();
  
  try {
    await authService.registerUser('Alice', 'alice@gmail.com', 'password123');
    assert.fail('Should have failed validation');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /org.com/);
  }
});

// ----------------------------------------------------
// EMPLOYEE SERVICE TESTS
// ----------------------------------------------------
const employeeService = require('../src/services/employee.service');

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

  const result = await employeeService.assignRole(1, 'RM');

  assert.strictEqual(result.userId, 1);
  assert.strictEqual(result.role, 'RM');
  assert.strictEqual(queriesCalled[1].text.trim().startsWith('UPDATE users SET role'), true);
});

test('Assign Manager - employee self-assignment guard', async () => {
  resetMock();

  try {
    await employeeService.assignManager(5, 5);
    assert.fail('Should have failed self-assignment');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /themselves/);
  }
});

test('Assign Manager - verify role constraints', async () => {
  resetMock();
  // Employee check: is RM instead of EMP
  queryResponses.push({ rows: [{ role: 'RM' }] });

  try {
    await employeeService.assignManager(2, 3);
    assert.fail('Should have failed role check');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /have the role EMP/);
  }
});

// ----------------------------------------------------
// REIMBURSEMENT SERVICE TESTS
// ----------------------------------------------------
const reimbursementService = require('../src/services/reimbursement.service');

test('Create Reimbursement - unassigned EMP guard', async () => {
  resetMock();
  // Mock assignment check: reports to nobody
  queryResponses.push({ rows: [] });

  try {
    await reimbursementService.createReimbursement(10, 'Travel', 'description', 500);
    assert.fail('Should have failed manager assignment guard');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /Reporting Manager/);
  }
});

test('Create Reimbursement - invalid amount', async () => {
  resetMock();

  try {
    await reimbursementService.createReimbursement(10, 'Travel', 'description', -50);
    assert.fail('Should have failed amount guard');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /positive number/);
  }
});

test('Update Status - double-approval guard on terminal state', async () => {
  resetMock();
  // Mock existing reimbursement: already REJECTED
  queryResponses.push({
    rows: [{ id: 1, employee_id: 10, amount: 500, status: 'REJECTED', rm_approval: 'REJECTED' }]
  });

  try {
    await reimbursementService.updateReimbursementStatus({ id: 2, role: 'RM' }, null, 1, 'APPROVED');
    assert.fail('Should have failed terminal status guard');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /already been rejected/);
  }
});

test('Update Status - APE order verification (RM must approve first)', async () => {
  resetMock();
  // Mock existing reimbursement: RM still pending
  queryResponses.push({
    rows: [{ id: 1, employee_id: 10, amount: 500, status: 'PENDING', rm_approval: 'PENDING', ape_approval: 'PENDING' }]
  });

  try {
    await reimbursementService.updateReimbursementStatus({ id: 3, role: 'APE' }, null, 1, 'APPROVED');
    assert.fail('Should have failed order verification');
  } catch (err) {
    assert.strictEqual(err.statusCode, 400);
    assert.match(err.message, /Reporting Manager first/);
  }
});

// Restore original db.query
test.after(() => {
  db.query = originalQuery;
});
