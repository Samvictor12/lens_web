import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { addDuration } from '../utils/duration.js';

/**
 * Authentication Service
 * Handles user authentication, JWT token generation, and refresh tokens
 */
export class AuthService {
  constructor() {
    this.JWT_SECRET = process.env.JWT_SECRET || 'your-jwt-secret-key';
    this.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'your-refresh-token-secret';
    this.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '15m';
    this.REFRESH_TOKEN_EXPIRES_IN = process.env.REFRESH_TOKEN_EXPIRES_IN || '7d';
  }

  /**
   * Authenticate user with username and password
   * @param {string} username - Username
   * @param {string} password - Plain text password
   * @returns {Object} User data with tokens
   */
  async login(username, password) {
    try {
      // Find user by username
      const user = await prisma.user.findFirst({
        where: {
          username: username
        },
        include: {
          role: {
            include: {
              permissions: true
            }
          },
          departmentDetails: {
            select: { department: true }
          }
        }
      });

      if (!user) {
        console.log("User not found for username:", username);
        throw new APIError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
      }

      console.log("User found:", user.username, "Password hash:", user.password);

      // Check if user is deleted
      if (user.delete_status === true) {
        throw new APIError('You do not have login access. Please contact administrator.', 403, 'NO_LOGIN_ACCESS');
      }

      // Check if user account is active
      if (user.active_status === false) {
        throw new APIError('Your account is inactive. Please contact administrator for login access.', 403, 'ACCOUNT_INACTIVE');
      }

      // Check if login is enabled
      if (user.is_login === false) {
        throw new APIError('Login is not enabled for this account. Please contact administrator.', 403, 'LOGIN_NOT_ENABLED');
      }

      // Verify password
      const isPasswordValid = await bcrypt.compare(password, user.password);
      if (!isPasswordValid) {
        throw new APIError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
      }

      // Generate tokens
      const { accessToken, refreshToken } = await this.generateTokens(user);

      // Store refresh token in database
      await this.storeRefreshToken(user.id, refreshToken);

      // Remove password and flatten role object for response
      const { password: _, role, ...userWithoutPassword } = user;

      return {
        user: {
          ...userWithoutPassword,
          roleName: role?.name || null,
          roleId: user.role_id,
          department: user.departmentDetails?.department || null,
          permissions: role?.permissions || [],
        },
        accessToken,
        refreshToken,
        tokenType: 'Bearer',
        expiresIn: this.JWT_EXPIRES_IN
      };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error('Login error:', error);
      throw new APIError('Authentication failed', 500);
    }
  }

  /**
   * Generate access and refresh tokens
   * @param {Object} user - User object
   * @returns {Object} Access and refresh tokens
   */
  async generateTokens(user) {
    try {
      const payload = {
        userId: user.id,
        email: user.email,
        usercode: user.usercode,
        username: user.username,
        roleId: user.role_id,
        roleName: user.role?.name || null
      };

      const accessToken = jwt.sign(payload, this.JWT_SECRET, {
        expiresIn: this.JWT_EXPIRES_IN,
        issuer: 'lens-management',
        audience: 'lens-users'
      });

      const refreshToken = jwt.sign(
        { userId: user.id, tokenType: 'refresh' },
        this.REFRESH_TOKEN_SECRET,
        {
          expiresIn: this.REFRESH_TOKEN_EXPIRES_IN,
          issuer: 'lens-management',
          audience: 'lens-users'
        }
      );

      return { accessToken, refreshToken };
    } catch (error) {
      console.error('Token generation error:', error);
      throw new APIError('Token generation failed', 500);
    }
  }

  /**
   * Insert a refresh-token row for this device. Never upsert/replace by userId.
   * @param {number} userId - User ID
   * @param {string} refreshToken - Refresh token
   */
  async storeRefreshToken(userId, refreshToken) {
    try {
      // DB expiry must match JWT refresh lifetime from REFRESH_TOKEN_EXPIRES_IN
      let expiresAt;
      try {
        expiresAt = addDuration(new Date(), this.REFRESH_TOKEN_EXPIRES_IN);
      } catch (parseError) {
        console.error(
          'Invalid REFRESH_TOKEN_EXPIRES_IN, falling back to 7d:',
          parseError.message
        );
        expiresAt = addDuration(new Date(), '7d');
      }

      await prisma.refreshToken.create({
        data: {
          userId,
          token: refreshToken,
          expiresAt
        }
      });
    } catch (error) {
      console.error('Store refresh token error:', error);
      throw new APIError(
        'Failed to persist login session. Please try again or contact support.',
        500,
        'SESSION_PERSIST_FAILED'
      );
    }
  }

  /**
   * Refresh access token using refresh token
   * @param {string} refreshToken - Refresh token
   * @returns {Object} New access token and refresh token
   */
  async refreshAccessToken(refreshToken) {
    try {
      if (!refreshToken) {
        throw new APIError('Refresh token is required', 401);
      }

      // Verify refresh token JWT (rejects expired/invalid signatures)
      const decoded = jwt.verify(refreshToken, this.REFRESH_TOKEN_SECRET);

      if (!decoded?.userId) {
        throw new APIError('Invalid or expired refresh token', 401);
      }

      // Look up by presented token — not by userId unique
      const storedToken = await prisma.refreshToken.findUnique({
        where: { token: refreshToken },
        include: {
          user: {
            include: {
              role: {
                include: {
                  permissions: true
                }
              },
              departmentDetails: true
            }
          }
        }
      });

      if (
        !storedToken ||
        storedToken.userId !== decoded.userId ||
        new Date() > storedToken.expiresAt
      ) {
        throw new APIError('Invalid or expired refresh token', 401);
      }

      // Check if user is still active
      if (!storedToken.user.active_status || storedToken.user.delete_status) {
        throw new APIError('User account is not active', 401);
      }

      // Generate new access token
      const payload = {
        userId: storedToken.user.id,
        email: storedToken.user.email,
        usercode: storedToken.user.usercode,
        username: storedToken.user.username,
        roleId: storedToken.user.role_id,
        roleName: storedToken.user.role?.name || null
      };

      const accessToken = jwt.sign(payload, this.JWT_SECRET, {
        expiresIn: this.JWT_EXPIRES_IN,
        issuer: 'lens-management',
        audience: 'lens-users'
      });

      return {
        accessToken,
        refreshToken, // Reuse the same refresh token to support concurrent refreshes in multi-tab setups
        tokenType: 'Bearer',
        expiresIn: this.JWT_EXPIRES_IN
      };
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        throw new APIError('Invalid refresh token', 401);
      }
      if (error instanceof APIError) throw error;
      console.error('Refresh token error:', error);
      throw new APIError('Token refresh failed', 500);
    }
  }

  /**
   * Normal logout is token-scoped. Do not wipe sibling sessions for this user.
   * @param {number} _userId - User ID (unused; revoke via logoutByRefreshToken)
   */
  async logout(_userId) {
    return { message: 'Logged out successfully' };
  }

  /**
   * Admin / credential-change: revoke every refresh row for a user.
   * @param {number} userId - User ID
   */
  async revokeAllUserSessions(userId) {
    try {
      await prisma.refreshToken.deleteMany({
        where: { userId }
      });
      return { message: 'Logged out successfully' };
    } catch (error) {
      console.error('Revoke all user sessions error:', error);
      return { message: 'Logged out successfully' };
    }
  }

  /**
   * Revoke session by refresh token (no access token required).
   * Verifies JWT and deletes matching RefreshToken row only when token matches DB.
   * @param {string} refreshToken
   */
  async logoutByRefreshToken(refreshToken) {
    try {
      if (!refreshToken) {
        return { message: 'Logged out successfully' };
      }

      let decoded;
      try {
        decoded = jwt.verify(refreshToken, this.REFRESH_TOKEN_SECRET);
      } catch {
        // Invalid/expired refresh — nothing to revoke
        return { message: 'Logged out successfully' };
      }

      if (!decoded?.userId) {
        return { message: 'Logged out successfully' };
      }

      await prisma.refreshToken.deleteMany({
        where: {
          token: refreshToken,
          userId: decoded.userId
        }
      });

      return { message: 'Logged out successfully' };
    } catch (error) {
      console.error('Logout by refresh token error:', error);
      return { message: 'Logged out successfully' };
    }
  }

  /**
   * Validate access token and return user data
   * @param {string} token - Access token
   * @returns {Object} User data
   */
  async validateToken(token) {
    try {
      const decoded = jwt.verify(token, this.JWT_SECRET);

      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        include: {
          role: {
            include: {
              permissions: true
            }
          },
          departmentDetails: true
        }
      });

      if (!user || !user.active_status || user.delete_status) {
        throw new APIError('User not found or inactive', 401);
      }

      return user;
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        throw new APIError('Invalid token', 401);
      }
      throw error;
    }
  }

  /**
   * Get current user profile
   * @param {number} userId - User ID
   * @returns {Object} User profile
   */
  async getProfile(userId) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          phonenumber: true,
          alternatenumber: true,
          bloodgroup: true,
          usercode: true,
          address: true,
          city: true,
          state: true,
          pincode: true,
          department_id: true,
          active_status: true,
          createdAt: true,
          updatedAt: true,
          role: {
            select: {
              id: true,
              name: true,
              permissions: {
                select: {
                  action: true,
                  subject: true
                }
              }
            }
          },
          departmentDetails: {
            select: {
              id: true,
              name: true
            }
          }
        }
      });

      if (!user) {
        throw new APIError('User not found', 404);
      }

      return user;
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error('Get profile error:', error);
      throw new APIError('Failed to get user profile', 500);
    }
  }

  /**
   * Change user password
   * @param {number} userId - User ID
   * @param {string} currentPassword - Current password
   * @param {string} newPassword - New password
   */
  async changePassword(userId, currentPassword, newPassword) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId }
      });

      if (!user) {
        throw new APIError('User not found', 404);
      }

      // Verify current password
      const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password);
      if (!isCurrentPasswordValid) {
        throw new APIError('Current password is incorrect', 400);
      }

      // Hash new password
      const hashedNewPassword = await bcrypt.hash(newPassword, 10);

      // Update password
      await prisma.user.update({
        where: { id: userId },
        data: {
          password: hashedNewPassword,
          updatedAt: new Date(),
          updatedBy: userId
        }
      });

      // Password change: revoke every device session so all must re-login
      await this.revokeAllUserSessions(userId);

      return { message: 'Password changed successfully' };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error('Change password error:', error);
      throw new APIError('Failed to change password', 500);
    }
  }

  /**
   * Get all active sessions for admin
   * @returns {Array} Active sessions
   */
  async getActiveSessions() {
    try {
      const sessions = await prisma.refreshToken.findMany({
        where: {
          expiresAt: {
            gt: new Date()
          }
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              usercode: true,
              role: {
                select: {
                  name: true
                }
              }
            }
          }
        },
        orderBy: {
          updatedAt: 'desc'
        }
      });

      return sessions.map(session => ({
        userId: session.userId,
        userName: session.user.name,
        email: session.user.email,
        usercode: session.user.usercode,
        role: session.user.role?.name,
        lastActivity: session.updatedAt,
        createdAt: session.createdAt
      }));
    } catch (error) {
      console.error('Get active sessions error:', error);
      throw new APIError('Failed to get active sessions', 500);
    }
  }
}

export default AuthService;