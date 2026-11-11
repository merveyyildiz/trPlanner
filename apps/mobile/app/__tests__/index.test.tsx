import { APP_NAME, API_VERSION } from '@trplanner/shared';

describe('shared package integration', () => {
  it('imports APP_NAME from shared', () => {
    expect(APP_NAME).toBe('trPlanner');
  });

  it('imports API_VERSION from shared', () => {
    expect(API_VERSION).toBe('v1');
  });
});
