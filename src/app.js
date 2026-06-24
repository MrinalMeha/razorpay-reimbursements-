const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const apiRouter = require('./routes/api');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Middleware
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api', apiRouter);

// Root path fallback
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to the KRMU Onclass Assignment API',
    status: 'Running',
    endpoints: {
      status: '/api/status'
    }
  });
});

// Error handling middleware
app.use(errorHandler);

module.exports = app;
