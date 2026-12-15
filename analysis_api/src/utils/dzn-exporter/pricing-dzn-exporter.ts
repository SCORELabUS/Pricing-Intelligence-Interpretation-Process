import { Pricing } from 'pricing4ts';
import { DZNKeywords, Chunk } from './index.js';
import { EOL } from 'os';
import { FilterCriteria } from '../../types.js';
import {
  calculateAddOnAvailableForMatrix,
  calculateAddOnsDependsOnOExcludesMatrix,
  calculateAddOnsFeaturesMatrix,
  calculateAddOnsUsageLimitsExtensionsMatrix,
  calculateAddOnsUsageLimitsMatrix,
  getAddOnNames,
  getAddOnPrices,
} from '../helpers/add-ons.js';
import { AddOn, Plan, UsageLimit } from 'pricing4ts';
import {
  calculatePlanFeaturesMatrix,
  calculatePlanUsageLimitsMatrix,
  getPlanPrices,
  getPlanNames,
} from '../helpers/plans.js';
import { getFeatureNames, getNumberOfFeatures } from '../helpers/features.js';
import {
  calculateLinkedFeaturesMatrix,
  getNumberOfUsageLimits,
  getUsageLimitNames,
} from '../helpers/usage-limits.js';
import { formatMatrixToString, generateChunk, generateChunkBlock } from './string-utils.js';
import { priceInCents, UNLIMITED_VALUE } from './number-utils.js';

export interface AddOnQuantityBounds {
  min: number;
  max: number;
  step: number;
}

export function pricing2DZN(pricing: Pricing, addOnQuantities?: AddOnQuantityBounds[]): string {
  const numFeatures = getNumberOfFeatures(pricing.features);
  const numUsageLimits = getNumberOfUsageLimits(pricing.usageLimits);
  const numPlans = pricing.plans ? Object.keys(pricing.plans).length : 0;
  const numAddOns = pricing.addOns ? Object.keys(pricing.addOns).length : 0;

  const variableChunks: Chunk[] = [
    {
      left: DZNKeywords.NumberOfFeatures,
      value: JSON.stringify(numFeatures),
    },
    {
      left: DZNKeywords.NumberOfUsageLimits,
      value: JSON.stringify(numUsageLimits),
    },
    { left: DZNKeywords.NumberOfPlans, value: JSON.stringify(numPlans) },
    { left: DZNKeywords.NumberOfAddOns, value: JSON.stringify(numAddOns) },
  ];

  const variablesBlock = generateChunkBlock(variableChunks);

  const featureNames = getFeatureNames(pricing.features);
  const usageLimitNames = getUsageLimitNames(pricing.usageLimits);
  const planNames = getPlanNames(pricing.plans);
  const addOnNames = getAddOnNames(pricing.addOns);

  const namesChunks: Chunk[] = [
    { left: DZNKeywords.Features, value: JSON.stringify(featureNames) },
    {
      left: DZNKeywords.UsageLimits,
      value: JSON.stringify(usageLimitNames),
    },
    { left: DZNKeywords.Plans, value: JSON.stringify(planNames) },
    { left: DZNKeywords.AddOns, value: JSON.stringify(addOnNames) },
  ];

  const namesBlock = generateChunkBlock(namesChunks);

  const pricesChunk = generatePricesChunk(pricing.plans, pricing.addOns);
  const booleanUsageLimitsChunk = generateBooleanUsageLimitsChunk(pricing.usageLimits);
  const planChunks = generatePlanChunks(pricing.usageLimits || {}, pricing.plans);

  const linkedFeatures = generateLinkedFeaturesMatrix(pricing);
  const addOnsChunks = generateAddOnsChunks(pricing);
  const quantityBounds = addOnQuantities ?? addOnNames.map(() => ({ min: 1, max: 1, step: 1 }));
  const quantitiesChunk = generateChunkBlock([
    { left: DZNKeywords.UseAddOnQuantities, value: JSON.stringify(addOnQuantities !== undefined) },
    { left: DZNKeywords.AddOnQuantityMin, value: JSON.stringify(quantityBounds.map(({ min }) => min)) },
    { left: DZNKeywords.AddOnQuantityMax, value: JSON.stringify(quantityBounds.map(({ max }) => max)) },
    { left: DZNKeywords.AddOnQuantityStep, value: JSON.stringify(quantityBounds.map(({ step }) => step)) },
  ]);
  const numericKeys = Object.keys(pricing.features).filter(key => pricing.features[key].valueType === 'NUMERIC');
  const numericFeatureChunks = generateChunkBlock([
    {
      left: DZNKeywords.PlanNumericFeatureSignatures,
      value: JSON.stringify(numericFeatureSignatures(pricing.plans, numericKeys, true)),
    },
    {
      left: DZNKeywords.AddOnNumericFeatureSignatures,
      value: JSON.stringify(numericFeatureSignatures(pricing.addOns, numericKeys, false)),
    },
  ]);
  return [variablesBlock, namesBlock, pricesChunk, booleanUsageLimitsChunk, linkedFeatures, planChunks, addOnsChunks, numericFeatureChunks, quantitiesChunk].join(
    EOL
  );
}

/**
 * Keep numeric feature values available for equality checks independently of the
 * availability matrix. Equal sets of effective values share the same integer.
 */
function numericFeatureSignatures(
  entries: Record<string, Plan | AddOn> | undefined,
  keys: string[],
  inheritDefaults: boolean
): number[] {
  const signatures = new Map<string, number>();
  return Object.values(entries ?? {}).map(entry => {
    const signature = JSON.stringify(keys.map(key => {
      const feature = entry.features?.[key];
      const value = feature?.value ?? (inheritDefaults ? feature?.defaultValue : undefined);
      return typeof value === 'number' ? String(value) : '0';
    }));
    if (!signatures.has(signature)) signatures.set(signature, signatures.size);
    return signatures.get(signature)!;
  });
}

function generatePricesChunk(plans?: Record<string, Plan>, addOns?: Record<string, AddOn>): string {
  const plansPrices = getPlanPrices(plans);
  const plansPricesCent = plansPrices.map(price => {
    return priceInCents(price); // Convert to cents
  });

  if (plans && Object.keys(plans).length !== 0 && plansPricesCent.every(p => p === null)) {
    throw new Error(`Either prices are not defined for all plans, or they are not numbers. Current parsed prices: ${plansPrices}`);
  }
  const addOnPrices = getAddOnPrices(addOns);
  const addOnPricesCent = addOnPrices.map(price => {
    return priceInCents(price); // Convert to cents
  });

  const pricesChunks: Chunk[] = [
    {
      left: DZNKeywords.PlansPrices,
      value: JSON.stringify(plansPricesCent),
    },
    {
      left: DZNKeywords.AddOnsPrices,
      value: JSON.stringify(addOnPricesCent),
    },
  ];

  return generateChunkBlock(pricesChunks);
}

function generateBooleanUsageLimitsChunk(usageLimits?: Record<string, UsageLimit> | undefined): string {
  
  const booleanUsageLimits = Object.values(usageLimits ?? {}).map(ul => ul.valueType === 'BOOLEAN' ? 1 : 0);

  const booleanUsageLimitsChunks: Chunk[] = [
    {
      left: DZNKeywords.BooleanUsageLimits,
      value: JSON.stringify(booleanUsageLimits),
    },
  ];

  return generateChunkBlock(booleanUsageLimitsChunks);
}

function generatePlanChunks(usageLimits: Record<string, UsageLimit>, plans?: Record<string, Plan>): string {
  if (!plans){
    return '';
  }
  
  const planNames = Object.values(plans).map(plan => plan.name);
  const planFeaturesMatrix = calculatePlanFeaturesMatrix(plans);
  const planUsageLimitsMatrix = calculatePlanUsageLimitsMatrix(usageLimits, plans);

  const addOnChunks: Chunk[] = [
    {
      left: DZNKeywords.PlansFeatures,
      row: DZNKeywords.Plans,
      col: DZNKeywords.Features,
      value: formatMatrixToString(planNames, planFeaturesMatrix),
    },
    {
      left: DZNKeywords.PlansUsageLimits,
      row: DZNKeywords.Plans,
      col: DZNKeywords.UsageLimits,
      value: formatMatrixToString(planNames, planUsageLimitsMatrix),
    },
  ];

  return generateChunkBlock(addOnChunks);
}

function generateAddOnsChunks(pricing: Pricing): string {
  if (!pricing.addOns) {
    return '';
  }

  const usageLimits = pricing.usageLimits ?? {};
  const addOnNames = getAddOnNames(pricing.addOns);
  const planNames = getPlanNames(pricing.plans);

  const addOnsFeatureMatrix = calculateAddOnsFeaturesMatrix(pricing.features, pricing.addOns);
  const addOnsUsageLimitsMatrix = calculateAddOnsUsageLimitsMatrix(
    usageLimits,
    pricing.addOns
  );
  const replacements = Object.values(pricing.addOns).map(addOn =>
    Object.values(usageLimits).map(limit => Number(
      Object.prototype.hasOwnProperty.call(addOn.usageLimits ?? {}, limit.name)
    ))
  );
  const addOnsUsageLimitsExtensionsMatrix = calculateAddOnsUsageLimitsExtensionsMatrix(
    usageLimits,
    pricing.addOns
  );
  const addOnsAvailableForMatrix = calculateAddOnAvailableForMatrix(planNames, pricing.addOns);
  const addOnsDependsOnMatrix = calculateAddOnsDependsOnOExcludesMatrix(pricing.addOns);
  const addOnsExcludesOnMatrix = calculateAddOnsDependsOnOExcludesMatrix(pricing.addOns, "excludes");

  const addOnChunks: Chunk[] = [
    {
      left: DZNKeywords.AddOnsFeatures,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.Features,
      value: formatMatrixToString(addOnNames, addOnsFeatureMatrix),
    },
    {
      left: DZNKeywords.AddOnsUsageLimits,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.UsageLimits,
      value: formatMatrixToString(addOnNames, addOnsUsageLimitsMatrix),
    },
    {
      left: DZNKeywords.AddOnsReplacesUsageLimit,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.UsageLimits,
      value: formatMatrixToString(addOnNames, replacements),
    },
    {
      left: DZNKeywords.AddOnsUsageLimitsExtensions,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.UsageLimits,
      value: formatMatrixToString(addOnNames, addOnsUsageLimitsExtensionsMatrix),
    },
    {
      left: DZNKeywords.AddOnsAvailableFor,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.Plans,
      value: formatMatrixToString(addOnNames, addOnsAvailableForMatrix),
    },
    {
      left: DZNKeywords.AddOnsDependsOn,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.AddOns,
      value: formatMatrixToString(addOnNames, addOnsDependsOnMatrix),
    },
    {
      left: DZNKeywords.AddOnsExcludes,
      row: DZNKeywords.AddOns,
      col: DZNKeywords.AddOns,
      value: formatMatrixToString(addOnNames, addOnsExcludesOnMatrix),
    },
  ];

  return generateChunkBlock(addOnChunks);
}

function generateLinkedFeaturesMatrix(pricing: Pricing): string {
  if (!pricing.usageLimits) {
    return '';
  }
  const usageLimitsNames = getUsageLimitNames(pricing.usageLimits);
  const featureNames = getFeatureNames(pricing.features);
  const linkedFeaturesMatrix = calculateLinkedFeaturesMatrix(pricing.usageLimits, featureNames);

  return generateChunk({
    left: DZNKeywords.LinkedFeatures,
    row: DZNKeywords.UsageLimits,
    col: DZNKeywords.Features,
    value: formatMatrixToString(usageLimitsNames, linkedFeaturesMatrix),
  });
}

/**
 * Generates DZN string for filter operations based on filter criteria
 * @param pricing - The pricing model containing features and usage limits
 * @param filterCriteria - The filter criteria object from the API request
 * @returns DZN string with filter parameters
 */
export function generateFilterDZN(pricing: Pricing, filterCriteria?: FilterCriteria, optimal = false): string {
  const featureNames = getFeatureNames(pricing.features);
  // Generate min_price and max_price
  const minPrice = filterCriteria?.minPrice ?? 0.0;
  const maxPrice = filterCriteria?.maxPrice;
  const maxSubscriptionSize = filterCriteria?.maxSubscriptionSize;
  
  // Validate prices
  if (!Number.isFinite(minPrice) || minPrice < 0) {
    throw new Error(`minPrice cannot be negative. Received: ${minPrice}`);
  }
  if (maxPrice !== undefined && (!Number.isFinite(maxPrice) || maxPrice < 0)) {
    throw new Error(`maxPrice cannot be negative. Received: ${maxPrice}`);
  }
  if (maxPrice !== undefined && maxPrice < minPrice) {
    throw new Error(`maxPrice cannot be less than minPrice. Received: minPrice=${minPrice}, maxPrice=${maxPrice}`);
  }

  // Validate maxSubscriptionSize
  if (maxSubscriptionSize !== undefined && (!Number.isFinite(maxSubscriptionSize) || maxSubscriptionSize <= 0)) {
    throw new Error(`maxSubscriptionSize must be greater than zero. Received: ${maxSubscriptionSize}`);
  }

  // Generate requested_features array
  // Array where position i indicates whether feature i must be in the subscription (1) or it does not matter (0)
  const requestedFeatures = featureNames.map(featureName => 
    filterCriteria?.features != undefined && filterCriteria.features.length > 0 ? (filterCriteria.features.includes(featureName) ? 1 : 0) : 0
  );
  
  const filterChunks: Chunk[] = [
    {
      left: DZNKeywords.MinPrice,
      value: String(priceInCents(minPrice)),
    },
    {
      left: DZNKeywords.MaxPrice,
      value: String(maxPrice === undefined && optimal ? -1 : priceInCents(maxPrice ?? UNLIMITED_VALUE)),
    },
    {
      left: DZNKeywords.MaxSubscriptionSize,
      value: String(maxSubscriptionSize ?? (optimal ? -1 : (Object.keys(pricing.plans ?? {}).length + Object.keys(pricing.addOns ?? {}).length))),
    },
    {
      left: DZNKeywords.RequestedFeatures,
      value: JSON.stringify(requestedFeatures),
    },
    {
      left: DZNKeywords.RequestedUsageLimits,
      value: JSON.stringify(getRequestedUsageLimits(pricing, filterCriteria)),
    },
  ];
  
  return generateChunkBlock(filterChunks);
}

export function getRequestedUsageLimits(pricing: Pricing, filters?: FilterCriteria): number[] {
  const usageLimits = filters?.usageLimits;
  const requirements = Array.isArray(usageLimits) ? usageLimits : [usageLimits ?? {}];
  return getUsageLimitNames(pricing.usageLimits).map(name =>
    requirements.reduce((minimum, entry) => {
      const value = Object.hasOwn(entry, name) ? entry[name] : undefined;
      if (value === undefined) return minimum;
      if (!Number.isFinite(value)) {
        throw new Error(`Usage limit filter values must be finite numbers. Received: ${value} for usage limit ${name}`);
      }
      return Math.max(minimum, value);
    }, 0)
  );
}
