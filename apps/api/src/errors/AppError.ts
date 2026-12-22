export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly hint?: string;

  constructor(statusCode: number, code: string, message: string, hint?: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.hint = hint;
  }
}

export class ServiceNotConfiguredError extends AppError {
  constructor(serviceName: string, envVarHint: string) {
    super(
      503,
      `${serviceName.toUpperCase()}_NOT_CONFIGURED`,
      `${serviceName} is not configured on the backend server.`,
      `Set ${envVarHint} in apps/api/.env and restart the API server.`,
    );
  }
}
