import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { isAdminUser } from '../utils/freeLensApproval.js';

const mockFindUnique = vi.fn();

vi.mock('../config/prisma.js', () => ({
  default: {
    user: {
      findUnique: mockFindUnique,
    },
  },
}));

const { authenticateToken } = await import('../middleware/auth.js');

describe('Free Lens admin authorization', () => {
  beforeEach(() => {
    mockFindUnique.mockReset();
  });

  it('treats System (role_id 1 / role System) and Admin users as admins', () => {
    expect(isAdminUser({ role_id: 1, role: { id: 1, name: 'System' } })).toBe(true);
    expect(isAdminUser({ role: { name: 'System' } })).toBe(true);
    expect(isAdminUser({ role_id: 7, role: { id: 7, name: 'Admin' } })).toBe(true);
    expect(isAdminUser({ roleName: 'admin', roleId: 7 })).toBe(true);
  });

  it('rejects non-admin roles', () => {
    expect(isAdminUser({ role_id: 2, role: { id: 2, name: 'Sales' } })).toBe(false);
    expect(isAdminUser({ role_id: 5, role: { id: 5, name: 'Delivery' } })).toBe(false);
    expect(isAdminUser(null)).toBe(false);
  });

  it('authenticateToken selects role_id and role.id so System Admin passes isAdminUser', async () => {
    const token = jwt.sign(
      { userId: 1, roleId: 1, roleName: 'System' },
      process.env.JWT_SECRET || 'your-jwt-secret-key'
    );
    mockFindUnique.mockResolvedValue({
      id: 1,
      username: 'system',
      email: 'system@lensbilling.com',
      name: 'System Admin',
      role_id: 1,
      active_status: true,
      delete_status: false,
      role: {
        id: 1,
        name: 'System',
        permissions: [{ action: 'manage', subject: 'all' }],
      },
      departmentDetails: null,
    });

    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    await authenticateToken(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(mockFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          role_id: true,
          role: expect.objectContaining({
            select: expect.objectContaining({ id: true, name: true }),
          }),
        }),
      })
    );
    expect(isAdminUser(req.user)).toBe(true);
  });
});
