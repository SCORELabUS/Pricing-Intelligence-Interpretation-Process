import path from 'node:path';
import { Pricing } from 'pricing4ts';
import { retrievePricingFromPath } from 'pricing4ts/server';
import { pricing2DZN } from './pricing-dzn-exporter.js';
import fs from 'node:fs';

export interface Chunk {
  left: DZNKeywords;
  value: string;
  row?: DZNKeywords;
  col?: DZNKeywords;
}

export enum DZNKeywords {
  NumberOfFeatures = 'num_features',
  NumberOfUsageLimits = 'num_usage_limits',
  NumberOfPlans = 'num_plans',
  NumberOfAddOns = 'num_addons',
  Features = 'features',
  UsageLimits = 'usage_limits',
  Plans = 'plans',
  AddOns = 'addons',
  PlansPrices = 'plans_prices_cent',
  AddOnsPrices = 'addons_prices_cent',
  BooleanUsageLimits = 'boolean_usage_limits',
  PlansFeatures = 'plans_features',
  PlanNumericFeatureSignatures = 'plan_numeric_feature_signatures',
  AddOnNumericFeatureSignatures = 'addon_numeric_feature_signatures',
  PlansUsageLimits = 'plans_usage_limits',
  LinkedFeatures = 'linked_features',
  AddOnsFeatures = 'addons_features',
  AddOnsUsageLimits = 'addons_usage_limits',
  AddOnsReplacesUsageLimit = 'addons_replaces_usage_limit',
  AddOnsUsageLimitsExtensions = 'addons_usage_limits_extensions',
  AddOnsAvailableFor = 'addons_available_for',
  AddOnsDependsOn = 'addons_depends_on',
  AddOnsExcludes = 'addons_excludes',
  UseAddOnQuantities = 'use_addon_quantities',
  AddOnQuantityMin = 'addon_quantity_min',
  AddOnQuantityMax = 'addon_quantity_max',
  AddOnQuantityStep = 'addon_quantity_step',
  UnboundedCostAddOns = 'unbounded_cost_addons',
  MinPrice = 'min_price',
  MaxPrice = 'max_price',
  MaxSubscriptionSize = 'max_subscription_size',
  RequestedFeatures = 'requested_features',
  RequestedUsageLimits = 'requested_usage_limits',
}

export function saveDZNfile(source: string, savePath: string): void {
  try {
    const pricing: Pricing = retrievePricingFromPath(path.resolve(source));
    const file = pricing2DZN(pricing);

    const dznFolder = path.resolve(savePath);

    if (!fs.existsSync(dznFolder)) {
      console.log(`Creating folder ${dznFolder}...`);
      fs.mkdirSync(savePath, {recursive: true});
    }

    const filename = path.basename(source, ".yml") + '.dzn';

    fs.writeFileSync(path.join(savePath, filename), file);
    console.log(`\t DZN File Saved in ./${path.join(savePath, filename)}`);
  } catch (err) {
    console.error(`Error while parsing file '${source}'. Error: ${err}`);
  }
}
