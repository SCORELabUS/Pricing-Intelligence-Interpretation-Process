import assert from 'node:assert/strict';
import test from 'node:test';
import { retrievePricingFromText } from 'pricing4ts/server';
import { createPricingAnalysisJob, getPricingAnalysisJobStatusOrResult } from '../src/api/analysis.js';
import type { Request, Response } from 'express';
import MinizincService from '../src/services/minizinc.service.js';
import { PricingOperation } from '../src/models/minizinc/minizinc.js';

function pricingYaml(maxQuantity = '6') {
  return `
saasName: Quota Example
syntaxVersion: '3.0'
version: '1'
createdAt: 2026-01-01
currency: EUR
features:
  members:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: true
  audit:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: false
usageLimits:
  seats:
    type: NON_RENEWABLE
    valueType: NUMERIC
    defaultValue: 5
    linkedFeatures: [members]
plans:
  BASIC:
    price: 10
    features: null
  PREMIUM:
    price: 50
    features: null
    usageLimits:
      seats:
        value: 40
addOns:
  auditLogs:
    price: 3
    availableFor: [BASIC]
    features:
      audit:
        value: true
  seatsPack:
    price: 4
    availableFor: [BASIC]
    dependsOn: [auditLogs]
    usageLimitsExtensions:
      seats:
        value: 5
    subscriptionConstraints:
      minQuantity: 2
      maxQuantity: ${maxQuantity}
      quantityStep: 2
`;
}

test('the optimal API job returns add-on quantities, quota and total price', async () => {
  let status;
  let body;
  const response = {
    status(code: number) {
      status = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as Response;
  createPricingAnalysisJob({
    file: { buffer: Buffer.from(pricingYaml()) },
    body: {
      operation: 'optimal',
      solver: 'minizinc',
      objective: 'minimize',
      filters: JSON.stringify({ usageLimits: { seats: 20 } }),
    },
  } as Request, response);
  assert.equal(status, 202, JSON.stringify(body));
  const { jobId } = body;

  for (let attempts = 0; attempts < 200; attempts++) {
    getPricingAnalysisJobStatusOrResult({ params: { jobId } } as Request, response);
    assert.equal(status, 200);
    if (body.status === 'COMPLETED' || body.status === 'FAILED') {
      assert.deepEqual(body.result?.optimal, {
        subscription: {
          plan: 'BASIC',
          addOns: ['auditLogs', 'seatsPack'],
          addOnQuantities: { auditLogs: 1, seatsPack: 4 },
          features: ['members', 'audit'],
          usageLimits: [{ seats: 25 }],
        },
        cost: '29 €',
      }, JSON.stringify(body));
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(`Optimization did not complete: ${JSON.stringify(body)}`);
});

test('explicit budget, item count and the contract maximum constrain quantities', async () => {
  const service = new MinizincService(retrievePricingFromText(pricingYaml()));
  const filters = { usageLimits: [{ seats: 30 }], features: ['audit'] };
  const result = await service.getOptimalSubscription(filters, true);
  assert.equal(result.subscription.addOnQuantities.seatsPack, 6);
  await assert.rejects(service.getOptimalSubscription({ ...filters, maxPrice: 36 }, true), /No solution/);
  await assert.rejects(service.getOptimalSubscription({ ...filters, maxSubscriptionSize: 7 }, true), /No solution/);
  const premium = await service.getOptimalSubscription({ usageLimits: { seats: 36 } }, true);
  assert.equal(premium.subscription.plan, 'PREMIUM');
});

test('maximum cost handles both finite and unlimited add-on contracts', async () => {
  const capped = new MinizincService(retrievePricingFromText(pricingYaml()));
  const unlimited = new MinizincService(retrievePricingFromText(pricingYaml('.inf')));
  const filters = { features: ['audit'] };
  const result = await capped.getOptimalSubscription(filters, false);
  assert.equal(result.subscription.addOnQuantities.seatsPack, 6);
  const affordable = await unlimited.getOptimalSubscription({ ...filters, maxPrice: 44 }, false);
  assert.equal(affordable.subscription.addOnQuantities.seatsPack, 6);
  assert.equal(affordable.cost, '37 €');
  await assert.rejects(unlimited.getOptimalSubscription(filters, false), /unbounded/);
  const premium = await unlimited.getOptimalSubscription({ usageLimits: { seats: 20 }, maxSubscriptionSize: 1 }, false);
  assert.equal(premium.subscription.plan, 'PREMIUM');
});

test('enumeration remains finite and uses one selection per add-on', async () => {
  const service = new MinizincService(retrievePricingFromText(pricingYaml('.inf')));
  const results = await service.getConfigurationSpace();
  assert.equal(results.length, 4);
  assert.equal(results.find(({ subscription }) => subscription.addOns.includes('seatsPack'))?.cost, '17 €');
});

test('an unlimited add-on can meet a quota with no budget or size filter', async () => {
  const service = new MinizincService(retrievePricingFromText(pricingYaml('.inf')));
  const result = await service.getOptimalSubscription({ usageLimits: { seats: 51.5 } }, true);
  assert.equal(result.subscription.addOnQuantities.seatsPack, 10);
  assert.deepEqual(result.subscription.usageLimits, [{ seats: 55 }]);
  assert.equal(result.cost, '53 €');
});

test('a plan with no add-ons still produces an optimal subscription', async () => {
  const pricing = retrievePricingFromText(pricingYaml().split('addOns:')[0].replace('defaultValue: false', 'defaultValue: true'));
  const result = await new MinizincService(pricing).getOptimalSubscription(undefined, true);
  assert.equal(result.subscription.plan, 'BASIC');
  assert.deepEqual(result.subscription.addOnQuantities, {});
  assert.equal(result.cost, '10 €');
});

const replacementPricing = `
saasName: Quota Replacement
syntaxVersion: '3.0'
version: '1'
createdAt: 2026-01-01
currency: EUR
features:
  members:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: true
usageLimits:
  seats:
    type: NON_RENEWABLE
    valueType: NUMERIC
    defaultValue: 100
    linkedFeatures: [members]
plans:
  BASIC:
    price: 10
    features: null
addOns:
  highQuota:
    price: 5
    usageLimits:
      seats:
        value: 500
  lowQuota:
    price: 4
    usageLimits:
      seats:
        value: 300
  zeroQuota:
    price: 1
    usageLimits:
      seats:
        value: 0
  seatsPack:
    price: 2
    usageLimitsExtensions:
      seats:
        value: 50
`;

test('a selected override replaces the plan quota before per-unit extensions are applied', async () => {
  const service = new MinizincService(retrievePricingFromText(replacementPricing));
  const replacement = await service.getOptimalSubscription({ usageLimits: { seats: 500 } }, true);
  assert.deepEqual(replacement.subscription.usageLimits, [{ seats: 500 }]);
  const extended = await service.getOptimalSubscription({ usageLimits: { seats: 590 } }, true);
  assert.deepEqual(extended.subscription.addOnQuantities, { highQuota: 1, seatsPack: 2 });
  assert.deepEqual(extended.subscription.usageLimits, [{ seats: 600 }]);
  assert.equal(extended.cost, '19 €');
});

test('binary enumeration distinguishes zero from no override and takes the highest selected override', async () => {
  const service = new MinizincService(retrievePricingFromText(replacementPricing));
  const { allSolutions } = await service.runPricingOperation(PricingOperation.CONFIGURATION_SPACE);
  assert.equal(allSolutions?.length, 16);
  const quotas = new Map(allSolutions?.map(solution =>
    [solution.selected_addons.join(''), solution.subscription_usage_limits[0]]
  ));
  assert.equal(quotas.get('0000'), 100);
  assert.equal(Math.abs(quotas.get('0010') ?? NaN), 0);
  assert.equal(quotas.get('0011'), 50);
  assert.equal(quotas.get('1101'), 550);
});

const legacyRetention = `saasName: Legacy retention
syntaxVersion: '3.1'
version: '1.0'
createdAt: '2026-12-14'
currency: EUR
features:
  dataRetentionMonths:
    type: INFORMATION
    valueType: NUMERIC
    defaultValue: 3
plans:
  BASE:
    price: 0
    unit: organization/month
    features: null
  PRO:
    price: 49
    unit: organization/month
    features:
      dataRetentionMonths: {value: 24}`;

test('analytics keeps plans distinct when a numeric feature is their only difference', async () => {
  const pricing = retrievePricingFromText(legacyRetention);
  const service = new MinizincService(pricing);
  const configurations = await service.getConfigurationSpace();
  assert.deepEqual(configurations.map(item => item.cost).sort(), ['0 €', '49 €']);
  await service.validatePricing();
  const cheapest = await service.getOptimalSubscription({ features: ['dataRetentionMonths'] }, true);
  assert.equal(cheapest.subscription.plan, 'BASE');
  assert.equal(cheapest.cost, '0 €');
  assert.equal(pricing.features.dataRetentionMonths.defaultValue, 3);
  assert.equal(pricing.plans?.PRO.features.dataRetentionMonths.value, 24);
});

test('numeric differences distinguish otherwise identical add-ons', async () => {
  const pricing = retrievePricingFromText(legacyRetention + '\n' + `addOns:
  RETENTION_A:
    price: 10
    availableFor: [PRO]
    features:
      dataRetentionMonths: {value: 36}
  RETENTION_B:
    price: 10
    availableFor: [PRO]
    features:
      dataRetentionMonths: {value: 48}`);
  const configurations = await new MinizincService(pricing).getConfigurationSpace();
  assert.equal(configurations.length, 5);
});
