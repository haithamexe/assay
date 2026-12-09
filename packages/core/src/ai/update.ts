export const PACKAGE_NAME = '@haithamexe/assay';
export const UPDATE_COMMAND = `npm install -g ${PACKAGE_NAME}@latest`;

/** Whether `a` is a newer release than `b` (plain `x.y.z`; anything else, including a pre-release tag, is never newer). */
export function isNewer(a: string, b: string): boolean {
  const p = (v: string): number[] | undefined => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : undefined);
  const x = p(a);
  const y = p(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export interface UpdateCheck { current: string; latest: string | null; newer: boolean; command: string; error?: string }

/**
 * Ask the npm registry for the newest release. This is the only place Assay reaches the internet by itself, so it runs only on a
 * person's own action (`assay update`, the Check button) and sends nothing but a GET for the package's name.
 */
export async function checkForUpdate(current: string, fetchImpl: typeof fetch = fetch): Promise<UpdateCheck> {
  const base = { current, command: UPDATE_COMMAND };
  try {
    const res = await fetchImpl(`https://registry.npmjs.org/${PACKAGE_NAME.replace('/', '%2F')}/latest`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { ...base, latest: null, newer: false, error: `The npm registry answered ${res.status}.` };
    const v = (await res.json() as { version?: unknown }).version;
    if (typeof v !== 'string' || !/^\d+\.\d+\.\d+$/.test(v)) return { ...base, latest: null, newer: false, error: 'The npm registry gave no version.' };
    return { ...base, latest: v, newer: isNewer(v, current) };
  } catch (err) {
    return { ...base, latest: null, newer: false, error: `Couldn’t reach the npm registry (${err instanceof Error ? err.message : String(err)}).` };
  }
}
