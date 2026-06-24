const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const requireRole = require('../middleware/role');
const employeeService = require('../services/employee.service');

// POST /rest/roles/assign  — CFO only
router.post('/assign', authenticate, requireRole('CFO'), async (req, res, next) => {
  try {
    const { userId, role } = req.body;
    if (!userId || !role) {
      return res.status(400).json({ status: 'error', message: 'userId and role are required' });
    }
    const result = await employeeService.assignRole(Number(userId), role);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
