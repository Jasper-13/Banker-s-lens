/**
 * Scoring guidance for the qualitative factors. Order matches the `qual` parameter table.
 * Each factor is scored 1 (weak) to 5 (strong). `levels` describes what 1 to 5 look like.
 */
export interface Rubric {
  ask: string;
  levels: [string, string, string, string, string];
}

export const RUBRICS: Rubric[] = [
  {
    ask: 'Track record, depth of the team and a plan for succession.',
    levels: [
      'Weak or untested team, one person runs everything, past failures',
      'Thin team with a short track record',
      'Adequate team, some dependence on key people',
      'Experienced team with a good record',
      'Proven, deep team with a clear succession plan',
    ],
  },
  {
    ask: 'Direction of the industry and how cyclical it is.',
    levels: [
      'Shrinking or structurally challenged',
      'Weak or highly cyclical',
      'Stable and average',
      'Growing with supportive policy',
      'Strong long-term growth and high barriers to entry',
    ],
  },
  {
    ask: 'Share, brand and pricing power against competitors.',
    levels: ['Marginal player and price taker', 'Small and under pressure from larger rivals', 'Established mid-sized participant', 'Strong brand or share in key segments', 'Clear leader with pricing power'],
  },
  {
    ask: 'Quality and timeliness of audited accounts, board oversight, related-party dealings.',
    levels: [
      'Qualified opinion, late or unreliable accounts, opaque related-party dealings',
      'Weak controls, late filing or a small auditor',
      'Audited on time with acceptable disclosure',
      'Reputable auditor, clean opinion, good board oversight',
      'Best-practice governance with an independent board and full transparency',
    ],
  },
  {
    ask: 'How the borrower has behaved on existing facilities with this bank and others.',
    levels: ['Defaults, restructurings or covenant breaches', 'Frequent overdue amounts or excesses', 'Occasional slippage that was resolved', 'Clean record', 'Long clean record with the main account flows through the bank'],
  },
  {
    ask: 'Strength and commitment of the owner or parent.',
    levels: ['None, or the sponsor is a drain on the company', 'Weak and with no commitment', 'Moral support only', 'Credible sponsor with a record of support', 'Strong sponsor with legally binding support'],
  },
  {
    ask: 'Unhedged FX debt, import dependence, licence and regulatory risk, key operating risks.',
    levels: [
      'Heavy unhedged FX debt or import dependence, or high regulatory risk',
      'Material exposure with limited mitigation',
      'Some exposure that is partly mitigated',
      'Small exposure that is well managed',
      'Natural hedge or negligible exposure',
    ],
  },
  {
    ask: 'Reliance on a few customers or suppliers.',
    levels: ['One customer or supplier is over half the business', 'A few names make up most of the business', 'Moderate concentration', 'Diversified', 'Highly diversified'],
  },
];
