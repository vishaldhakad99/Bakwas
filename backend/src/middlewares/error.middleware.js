import { ApiError } from '../utils/apiError.js';
import { logger } from '../utils/logger.js';
import { ENV } from '../config/env.js';

const normalizeError = (err) => {
  if (err instanceof ApiError) {
    return err;
  }

  if (err.name === 'CastError') {
    return new ApiError(400, `Invalid ${err.path || 'resource'} identifier`, [], err.stack);
  }

  if (err.code === 11000) {
    const duplicateFields = Object.keys(err.keyValue || {}).join(', ');
    const detail = duplicateFields ? ` (${duplicateFields})` : '';
    return new ApiError(409, `Record already exists${detail}`, [], err.stack);
  }

  if (err.name === 'MulterError') {
    return new ApiError(400, `File upload error: ${err.message}`, [], err.stack);
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return new ApiError(401, 'Invalid or expired authentication token', [], err.stack);
  }

  const statusCode = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  const message = err.message || 'Internal Server Error';
  return new ApiError(statusCode, message, err?.errors || [], err.stack);
};

export const errorHandler = (err, req, res, next) => {
  const error = normalizeError(err);

  const response = {
    success: false,
    statusCode: error.statusCode,
    message: error.message,
    errors: error.errors || []
  };

  if (ENV.NODE_ENV !== 'production' && error.stack) {
    response.stack = error.stack;
  }

  logger.error(`[${req.method}] ${req.originalUrl} - ${error.statusCode} - ${error.message}`);

  return res.status(error.statusCode).json(response);
};
