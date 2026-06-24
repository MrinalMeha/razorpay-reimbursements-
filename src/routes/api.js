const express = require('express');
const router = express.Router();
const apiController = require('../controllers/apiController');

// Status check route
router.get('/status', apiController.getStatus);

module.exports = router;
