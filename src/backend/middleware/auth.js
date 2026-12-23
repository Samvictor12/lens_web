import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';
import { isAdminUser } from '../utils/freeLensApproval.js';

const JWT_SECRET = process.env.JWT_SECRET || 'your-jwt-secret-key';

export const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication token is required'
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);

    // Get user with role and permissions
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        phonenumber: true,
        usercode: true,
        is_login: true,
        active_status: true,
        delete_status: true,
        role_id: true,
        role: {
          select: {
            id: true,
            name: true,
            permissions: {
              select: { action: true, subject: true }
            },
          }
        },
        departmentDetails: {
          select: { department: true }
        }
      }
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User not found'
      });
    }

    if (user.delete_status === true) {
      return res.status(403).json({
        success: false,
        message: 'Account has been removed. Please contact administrator.'
      });
    }

    if (user.active_status === false) {
      return res.status(403).json({
        success: false,
        message: 'Account is inactive. Please contact administrator.'
      });
    }

    req.user = user;
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({
        success: false,
        message: 'Invalid token'
      });
    }

    console.error('Authentication error:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

export const requireRole = ({ module, actions = [] }) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    // No role assigned to the user
    if (!req.user.role) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }

    // Admin role bypasses all permission checks
    if (isAdminUser(req.user)) {
      return next();
    }

    let permissions = req.user.role.permissions || [];

    if (module) {
      permissions = permissions.filter(p => p.subject === module || p.subject === 'all');
    }

    const allowedPermission = actions.length === 0 || actions.some(action =>
      permissions.some(p => p.action === action)
    );

    if (!allowedPermission) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }

    next();
  };
};

export const checkPermission = (action, subject) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    const hasPermission =
      isAdminUser(req.user) ||
      req.user.role.permissions.some(
        (p) =>
          (p.action === action && p.subject === subject) ||
          (p.action === action && p.subject === 'all')
      );

    if (!hasPermission) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }

    next();
  };
};



