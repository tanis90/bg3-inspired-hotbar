export class LayoutError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = "LayoutError";
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return { name: this.name, code: this.code, message: this.message, details: this.details };
  }
}

export function layoutError(code, message, details = null) {
  return new LayoutError(code, message, details);
}
