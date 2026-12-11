// An error that maps to an HTTP status and a message safe to show the user.
export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
