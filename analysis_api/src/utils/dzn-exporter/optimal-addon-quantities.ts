import { Pricing } from 'pricing4ts';
import { FilterCriteria } from '../../types.js';
import { calculateAddOnsUsageLimitsExtensionsMatrix, calculateAddOnsUsageLimitsMatrix, getAddOnPrices } from '../helpers/add-ons.js';
import { calculatePlanUsageLimitsMatrix, getPlanPrices } from '../helpers/plans.js';
import { priceInCents, UNLIMITED_VALUE } from './number-utils.js';
import { getRequestedUsageLimits } from './pricing-dzn-exporter.js';

export function getOptimalAddOnQuantities(pricing: Pricing, filters: FilterCriteria | undefined, minimize: boolean) {
  const addOns = pricing.addOns ?? {};
  const usageLimits = pricing.usageLimits ?? {};
  const extensions = calculateAddOnsUsageLimitsExtensionsMatrix(usageLimits, addOns);
  const replacements = calculateAddOnsUsageLimitsMatrix(usageLimits, addOns);
  const requested = getRequestedUsageLimits(pricing, filters);
  const unitPrices = getAddOnPrices(addOns).map(priceInCents);
  const planQuotas = calculatePlanUsageLimitsMatrix(usageLimits, pricing.plans ?? {});
  const planPrices = getPlanPrices(pricing.plans).map(priceInCents);
  const minimumPlanPrice = planPrices.length ? Math.min(...planPrices) : 0;
  const remainingBudget = filters?.maxPrice === undefined
    ? Infinity : priceInCents(filters.maxPrice) - minimumPlanPrice;
  const remainingSlots = filters?.maxSubscriptionSize === undefined
    ? Infinity : Math.floor(filters.maxSubscriptionSize) - Number(planPrices.length > 0);

  const bounds = Object.values(addOns).map((addOn, index) => {
    const scalable = Object.keys(addOn.features ?? {}).length === 0
      && Object.keys(addOn.usageLimits ?? {}).length === 0
      && Object.keys(addOn.usageLimitsExtensions ?? {}).length > 0;
    const { minQuantity = 1, maxQuantity = Infinity, quantityStep = 1 } =
      scalable ? addOn.subscriptionConstraints ?? {} : { maxQuantity: 1 };
    if (!Number.isSafeInteger(minQuantity) || minQuantity < 0
      || !Number.isSafeInteger(quantityStep) || quantityStep < 1
      || (maxQuantity !== Infinity && (!Number.isSafeInteger(maxQuantity) || maxQuantity < minQuantity))) {
      throw new Error(`Invalid subscription quantities for add-on ${addOn.name}.`);
    }

    // Pricing4TS uses UNLIMITED_VALUE for the default maximum.
    const commercialMax = maxQuantity === UNLIMITED_VALUE ? Infinity : maxQuantity;
    const budgetMax = unitPrices[index] > 0 ? Math.floor(remainingBudget / unitPrices[index]) : Infinity;
    return {
      min: minQuantity,
      max: Math.max(0, Math.min(commercialMax, budgetMax, remainingSlots)),
      step: quantityStep,
    };
  });

  const minimumQuota = requested.map((_, usage) => {
    // Include the worst reductions to keep the bound safe when another add-on lowers a quota.
    return Math.min(0, ...planQuotas.map(row => row[usage]), ...replacements.map(row => row[usage]))
      + bounds.reduce((total, { max }, index) => {
        const extension = extensions[index][usage];
        if (extension >= 0) return total;
        if (max === Infinity) {
          throw new Error('Set maxPrice or maxSubscriptionSize to optimize an unlimited add-on that reduces a quota.');
        }
        return total + extension * max;
      }, 0);
  });

  const unboundedCostAddOns = bounds.map(({ max }, index) => !minimize && max === Infinity && unitPrices[index] > 0);
  const quantities = bounds.map(({ min, max, step }, index) => {
    const hasReductions = extensions[index]?.some(extension => extension < 0);
    if (Number.isFinite(max) && (hasReductions || (!minimize && unitPrices[index] > 0))) {
      return { min, max, step };
    }

    // Any higher count is redundant for satisfying lower bounds. Keep enough
    // units for the add-on to meet each minimum it contributes to on its own.
    const demand = requested.reduce((needed, threshold, usage) => {
      const extension = extensions[index][usage];
      return extension > 0 ? Math.max(needed, (threshold - minimumQuota[usage]) / extension) : needed;
    }, Math.max(1, min));
    const priceMinimum = unitPrices[index] > 0
      ? (priceInCents(filters?.minPrice ?? 0) - minimumPlanPrice) / unitPrices[index] : 0;
    const sufficientUnits = Math.ceil(Math.max(demand, priceMinimum) / step) * step;
    return { min, max: Math.min(max, sufficientUnits), step };
  });

  return { quantities, unboundedCostAddOns };
}
