const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const { authenticate, authorize } = require('../middleware/auth');

// List employees - access rules handled inside controller based on role
router.get('/', authenticate, employeeController.getEmployees);

// Assign/Unassign employee to manager (CFO only)
router.post('/assign', authenticate, authorize(['CFO']), employeeController.assignManager);
router.delete('/assign', authenticate, authorize(['CFO']), employeeController.unassignManager);

module.exports = router;
