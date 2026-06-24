const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const requireRole = require('../middleware/role');
const employeeService = require('../services/employee.service');

// GET /rest/employees  — RM, APE, CFO (filtered inside service)
router.get('/', authenticate, requireRole('RM', 'APE', 'CFO'), async (req, res, next) => {
  try {
    const employees = await employeeService.listEmployees(req.user);
    res.status(200).json({ status: 'success', data: employees });
  } catch (err) {
    next(err);
  }
});

// POST /rest/employees/assign  — CFO only
router.post('/assign', authenticate, requireRole('CFO'), async (req, res, next) => {
  try {
    const { userId, managerId } = req.body;
    if (!userId || !managerId) {
      return res.status(400).json({ status: 'error', message: 'userId and managerId are required' });
    }
    const result = await employeeService.assignManager(Number(userId), Number(managerId));
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
});

// DELETE /rest/employees/assign  — CFO only
router.delete('/assign', authenticate, requireRole('CFO'), async (req, res, next) => {
  try {
    const { userId, managerId } = req.body;
    if (!userId || !managerId) {
      return res.status(400).json({ status: 'error', message: 'userId and managerId are required' });
    }
    const result = await employeeService.unassignManager(Number(userId), Number(managerId));
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
