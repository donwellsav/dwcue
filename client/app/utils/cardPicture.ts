/** Compare a picture's JSON data, not the order its object keys arrived in.
 * The native JSON store sorts keys; arrays still preserve layer/run order. */
export function cardPictureKey(picture: { card: unknown; image: string }): string {
  return JSON.stringify(picture, (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    const object = value as Record<string, unknown>;
    // fromEntries keeps names such as __proto__ as ordinary own properties.
    return Object.fromEntries(Object.keys(object).sort().map(key => [key, object[key]]));
  });
}
