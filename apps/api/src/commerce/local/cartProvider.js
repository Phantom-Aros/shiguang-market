import * as cartService from '../../services/cartService.js';

export function getCart(userId) {
  return cartService.getCart(userId);
}

export function upsertItem(userId, input) {
  return cartService.upsertCartItem(userId, input);
}

export function removeItem(userId, itemId) {
  return cartService.removeCartItem(userId, itemId);
}
