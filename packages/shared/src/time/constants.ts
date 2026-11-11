/**
 * Resolve forward: 02:30 during a spring-forward gap becomes 03:30.
 * The UI should show a notice when this happens.
 */
export const DST_GAP_POLICY = 'resolve-forward' as const;
