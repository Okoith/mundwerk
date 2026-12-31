/**
 * Dollars per million tokens, which is the same as millionths of a dollar per token.
 * https://platform.claude.com/docs/en/about-claude/pricing, looked up on 2026-12-31.
 *
 * Also the list of models that can be used: without a price nobody could keep the limit.
 */
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-6': { input: 2, output: 10 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-opus-5-6': { input: 4, output: 20 },
  'claude-opus-5-5': { input: 4, output: 20 },
  // Up to 100,000 tokens of input, far more than a recipe has.
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};

export const PRICED_MODELS = Object.keys(PRICES);

/** In millionths of a dollar. */
export function costOf(model: string, tokens: { input: number; output: number }): number {
  const price = PRICES[model];
  if (!price) throw new Error(`No price for ${model}`);
  return Math.ceil(tokens.input * price.input + tokens.output * price.output);
}
