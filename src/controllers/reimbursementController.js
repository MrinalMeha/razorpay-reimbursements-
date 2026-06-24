const db = require('../config/db');

// POST /rest/reimbursements (EMP only)
exports.createReimbursement = async (req, res, next) => {
  try {
    const { id: employeeId, role } = req.user;
    const { title, description, amount } = req.body;

    if (role !== 'EMP') {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden: Only users with role EMP can raise a reimbursement'
      });
    }

    if (!title || amount === undefined) {
      return res.status(400).json({
        status: 'error',
        message: 'Title and amount are required'
      });
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        status: 'error',
        message: 'Amount must be a positive number'
      });
    }

    // Unassigned EMP guard: verify the employee reports to an RM
    const assignmentCheck = await db.query(
      'SELECT manager_id FROM employee_assignments WHERE employee_id = $1',
      [employeeId]
    );

    if (assignmentCheck.rows.length === 0) {
      return res.status(400).json({
        status: 'error',
        message: 'Forbidden: You must be assigned to a Reporting Manager (RM) before raising a reimbursement'
      });
    }

    // Insert new reimbursement
    const result = await db.query(
      `INSERT INTO reimbursements (employee_id, title, description, amount, status, rm_approval, ape_approval, cfo_approval)
       VALUES ($1, $2, $3, $4, 'PENDING', 'PENDING', 'PENDING', 'PENDING')
       RETURNING id, title, description, amount, status`,
      [employeeId, title, description || '', parsedAmount]
    );

    const created = result.rows[0];

    return res.status(201).json({
      status: 'success',
      data: {
        reimbursement: {
          id: created.id,
          title: created.title,
          description: created.description,
          amount: Number(created.amount),
          status: created.status
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /rest/reimbursements
exports.updateReimbursementStatus = async (req, res, next) => {
  try {
    const { id: reviewerId, role: reviewerRole } = req.user;
    const { userId: employeeUserId, status } = req.body;
    const reimbursementId = req.body.id || req.body.reimbursementId;

    if (reviewerRole === 'EMP') {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden: Employees cannot approve or reject reimbursements'
      });
    }

    if (!status || !['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({
        status: 'error',
        message: 'Status must be either APPROVED or REJECTED'
      });
    }

    // Find the reimbursement
    let reimbursement = null;
    if (reimbursementId) {
      const result = await db.query('SELECT * FROM reimbursements WHERE id = $1', [reimbursementId]);
      if (result.rows.length > 0) {
        reimbursement = result.rows[0];
      }
    } else if (employeeUserId) {
      // Find the reimbursement based on reviewer role
      let queryStr = '';
      if (reviewerRole === 'RM') {
        queryStr = `
          SELECT r.* FROM reimbursements r
          JOIN employee_assignments ea ON r.employee_id = ea.employee_id
          WHERE r.employee_id = $1 AND ea.manager_id = $2 
          AND r.rm_approval = 'PENDING' AND r.status = 'PENDING'
          ORDER BY r.created_at ASC LIMIT 1`;
        const result = await db.query(queryStr, [employeeUserId, reviewerId]);
        if (result.rows.length > 0) reimbursement = result.rows[0];
      } else if (reviewerRole === 'APE') {
        queryStr = `
          SELECT * FROM reimbursements 
          WHERE employee_id = $1 AND rm_approval = 'APPROVED' 
          AND ape_approval = 'PENDING' AND status = 'PENDING'
          ORDER BY created_at ASC LIMIT 1`;
        const result = await db.query(queryStr, [employeeUserId]);
        if (result.rows.length > 0) reimbursement = result.rows[0];
      } else if (reviewerRole === 'CFO') {
        queryStr = `
          SELECT * FROM reimbursements 
          WHERE employee_id = $1 AND ape_approval = 'APPROVED' 
          AND cfo_approval = 'PENDING'
          ORDER BY created_at ASC LIMIT 1`;
        const result = await db.query(queryStr, [employeeUserId]);
        if (result.rows.length > 0) reimbursement = result.rows[0];
      }
    }

    if (!reimbursement) {
      return res.status(404).json({
        status: 'error',
        message: 'No pending reimbursement found matching the criteria'
      });
    }

    // Double-approval guard: if already in a terminal REJECTED state, no further action
    if (reimbursement.status === 'REJECTED') {
      return res.status(400).json({
        status: 'error',
        message: 'Reimbursement has already been rejected'
      });
    }

    const empId = reimbursement.employee_id;

    // Stage logic and role checks
    if (reviewerRole === 'RM') {
      // RM can only approve their subordinates
      const assignmentCheck = await db.query(
        'SELECT 1 FROM employee_assignments WHERE employee_id = $1 AND manager_id = $2',
        [empId, reviewerId]
      );
      if (assignmentCheck.rows.length === 0) {
        return res.status(403).json({
          status: 'error',
          message: 'Forbidden: You can only review reimbursements of your direct subordinates'
        });
      }

      // Check double-approval guard for RM
      if (reimbursement.rm_approval !== 'PENDING') {
        return res.status(400).json({
          status: 'error',
          message: 'You have already reviewed this reimbursement'
        });
      }

      if (status === 'APPROVED') {
        await db.query(
          "UPDATE reimbursements SET rm_approval = 'APPROVED' WHERE id = $1",
          [reimbursement.id]
        );
      } else {
        await db.query(
          "UPDATE reimbursements SET rm_approval = 'REJECTED', status = 'REJECTED' WHERE id = $1",
          [reimbursement.id]
        );
      }
    } else if (reviewerRole === 'APE') {
      // APE can only approve after RM approves
      if (reimbursement.rm_approval !== 'APPROVED') {
        return res.status(400).json({
          status: 'error',
          message: 'Forbidden: Reimbursement must be approved by the Reporting Manager first'
        });
      }

      // Check double-approval guard for APE
      if (reimbursement.ape_approval !== 'PENDING') {
        return res.status(400).json({
          status: 'error',
          message: 'Accounts Payable has already reviewed this reimbursement'
        });
      }

      if (status === 'APPROVED') {
        // Since both RM and APE have approved, status turns APPROVED in the employee's view
        await db.query(
          "UPDATE reimbursements SET ape_approval = 'APPROVED', status = 'APPROVED' WHERE id = $1",
          [reimbursement.id]
        );
      } else {
        await db.query(
          "UPDATE reimbursements SET ape_approval = 'REJECTED', status = 'REJECTED' WHERE id = $1",
          [reimbursement.id]
        );
      }
    } else if (reviewerRole === 'CFO') {
      // CFO can only approve after APE approves
      if (reimbursement.ape_approval !== 'APPROVED') {
        return res.status(400).json({
          status: 'error',
          message: 'Forbidden: Reimbursement must be approved by Accounts Payable first'
        });
      }

      // Check double-approval guard for CFO
      if (reimbursement.cfo_approval !== 'PENDING') {
        return res.status(400).json({
          status: 'error',
          message: 'CFO has already reviewed this reimbursement'
        });
      }

      if (status === 'APPROVED') {
        await db.query(
          "UPDATE reimbursements SET cfo_approval = 'APPROVED' WHERE id = $1",
          [reimbursement.id]
        );
      } else {
        await db.query(
          "UPDATE reimbursements SET cfo_approval = 'REJECTED', status = 'REJECTED' WHERE id = $1",
          [reimbursement.id]
        );
      }
    }

    return res.status(200).json({
      status: 'success',
      message: `Reimbursement ${status.toLowerCase()} successfully`
    });
  } catch (error) {
    next(error);
  }
};

// GET /rest/reimbursements
exports.getReimbursements = async (req, res, next) => {
  try {
    const { id: userId, role } = req.user;
    let list = [];

    if (role === 'EMP') {
      // EMP sees their own
      const result = await db.query(
        `SELECT title, description, amount, status 
         FROM reimbursements 
         WHERE employee_id = $1 
         ORDER BY created_at DESC`,
        [userId]
      );
      list = result.rows;
    } else if (role === 'RM') {
      // RM sees PENDING from their subordinates
      const result = await db.query(
        `SELECT r.title, r.description, r.amount, r.status 
         FROM reimbursements r
         JOIN employee_assignments ea ON r.employee_id = ea.employee_id
         WHERE ea.manager_id = $1 AND r.rm_approval = 'PENDING' AND r.status = 'PENDING'
         ORDER BY r.created_at DESC`,
        [userId]
      );
      list = result.rows;
    } else if (role === 'APE') {
      // APE sees PENDING at APE level but APPROVED by RM
      const result = await db.query(
        `SELECT title, description, amount, status 
         FROM reimbursements 
         WHERE rm_approval = 'APPROVED' AND ape_approval = 'PENDING' AND status = 'PENDING'
         ORDER BY created_at DESC`
      );
      list = result.rows;
    } else if (role === 'CFO') {
      // CFO sees already APPROVED by APE
      const result = await db.query(
        `SELECT title, description, amount, status 
         FROM reimbursements 
         WHERE ape_approval = 'APPROVED'
         ORDER BY created_at DESC`
      );
      list = result.rows;
    }

    // Format output data to make sure amount is numeric
    const formatted = list.map(item => ({
      title: item.title,
      description: item.description,
      amount: Number(item.amount),
      status: item.status
    }));

    return res.status(200).json({
      status: 'success',
      data: {
        reimbursements: formatted
      }
    });
  } catch (error) {
    next(error);
  }
};

// GET /rest/reimbursements/:userId
exports.getSubordinateReimbursements = async (req, res, next) => {
  try {
    const { id: requesterId, role: requesterRole } = req.user;
    const targetUserId = req.params.userId;

    if (!targetUserId) {
      return res.status(400).json({
        status: 'error',
        message: 'User ID parameter is required'
      });
    }

    // Check if target user exists and has role EMP
    const targetUserCheck = await db.query('SELECT role FROM users WHERE id = $1', [targetUserId]);
    if (targetUserCheck.rows.length === 0) {
      return res.status(404).json({
        status: 'error',
        message: 'User not found'
      });
    }

    if (targetUserCheck.rows[0].role !== 'EMP') {
      return res.status(400).json({
        status: 'error',
        message: 'The requested user is not an employee'
      });
    }

    // Verify subordinate access:
    // RM can see if target reports to them
    // CFO can see all EMPs
    // EMP or APE cannot see
    if (requesterRole === 'RM') {
      const assignmentCheck = await db.query(
        'SELECT 1 FROM employee_assignments WHERE employee_id = $1 AND manager_id = $2',
        [targetUserId, requesterId]
      );
      if (assignmentCheck.rows.length === 0) {
        return res.status(403).json({
          status: 'error',
          message: 'Forbidden: You can only view reimbursements of your direct subordinates'
        });
      }
    } else if (requesterRole === 'CFO') {
      // Allowed
    } else {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden: You do not have permission to view this user\'s reimbursements'
      });
    }

    // Fetch reimbursements
    const result = await db.query(
      `SELECT title, description, amount, status 
       FROM reimbursements 
       WHERE employee_id = $1 
       ORDER BY created_at DESC`,
      [targetUserId]
    );

    const formatted = result.rows.map(item => ({
      title: item.title,
      description: item.description,
      amount: Number(item.amount),
      status: item.status
    }));

    return res.status(200).json({
      status: 'success',
      data: {
        reimbursements: formatted
      }
    });
  } catch (error) {
    next(error);
  }
};
