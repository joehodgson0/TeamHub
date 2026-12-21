export class RegistrationError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
    readonly missing: string[] = [],
  ) {
    super(message);
    this.name = "RegistrationError";
  }
}
