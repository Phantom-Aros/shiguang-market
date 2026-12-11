import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../.env') });

function required(key) {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  redisUrl: required('REDIS_URL'),
  jwtAccessSecret: required('JWT_ACCESS_SECRET'),
  jwtRefreshSecret: required('JWT_REFRESH_SECRET'),
  smsDevCode: process.env.SMS_DEV_CODE ?? '123456',
  wechatAppId: process.env.WECHAT_APP_ID ?? '',
  wechatAppSecret: process.env.WECHAT_APP_SECRET ?? '',
  /** 生产环境 CORS 白名单，逗号分隔；留空则不允许跨域 */
  corsOrigins: (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  minioEndpoint: process.env.MINIO_ENDPOINT ?? 'localhost',
  minioPort: Number(process.env.MINIO_PORT ?? 9000),
  minioAccessKey: process.env.MINIO_ACCESS_KEY ?? 'minioadmin',
  minioSecretKey: process.env.MINIO_SECRET_KEY ?? 'minioadmin',
  minioBucket: process.env.MINIO_BUCKET ?? 'shiguang',
  minioUseSsl: process.env.MINIO_USE_SSL === 'true',
  shopifyStoreDomain: process.env.SHOPIFY_STORE_DOMAIN ?? '',
  shopifyStorefrontToken: process.env.SHOPIFY_STOREFRONT_TOKEN ?? '',
  shopifyAdminToken: process.env.SHOPIFY_ADMIN_TOKEN ?? '',
  shopifyApiVersion: process.env.SHOPIFY_API_VERSION ?? '2025-01',
  shopifyLocationId: process.env.SHOPIFY_LOCATION_ID ?? '',
  shopifyWebhookSecret: process.env.SHOPIFY_WEBHOOK_SECRET ?? '',
  productProvider: process.env.NODE_ENV === 'test'
    ? 'local'
    : process.env.PRODUCT_PROVIDER ?? 'local',
  cartProvider: process.env.NODE_ENV === 'test'
    ? 'local'
    : process.env.CART_PROVIDER ?? 'local',
  orderProvider: process.env.NODE_ENV === 'test'
    ? 'local'
    : process.env.ORDER_PROVIDER ?? 'local',
  isProduction: process.env.NODE_ENV === 'production',
};

for (const [name, value] of Object.entries({
  PRODUCT_PROVIDER: env.productProvider,
  CART_PROVIDER: env.cartProvider,
  ORDER_PROVIDER: env.orderProvider,
})) {
  if (!['local', 'shopify'].includes(value)) {
    throw new Error(`${name} must be local or shopify`);
  }
}
