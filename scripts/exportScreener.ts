/**
 * Developer utility: writes the Screener workbook for a set of companies and the engine's expected values, so
 * LibreOffice can recalculate the formulas and be compared with the TypeScript screen (scripts/parityScreener.py).
 *
 * Usage: npx tsx scripts/exportScreener.ts <outputDir> [normal|edited]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyCompany } from '../src/engine/company';
import { sampleCompany, samplePeers } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import type { ParamOverrides } from '../src/credit/params';
import { buildScreenerWorkbook, screenerToBytes } from '../src/io/screenerSheet';
import { screenerLayout, SCR_FIRST_COL } from '../src/io/screenerLayout';
import { SCREEN_CALCS } from '../src/valuation/screenSet';

const out = process.argv[2];
if (!out) {
  console.error('Usage: npx tsx scripts/exportScreener.ts <outputDir> [normal|edited]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const variant = process.argv[3] ?? 'normal';

const peers = samplePeers();
const oneYear: Company = { ...peers[1], id: 'one_year', name: 'One Year Ltd (fictional)', years: [2025], data: { '2025': peers[1].data['2025'] } };
const twin: Company = { ...peers[0], id: 'twin', name: 'Northern Cement twin (fictional)' };
const noData: Company = { ...emptyCompany('Zzz No Data Ltd'), id: 'nodata' };
// a company with a governance score missing and no price, so n.m. has to flow
const partial: Company = { ...peers[1], id: 'partial', name: 'Partial Ltd (fictional)', valuation: { v: { gv1: 4, gv3: 5 }, text: {} } };
const companies: Company[] = [sampleCompany(), ...peers, oneYear, twin, noData, partial];

let overrides: ParamOverrides = {};
if (variant === 'edited') {
  overrides = { 'gem.1.w': 25, 'gem.7.t2': 2, 'gem.2.nm': 2, gate_icr: 2, gate_hard: 0, gate_fcf_years: 1, gem_min_years: 3, gem_qual_default: 4, gate_z: 1.8 };
}

const { wb, rows } = buildScreenerWorkbook(companies, overrides);
writeFileSync(join(out, 'sample.xlsx'), Buffer.from(await screenerToBytes(wb)));
const lay = screenerLayout();
writeFileSync(
  join(out, 'expected.json'),
  JSON.stringify(
    {
      firstCol: SCR_FIRST_COL,
      layout: { rank: lay.rank, score: lay.score, gates: lay.gates, status: lay.status, calcRows: lay.calcRows },
      calcKeys: SCREEN_CALCS.map((c) => c.key),
      companies: rows.map((r) => ({ name: r.name, status: r.status, rank: r.rank, score: r.score, gatesFailed: r.gatesFailed, values: r.result.values })),
    },
    null,
    2,
  ),
);
console.log('wrote', join(out, 'sample.xlsx'), rows.map((r) => `${r.rank ?? '-'}:${r.status}`).join(' '));
