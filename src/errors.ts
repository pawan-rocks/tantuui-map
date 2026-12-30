export type MapErrorCode =
  | "INVALID_COORDINATE"
  | "INVALID_OPTIONS"
  | "INVALID_FEATURE"
  | "DUPLICATE_ID"
  | "NOT_FOUND"
  | "DESTROYED"
  | "UNKNOWN_PROVIDER";

export class MapError extends Error {
  readonly code: MapErrorCode;
  constructor(code: MapErrorCode, message: string) {
    super(message);
    this.name = "MapError";
    this.code = code;
  }
}
