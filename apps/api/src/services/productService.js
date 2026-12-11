import * as localProductProvider from '../commerce/local/productProvider.js';

/**
 * @param {number} [limit]
 */
export async function listSamples(limit = 4) {
  return localProductProvider.listSamples(limit);
}

/**
 * @param {string} productId
 */
export async function getProduct(productId) {
  return localProductProvider.getProduct(productId);
}
