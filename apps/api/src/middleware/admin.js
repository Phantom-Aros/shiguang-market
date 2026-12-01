import { fail } from '../utils/response.js';
import * as userRepository from '../repositories/userRepository.js';

/** @type {import('express').RequestHandler} */
export async function requireAdmin(req, res, next) {
  if (!req.userId) {
    return fail(res, '未登录', 'UNAUTHORIZED', 401);
  }

  try {
    const user = await userRepository.findById(req.userId);
    if (!user) {
      return fail(res, '用户不存在', 'NOT_FOUND', 404);
    }
    if (user.role !== 'admin') {
      return fail(res, '没有管理员权限', 'FORBIDDEN', 403);
    }
    req.userRole = user.role;
    next();
  } catch (error) {
    next(error);
  }
}
