import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.isProduction ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'headers.authorization',
      'headers.cookie',
      '*.apiKey',
      '*.accessToken',
      '*.refreshToken',
      '*.password',
      '*.token',
    ],
    censor: '[REDACTED]',
  },
});
