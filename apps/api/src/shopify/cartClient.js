import { shopifyStorefrontQuery } from './storefrontClient.js';

const CART_FIELDS = `
  id
  checkoutUrl
  totalQuantity
  cost { totalAmount { amount currencyCode } }
  lines(first: 100) {
    nodes {
      id
      quantity
      merchandise {
        ... on ProductVariant {
          id
          title
          price { amount currencyCode }
          product {
            id
            title
            handle
            featuredImage { url altText }
          }
        }
      }
    }
  }
`;

export async function createCart(lines = []) {
  const data = await shopifyStorefrontQuery(
    `mutation CartCreate($input: CartInput!) {
      cartCreate(input: $input) {
        cart { ${CART_FIELDS} }
        userErrors { field message }
      }
    }`,
    { input: { lines } },
  );
  assertUserErrors(data.cartCreate);
  return data.cartCreate.cart;
}

export async function getCart(cartId) {
  const data = await shopifyStorefrontQuery(
    `query Cart($id: ID!) { cart(id: $id) { ${CART_FIELDS} } }`,
    { id: cartId },
  );
  return data.cart;
}

export async function addLines(cartId, lines) {
  const data = await shopifyStorefrontQuery(
    `mutation CartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!) {
      cartLinesAdd(cartId: $cartId, lines: $lines) {
        cart { ${CART_FIELDS} }
        userErrors { field message }
      }
    }`,
    { cartId, lines },
  );
  assertUserErrors(data.cartLinesAdd);
  return data.cartLinesAdd.cart;
}

export async function updateLines(cartId, lines) {
  const data = await shopifyStorefrontQuery(
    `mutation CartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!) {
      cartLinesUpdate(cartId: $cartId, lines: $lines) {
        cart { ${CART_FIELDS} }
        userErrors { field message }
      }
    }`,
    { cartId, lines },
  );
  assertUserErrors(data.cartLinesUpdate);
  return data.cartLinesUpdate.cart;
}

export async function updateCartAttributes(cartId, attributes) {
  const data = await shopifyStorefrontQuery(
    `mutation CartAttributesUpdate($cartId: ID!, $attributes: [AttributeInput!]!) {
      cartAttributesUpdate(cartId: $cartId, attributes: $attributes) {
        cart { ${CART_FIELDS} }
        userErrors { field message }
      }
    }`,
    { cartId, attributes },
  );
  assertUserErrors(data.cartAttributesUpdate);
  return data.cartAttributesUpdate.cart;
}

export async function removeLines(cartId, lineIds) {
  const data = await shopifyStorefrontQuery(
    `mutation CartLinesRemove($cartId: ID!, $lineIds: [ID!]!) {
      cartLinesRemove(cartId: $cartId, lineIds: $lineIds) {
        cart { ${CART_FIELDS} }
        userErrors { field message }
      }
    }`,
    { cartId, lineIds },
  );
  assertUserErrors(data.cartLinesRemove);
  return data.cartLinesRemove.cart;
}

function assertUserErrors(result) {
  if (result?.userErrors?.length) {
    throw new Error(result.userErrors.map((error) => error.message).join('; '));
  }
}
