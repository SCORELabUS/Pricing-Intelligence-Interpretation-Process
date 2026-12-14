include "./filter.mzn";

array[ADDONS] of bool: unbounded_cost_addons;

constraint exists(a in ADDONS where unbounded_cost_addons[a])(selected_addons[a] = 1);

solve satisfy;
