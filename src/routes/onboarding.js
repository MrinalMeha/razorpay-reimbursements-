const express = require('express');
const router = express.Router();
const onboardingController = require('../controllers/onboardingController');

router.post('/register', onboardingController.register);
router.post('/login', onboardingController.login);
router.post('/logout', onboardingController.logout);

module.exports = router;
