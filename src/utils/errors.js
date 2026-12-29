'use strict';

class AppError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class BadRequestError extends AppError {
  constructor(message = 'Invalid request', details) {
    super(400, message, 'BAD_REQUEST', details);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, message, 'UNAUTHORIZED');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Access denied') {
    super(403, message, 'FORBIDDEN');
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, message, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details) {
    super(409, message, 'CONFLICT', details);
  }
}

class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests. Please try again later.') {
    super(429, message, 'RATE_LIMITED');
  }
}

class PayloadTooLargeError extends AppError {
  constructor(message = 'Request payload exceeds allowed size limit') {
    super(413, message, 'PAYLOAD_TOO_LARGE');
  }
}

function toSafeHttpError(err, isProd = false) {
  if (err && err.isOperational) {
    return {
      statusCode: err.statusCode,
      body: {
        success: false,
        code: err.code,
        error: err.message,
        ...(err.statusCode === 401 ? { unauthorized: true } : {}),
        ...(err.details ? { details: err.details } : {})
      }
    };
  }
  return {
    statusCode: 500,
    body: {
      success: false,
      code: 'INTERNAL_ERROR',
      error: isProd ? 'An unexpected server error occurred.' : (err?.message || 'Internal server error')
    }
  };
}

module.exports = {
  AppError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  TooManyRequestsError,
  PayloadTooLargeError,
  toSafeHttpError
};
