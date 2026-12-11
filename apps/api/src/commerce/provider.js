import { env } from '../env.js';
import * as localProducts from '../commerce/local/productProvider.js';
import * as shopifyProducts from './shopify/productProvider.js';
import * as localCart from './local/cartProvider.js';
import * as shopifyCart from './shopify/cartProvider.js';

const providers = {
  local: localProducts,
  shopify: shopifyProducts,
};

const cartProviders = {
  local: localCart,
  shopify: shopifyCart,
};

function getProvider(name) {
  const provider = providers[name];
  if (!provider) {
    throw new Error(`不支持的电商服务 Provider：${name}`);
  }
  return provider;
}

export function getProductProvider() {
  return getProvider(env.productProvider);
}

export function getCartProvider() {
  const provider = cartProviders[env.cartProvider];
  if (!provider) {
    throw new Error(`不支持的购物车 Provider：${env.cartProvider}`);
  }
  return provider;
}
