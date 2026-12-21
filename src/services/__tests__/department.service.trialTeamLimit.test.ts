import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ apiClient: { get } }));

import { departmentService } from '../department.service';

const answer = (status: string | undefined, maxDepartments: unknown) => {
  get.mockResolvedValue({
    data: {
      success: true,
      data: {
        plan: { limits: { maxDepartments } },
        ...(status === undefined ? {} : { subscription: { status } }),
      },
    },
  });
};

describe('departmentService.getPlanTeamLimit', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('a trial has no team limit to show: the plan underneath is Free with 1 team', async () => {
    answer('trialing', 1);
    expect(await departmentService.getPlanTeamLimit()).toBeUndefined();
  });

  it.each(['active', 'none', undefined])(
    'CONTROL: status %s keeps the plan limit',
    async (status) => {
      answer(status, 1);
      expect(await departmentService.getPlanTeamLimit()).toBe(1);
    }
  );
});
