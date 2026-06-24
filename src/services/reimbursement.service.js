const db = require('../db/index');

exports.createReimbursement = async (employeeId, title, description, amount) => {
  if (!amount || Number(amount) <= 0) {
    const error = new Error('Amount must be a positive number');
    error.statusCode = 400;
    throw error;
  }

  // Guard: unassigned employee check
  const assignmentRes = await db.query(
    'SELECT manager_id FROM emp_rm_assignments WHERE employee_id = $1',
    [employeeId]
  );

  if (assignmentRes.rows.length === 0) {
    const error = new Error('Reimbursements can only be raised by employees reporting to a Reporting Manager');
    error.statusCode = 400;
    throw error;
  }

  const result = await db.query(
    `INSERT INTO reimbursements (employee_id, title, description, amount, status, rm_approval, ape_approval, cfo_approval)
     VALUES ($1, $2, $3, $4, 'PENDING', 'PENDING', 'PENDING', 'PENDING')
     RETURNING id, employee_id, title, description, amount, status`,
    [employeeId, title, description || '', amount]
  );

  return result.rows[0];
};

exports.updateReimbursementStatus = async (reviewer, targetEmployeeId, targetReimbursementId, status) => {
  if (!['APPROVED', 'REJECTED'].includes(status)) {
    const error = new Error('Invalid status option');
    error.statusCode = 400;
    throw error;
  }

  const reviewerId = reviewer.id;
  const reviewerRole = reviewer.role;

  let queryText = '';
  let queryParams = [];

  if (targetReimbursementId) {
    queryText = 'SELECT * FROM reimbursements WHERE id = $1';
    queryParams = [targetReimbursementId];
  } else if (targetEmployeeId) {
    // If no specific reimbursement ID is passed, act on the oldest pending stage claim of the employee
    if (reviewerRole === 'RM') {
      queryText = `
        SELECT r.* FROM reimbursements r
        JOIN emp_rm_assignments e ON r.employee_id = e.employee_id
        WHERE r.employee_id = $1 AND r.rm_approval = 'PENDING' AND e.manager_id = $2
        ORDER BY r.created_at ASC LIMIT 1
      `;
      queryParams = [targetEmployeeId, reviewerId];
    } else if (reviewerRole === 'APE') {
      queryText = `
        SELECT * FROM reimbursements
        WHERE employee_id = $1 AND rm_approval = 'APPROVED' AND ape_approval = 'PENDING'
        ORDER BY created_at ASC LIMIT 1
      `;
      queryParams = [targetEmployeeId];
    } else if (reviewerRole === 'CFO') {
      queryText = `
        SELECT * FROM reimbursements
        WHERE employee_id = $1 AND ape_approval = 'APPROVED' AND cfo_approval = 'PENDING'
        ORDER BY created_at ASC LIMIT 1
      `;
      queryParams = [targetEmployeeId];
    }
  } else {
    const error = new Error('Either reimbursement id or employee userId must be provided');
    error.statusCode = 400;
    throw error;
  }

  const reimbursementRes = await db.query(queryText, queryParams);

  if (reimbursementRes.rows.length === 0) {
    const error = new Error('No pending reimbursement matching the criteria was found');
    error.statusCode = 404;
    throw error;
  }

  const reimbursement = reimbursementRes.rows[0];

  // Guards against updating closed claims
  if (reimbursement.status === 'REJECTED') {
    const error = new Error('Reimbursement has already been rejected and cannot be modified');
    error.statusCode = 400;
    throw error;
  }

  // Guard against modifying fully approved claims
  if (reimbursement.cfo_approval === 'APPROVED') {
    const error = new Error('Reimbursement has already been fully approved and signed off');
    error.statusCode = 400;
    throw error;
  }

  // Processing stage updates
  if (reviewerRole === 'RM') {
    // Verify target reports to this RM
    const assignmentCheck = await db.query(
      'SELECT manager_id FROM emp_rm_assignments WHERE employee_id = $1',
      [reimbursement.employee_id]
    );

    if (assignmentCheck.rows.length === 0 || assignmentCheck.rows[0].manager_id !== reviewerId) {
      const error = new Error('Forbidden: employee does not report to you');
      error.statusCode = 403;
      throw error;
    }

    if (reimbursement.rm_approval !== 'PENDING') {
      const error = new Error('Reimbursement has already been reviewed at the RM stage');
      error.statusCode = 400;
      throw error;
    }

    if (status === 'REJECTED') {
      await db.query(
        "UPDATE reimbursements SET rm_approval = 'REJECTED', status = 'REJECTED' WHERE id = $1",
        [reimbursement.id]
      );
    } else {
      await db.query(
        "UPDATE reimbursements SET rm_approval = 'APPROVED' WHERE id = $1",
        [reimbursement.id]
      );
    }
  } else if (reviewerRole === 'APE') {
    // APE must review AFTER RM approves
    if (reimbursement.rm_approval === 'PENDING') {
      const error = new Error('Reimbursement must be approved by the Reporting Manager first');
      error.statusCode = 400;
      throw error;
    }

    if (reimbursement.ape_approval !== 'PENDING') {
      const error = new Error('Reimbursement has already been reviewed at the APE stage');
      error.statusCode = 400;
      throw error;
    }

    if (status === 'REJECTED') {
      await db.query(
        "UPDATE reimbursements SET ape_approval = 'REJECTED', status = 'REJECTED' WHERE id = $1",
        [reimbursement.id]
      );
    } else {
      // Claim turns APPROVED at the APE approval step
      await db.query(
        "UPDATE reimbursements SET ape_approval = 'APPROVED', status = 'APPROVED' WHERE id = $1",
        [reimbursement.id]
      );
    }
  } else if (reviewerRole === 'CFO') {
    // CFO signoff must review AFTER APE approves
    if (reimbursement.ape_approval === 'PENDING' || reimbursement.status !== 'APPROVED') {
      const error = new Error('Reimbursement must be approved by the APE first');
      error.statusCode = 400;
      throw error;
    }

    if (reimbursement.cfo_approval !== 'PENDING') {
      const error = new Error('Reimbursement has already been reviewed at the CFO stage');
      error.statusCode = 400;
      throw error;
    }

    if (status === 'REJECTED') {
      await db.query(
        "UPDATE reimbursements SET cfo_approval = 'REJECTED', status = 'REJECTED' WHERE id = $1",
        [reimbursement.id]
      );
    } else {
      await db.query(
        "UPDATE reimbursements SET cfo_approval = 'APPROVED' WHERE id = $1",
        [reimbursement.id]
      );
    }
  } else {
    const error = new Error('Forbidden: Unauthorized role');
    error.statusCode = 403;
    throw error;
  }

  // Fetch and return the updated reimbursement row
  const updatedRes = await db.query('SELECT * FROM reimbursements WHERE id = $1', [reimbursement.id]);
  return updatedRes.rows[0];
};

exports.listReimbursements = async (currentUser) => {
  const { id: currentUserId, role } = currentUser;

  let queryText = '';
  let queryParams = [];

  if (role === 'EMP') {
    // EMP: sees only their own claims
    queryText = `
      SELECT id, title, description, amount, status, rm_approval, ape_approval, cfo_approval, created_at
      FROM reimbursements
      WHERE employee_id = $1
      ORDER BY created_at DESC
    `;
    queryParams = [currentUserId];
  } else if (role === 'RM') {
    // RM: sees only pending claims from employees reporting to them
    queryText = `
      SELECT r.id, r.employee_id, r.title, r.description, r.amount, r.status, r.rm_approval, r.ape_approval, r.cfo_approval, r.created_at
      FROM reimbursements r
      JOIN emp_rm_assignments e ON r.employee_id = e.employee_id
      WHERE e.manager_id = $1 AND r.rm_approval = 'PENDING' AND r.status = 'PENDING'
      ORDER BY r.created_at DESC
    `;
    queryParams = [currentUserId];
  } else if (role === 'APE') {
    // APE: sees pending claims approved by RM
    queryText = `
      SELECT id, employee_id, title, description, amount, status, rm_approval, ape_approval, cfo_approval, created_at
      FROM reimbursements
      WHERE rm_approval = 'APPROVED' AND ape_approval = 'PENDING' AND status = 'PENDING'
      ORDER BY created_at DESC
    `;
  } else if (role === 'CFO') {
    // CFO: sees approved claims by APE
    queryText = `
      SELECT id, employee_id, title, description, amount, status, rm_approval, ape_approval, cfo_approval, created_at
      FROM reimbursements
      WHERE ape_approval = 'APPROVED' AND cfo_approval = 'PENDING' AND status = 'APPROVED'
      ORDER BY created_at DESC
    `;
  } else {
    const error = new Error('Access denied');
    error.statusCode = 403;
    throw error;
  }

  const result = await db.query(queryText, queryParams);
  return result.rows;
};

exports.getSubordinateReimbursements = async (currentUser, targetUserId) => {
  const { id: currentUserId, role } = currentUser;

  // CFO checks subordinates (all employees)
  if (role === 'CFO') {
    const result = await db.query(
      `SELECT id, title, description, amount, status, rm_approval, ape_approval, cfo_approval, created_at
       FROM reimbursements
       WHERE employee_id = $1
       ORDER BY created_at DESC`,
      [targetUserId]
    );
    return result.rows;
  }

  // RM checks subordinates (only direct reports)
  if (role === 'RM') {
    const assignmentCheck = await db.query(
      'SELECT 1 FROM emp_rm_assignments WHERE employee_id = $1 AND manager_id = $2',
      [targetUserId, currentUserId]
    );

    if (assignmentCheck.rows.length === 0) {
      const error = new Error('Access denied: target user is not your subordinate');
      error.statusCode = 403;
      throw error;
    }

    const result = await db.query(
      `SELECT id, title, description, amount, status, rm_approval, ape_approval, cfo_approval, created_at
       FROM reimbursements
       WHERE employee_id = $1
       ORDER BY created_at DESC`,
      [targetUserId]
    );
    return result.rows;
  }

  const error = new Error('Access denied: you do not have permission to view subordinate claims');
  error.statusCode = 403;
  throw error;
};
