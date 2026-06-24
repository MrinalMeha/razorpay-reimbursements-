const db = require('../db/index');

exports.assignRole = async (userId, role) => {
  if (!['EMP', 'RM', 'APE', 'CFO'].includes(role)) {
    const error = new Error('Invalid role specified');
    error.statusCode = 400;
    throw error;
  }

  // Check if user exists
  const checkUser = await db.query('SELECT id, role FROM users WHERE id = $1', [userId]);
  if (checkUser.rows.length === 0) {
    const error = new Error('User not found');
    error.statusCode = 404;
    throw error;
  }

  // Update role
  await db.query('UPDATE users SET role = $1 WHERE id = $2', [role, userId]);

  // Clean up assignments if role changes
  if (role !== 'EMP') {
    // If no longer EMP, delete reporting manager assignments for this user
    await db.query('DELETE FROM emp_rm_assignments WHERE employee_id = $1', [userId]);
  }
  if (role !== 'RM') {
    // If no longer RM, delete subordinates reporting to this user
    await db.query('DELETE FROM emp_rm_assignments WHERE manager_id = $1', [userId]);
  }

  return { userId, role };
};

exports.assignManager = async (employeeId, managerId) => {
  if (employeeId === managerId) {
    const error = new Error('Employees cannot report to themselves');
    error.statusCode = 400;
    throw error;
  }

  // Verify employee exists and is EMP
  const empRes = await db.query('SELECT role FROM users WHERE id = $1', [employeeId]);
  if (empRes.rows.length === 0 || empRes.rows[0].role !== 'EMP') {
    const error = new Error('User must exist and have the role EMP to report to a manager');
    error.statusCode = 400;
    throw error;
  }

  // Verify manager exists and is RM
  const mgrRes = await db.query('SELECT role FROM users WHERE id = $1', [managerId]);
  if (mgrRes.rows.length === 0 || mgrRes.rows[0].role !== 'RM') {
    const error = new Error('Manager must exist and have the role RM');
    error.statusCode = 400;
    throw error;
  }

  // Upsert assignment (employee_id is UNIQUE, so we ON CONFLICT DO UPDATE)
  await db.query(
    `INSERT INTO emp_rm_assignments (employee_id, manager_id)
     VALUES ($1, $2)
     ON CONFLICT (employee_id)
     DO UPDATE SET manager_id = EXCLUDED.manager_id`,
    [employeeId, managerId]
  );

  return { employeeId, managerId };
};

exports.unassignManager = async (employeeId, managerId) => {
  const result = await db.query(
    'DELETE FROM emp_rm_assignments WHERE employee_id = $1 AND manager_id = $2',
    [employeeId, managerId]
  );

  if (result.rowCount === 0) {
    const error = new Error('No matching manager assignment found');
    error.statusCode = 404;
    throw error;
  }

  return { employeeId, managerId };
};

exports.listEmployees = async (currentUser) => {
  const { role, id: currentUserId } = currentUser;

  let queryText = '';
  let queryParams = [];

  if (role === 'RM') {
    // RMs only see employees reporting to them
    queryText = `
      SELECT u.id as "userId", u.name, u.email, u.role
      FROM users u
      JOIN emp_rm_assignments e ON u.id = e.employee_id
      WHERE e.manager_id = $1
    `;
    queryParams = [currentUserId];
  } else if (role === 'APE') {
    // APE sees EMPs and RMs
    queryText = `
      SELECT id as "userId", name, email, role
      FROM users
      WHERE role IN ('EMP', 'RM')
    `;
  } else if (role === 'CFO') {
    // CFO sees all users
    queryText = `
      SELECT id as "userId", name, email, role
      FROM users
    `;
  } else {
    const error = new Error('Access denied');
    error.statusCode = 403;
    throw error;
  }

  const result = await db.query(queryText, queryParams);
  return result.rows;
};
