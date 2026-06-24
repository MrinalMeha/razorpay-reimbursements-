const db = require('../config/db');

// POST /rest/roles/assign (CFO only)
exports.assignRole = async (req, res, next) => {
  try {
    const { userId, role } = req.body;

    if (!userId || !role) {
      return res.status(400).json({
        status: 'error',
        message: 'userId and role are required'
      });
    }

    const allowedRoles = ['EMP', 'RM', 'APE', 'CFO'];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        status: 'error',
        message: `Invalid role. Allowed roles: ${allowedRoles.join(', ')}`
      });
    }

    // Check if user exists
    const userCheck = await db.query('SELECT id, role FROM users WHERE id = $1', [userId]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        status: 'error',
        message: 'User not found'
      });
    }

    // Update role
    await db.query('UPDATE users SET role = $1 WHERE id = $2', [role, userId]);

    // Edge case: If user is no longer an EMP, remove their reporting manager assignment
    if (role !== 'EMP') {
      await db.query('DELETE FROM employee_assignments WHERE employee_id = $1', [userId]);
    }

    // Edge case: If user is no longer an RM, remove any employees assigned to them
    if (role !== 'RM') {
      await db.query('DELETE FROM employee_assignments WHERE manager_id = $1', [userId]);
    }

    return res.status(200).json({
      status: 'success',
      message: `Role updated to ${role} successfully`
    });
  } catch (error) {
    next(error);
  }
};

// GET /rest/employees
exports.getEmployees = async (req, res, next) => {
  try {
    const { id: currentUserId, role: currentUserRole } = req.user;
    let users = [];

    if (currentUserRole === 'EMP') {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden: Employees cannot view employee lists'
      });
    } else if (currentUserRole === 'RM') {
      // RM sees EMPs reporting to them
      const result = await db.query(
        `SELECT u.id AS "userId", u.name, u.email, u.role 
         FROM users u
         JOIN employee_assignments ea ON u.id = ea.employee_id
         WHERE ea.manager_id = $1 AND u.role = 'EMP'
         ORDER BY u.name`,
        [currentUserId]
      );
      users = result.rows;
    } else if (currentUserRole === 'APE') {
      // APE sees all EMPs and RMs
      const result = await db.query(
        `SELECT id AS "userId", name, email, role 
         FROM users 
         WHERE role IN ('EMP', 'RM')
         ORDER BY role, name`
      );
      users = result.rows;
    } else if (currentUserRole === 'CFO') {
      // CFO sees everyone
      const result = await db.query(
        `SELECT id AS "userId", name, email, role 
         FROM users 
         ORDER BY role, name`
      );
      users = result.rows;
    }

    return res.status(200).json({
      status: 'success',
      data: {
        users
      }
    });
  } catch (error) {
    next(error);
  }
};

// POST /rest/employees/assign (CFO only)
exports.assignManager = async (req, res, next) => {
  try {
    // Support multiple request parameter schemas
    const employeeId = req.body.employeeId || req.body.userId;
    const managerId = req.body.managerId || req.body.reportingManagerId || req.body.rmId || req.body.managerUserId;

    if (!employeeId || !managerId) {
      return res.status(400).json({
        status: 'error',
        message: 'Both employee userId and manager userId (reporting manager) are required'
      });
    }

    if (parseInt(employeeId) === parseInt(managerId)) {
      return res.status(400).json({
        status: 'error',
        message: 'An employee cannot report to themselves'
      });
    }

    // Verify employee exists and has role EMP
    const empResult = await db.query('SELECT role FROM users WHERE id = $1', [employeeId]);
    if (empResult.rows.length === 0) {
      return res.status(404).json({
        status: 'error',
        message: 'Employee not found'
      });
    }
    if (empResult.rows[0].role !== 'EMP') {
      return res.status(400).json({
        status: 'error',
        message: 'The user being assigned must have the role EMP'
      });
    }

    // Verify manager exists and has role RM
    const mgrResult = await db.query('SELECT role FROM users WHERE id = $1', [managerId]);
    if (mgrResult.rows.length === 0) {
      return res.status(404).json({
        status: 'error',
        message: 'Reporting manager not found'
      });
    }
    if (mgrResult.rows[0].role !== 'RM') {
      return res.status(400).json({
        status: 'error',
        message: 'The assigned manager must have the role RM'
      });
    }

    // Upsert assignment (employee reports to exactly one RM)
    await db.query(
      `INSERT INTO employee_assignments (employee_id, manager_id)
       VALUES ($1, $2)
       ON CONFLICT (employee_id)
       DO UPDATE SET manager_id = EXCLUDED.manager_id`,
      [employeeId, managerId]
    );

    return res.status(200).json({
      status: 'success',
      message: 'Employee assigned to reporting manager successfully'
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /rest/employees/assign (CFO only)
exports.unassignManager = async (req, res, next) => {
  try {
    const employeeId = req.body.employeeId || req.body.userId;
    const managerId = req.body.managerId || req.body.reportingManagerId || req.body.rmId || req.body.managerUserId;

    if (!employeeId || !managerId) {
      return res.status(400).json({
        status: 'error',
        message: 'Both employee userId and manager userId (reporting manager) are required'
      });
    }

    const result = await db.query(
      'DELETE FROM employee_assignments WHERE employee_id = $1 AND manager_id = $2',
      [employeeId, managerId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        status: 'error',
        message: 'No assignment found between this employee and manager'
      });
    }

    return res.status(200).json({
      status: 'success',
      message: 'Employee unassigned from reporting manager successfully'
    });
  } catch (error) {
    next(error);
  }
};
