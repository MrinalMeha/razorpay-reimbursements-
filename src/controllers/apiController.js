exports.getStatus = (req, res, next) => {
  try {
    res.status(200).json({
      status: 'success',
      message: 'API is online and healthy',
      timestamp: new Date(),
      uptime: process.uptime()
    });
  } catch (error) {
    next(error);
  }
};
