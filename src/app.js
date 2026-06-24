const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');

const onboardingsRouter = require('./routes/onboardings');
const rolesRouter = require('./routes/roles');
const employeesRouter = require('./routes/employees');
const reimbursementsRouter = require('./routes/reimbursements');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Global middleware
app.use(cors({ origin: true, credentials: true }));
app.use(morgan('dev'));
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/rest/onboardings', onboardingsRouter);
app.use('/rest/roles', rolesRouter);
app.use('/rest/employees', employeesRouter);
app.use('/rest/reimbursements', reimbursementsRouter);

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Reimbursements API is running' });
});

// Centralised error handler
app.use(errorHandler);

module.exports = app;
