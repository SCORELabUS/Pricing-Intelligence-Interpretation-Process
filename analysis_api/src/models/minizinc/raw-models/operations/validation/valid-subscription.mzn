include "./valid-pricing.mzn";

% C4: A subscription cannot be empty

constraint sum(f in FEATURES)(subscription_features[f]) > 0;

% C5: All the features included within the subscription must correspond to a combination of one plan and 0..n add-ons or zero plans and 1..n add-ons.

constraint forall(f in FEATURES)(
      if num_addons > 0 
        then
          features_included_in_selected_addons[f] = max(a in ADDONS)(selected_addons[a] * addons_features[a, f])
        else
          features_included_in_selected_addons[f] = 0
      endif
);

constraint forall(f in FEATURES)(
  subscription_features[f] = (if num_plans > 0 then plans_features[selected_plan, f] == 1 else false endif \/ features_included_in_selected_addons[f] == 1)
);

constraint forall(u in USAGE_LIMITS)(
  let {
    set of int: replacers = { a | a in ADDONS where addons_replaces_usage_limit[a, u] = 1 };
    float: lowest_value = min([0.0] ++ [addons_usage_limits[a, u] | a in replacers]);
    var bool: has_replacement = exists(a in replacers)(selected_addons[a] = 1);
    var float: replacement = max([lowest_value] ++ [
      if selected_addons[a] = 1 then addons_usage_limits[a, u] else lowest_value endif
      | a in replacers
    ]);
    var float: extension = sum(a in ADDONS)(addon_quantities[a] * addons_usage_limits_extensions[a, u]);
    var float: base = if has_replacement then replacement
      elseif num_plans > 0 then plans_usage_limits[selected_plan, u] else 0.0 endif;
  } in (
    subscription_usage_limits[u] = base + extension /\
    usage_limits_included_in_selected_addons[u] = (if has_replacement then replacement else 0.0 endif) + extension
  )
);

% C6: All selected add_ons must be available for the selected plan

constraint
  if num_addons > 0 /\ num_plans > 0 
    then forall(i in ADDONS)(
      if selected_addons[i] == 1 
        then addons_available_for[i, selected_plan] == 1 
      endif
    )
  endif;

% C7: The subscription must included all dependent addons

constraint
  if num_addons > 0
    then forall(i in ADDONS, j in ADDONS)(
      if addons_depends_on[i, j] == 1 then selected_addons[i] == 1 -> selected_addons[j] == 1 endif
    )
  endif;

% C8: The subscription must not include any excluded addons
constraint
  if num_addons > 0
    then forall(i in ADDONS, j in ADDONS)(
      if addons_excludes[i, j] == 1 then selected_addons[i] == 1 -> selected_addons[j] == 0 endif
    )
  endif;