/** Convert Mongoose lean records to plain RSC props (ObjectIds and Dates become strings). */
export function serialize<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}
