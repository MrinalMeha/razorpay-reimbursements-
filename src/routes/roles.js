const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const { authenticate, authorize } = require('../middleware/auth');

// Role assignment route, only accessible by CFO
router.post('/assign', authenticate, authorize(['CFO']), employeeController.assignRole);

module.exports = router;
