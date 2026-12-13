// One error type for both backends. `errors` holds every problem when there is more than one
// (publishing a listing), so a form can show them all at once.
export class ApiError extends Error {
  constructor(message, { errors, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.errors = errors || [message];
    this.code = code;
  }
}
export const fail = (message, opts) => { throw new ApiError(message, opts); };
