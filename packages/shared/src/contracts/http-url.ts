import { z } from 'zod';

// http(s) link fields (booking URLs, restaurant website). The scheme is normalised to lowercase
// because the Postgres CHECK `~ '^https?://'` is case-sensitive while URL parsing accepts `Https://`.
// Output type is still `string`; only the scheme is rewritten, the rest of the URL is untouched.
export const HttpUrlField = z
  .url({ protocol: /^https?$/ })
  .max(2000)
  .transform((value) => value.replace(/^https?(?=:\/\/)/i, (scheme) => scheme.toLowerCase()));
