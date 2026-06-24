const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const onboardingRouter = require('./routes/onboarding');
const rolesRouter = require('./routes/roles');
const employeesRouter = require('./routes/employees');
const reimbursementsRouter = require('./routes/reimbursements');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Middleware
app.use(cors({
  origin: true,
  credentials: true
}));
app.use(morgan('dev'));
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/rest/onboardings', onboardingRouter);
app.use('/rest/roles', rolesRouter);
app.use('/rest/employees', employeesRouter);
app.use('/rest/reimbursements', reimbursementsRouter);

// Root path fallback
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to the Reimbursements Management API',
    status: 'Running'
  });
});

// Error handling middleware
app.use(errorHandler);

module.exports = app;
