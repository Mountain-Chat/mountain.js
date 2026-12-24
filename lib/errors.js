'use strict';

class MountainError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}

class APIError extends MountainError {
  constructor(status, code, message, retryAfter = null) {
    super(`${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
    this.apiMessage = message;
    this.retryAfter = retryAfter;
  }
}

class GatewayError extends MountainError {}

module.exports = { MountainError, APIError, GatewayError };
