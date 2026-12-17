/**
 * Convert catalog tests to ordered calls on the package's public entry.
 * Only read data here. In particular, never use _examples.json (captured
 * TypeScript output) to generate expected results for that same code.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { marketDataCases } from "./market-data-cases.mjs";

function fields(row, names) {
  return names.split(" ").map(name => {
    if (!Object.hasOwn(row, name)) throw new Error("Missing reference input: " + name);
    return row[name];
  });
}

function camelKeys(row) {
  return Object.fromEntries(Object.entries(row).map(([k, v]) =>
    [k.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()), v]));
}

// Capitalization alone cannot recover expectedReturn, directTurnover, etc.
function portfolioExpected(row) {
  const names = {
    Return: "expectedReturn", Turnover: "directTurnover", RiskShares: "componentRiskShares",
    Order: "quasiDiagonalOrder", Class: "solutionClass",
  };
  const expected = {};
  for (const [key, value] of Object.entries(row)) {
    if (!key.startsWith("expected")) continue;
    const field = key.slice(8);
    if (field === "UnconstrainedWeights") continue; // comparison portfolio, not the optimum
    if (field === "BranchAllocations") {
      expected.branchSplits = value.map(([leftAllocation, rightAllocation]) => ({leftAllocation, rightAllocation}));
    } else {
      expected[names[field] ?? field[0].toLowerCase() + field.slice(1)] = value;
    }
  }
  return expected;
}

const portfolioFiles = {
  F01: ["a01-core", "a02-core", "a03-core", "a04-core", "a05-core"],
  F02: ["a01-core", "a02-erc", "a03-risk-budgeting", "a04-hrp", "a05-herc"],
  F03: ["black-litterman", "resampled-frontier", "robust-mean-variance", "distributionally-robust", "kelly"],
  F04: ["a01-turnover", "a02-transaction-cost", "a03-cardinality", "a04-gross-net", "a05-tax-aware"],
};

function portfolio(id, read) {
  const [, family, topic] = id.split("-");
  const file = portfolioFiles[family]?.[Number(topic.slice(1)) - 1];
  if (!file) return null;
  const path = `tests/fixtures/${file}-fixtures.json`;
  const data = read(path);
  const cases = [];
  const add = (name, args, expected, source = path) => cases.push({name, source, args, expected});
  const row = data.canonical;
  if (family === "F01") {
    const params = {
      A01: "assetIds mu covariance targetReturn", A02: "assetIds covariance",
      A03: "assetIds mu covariance riskFreeReturn", A04: "assetIds returns probabilities beta gamma",
      A05: "assetIds returns probabilities targetReturn",
    }[topic];
    for (const [name, item] of Object.entries(data)) {
      // The discrete-tail example is for the CVaR helper. Only check the
      // optimizer here. Slack-target inputs inherit the canonical scenarios.
      if (name === "discreteTail" || !Object.keys(item).some(key =>
        ["expectedWeights", "expectedVariance", "expectedSharpe", "expectedCvar"].includes(key))) continue;
      add(name, fields({...row, ...item}, params), portfolioExpected(item));
    }
    if (topic === "A04" || topic === "A05") {
      const scale = "tests/fixtures/scale-regressions.json";
      for (const {name, args, weights, status, risk, riskValue, solutionClass} of read(scale)) {
        if (name === "duplicate-asset-tie") {
          // Both assets pay +10% or -10% with equal probability. All
          // allocations have zero mean, 10% MAD and a 10% worst-tail loss.
          const riskField = topic === "A04" ? "cvar" : "mad";
          add(name, args, {status, solutionClass, expectedReturn: 0, [riskField]: 0.1}, scale);
        } else {
          add(name, args, {status, weights, [risk]: riskValue}, scale);
        }
      }
    }
  } else if (family === "F02" || file === "a01-turnover") {
    const params = family === "F04" ? "mu covariance lambdaRisk w0 tau" : {
      A01: "assetIds standaloneVolatilities", A02: "assetIds covariance",
      A03: "assetIds covariance riskBudgets", A04: "assetIds covariance",
      A05: "assetIds covariance clusterCount",
    }[topic];
    for (const item of data.successCases) {
      if (item.assertGeneralN) continue; // checks solver status only
      add(item.name, fields(item, params), portfolioExpected(item));
    }
  } else if (family === "F03") {
    const {expected, expected_averaged_weights, ...input} = row;
    if (topic === "A01") add("canonical", [camelKeys(input)], camelKeys(expected));
    if (topic === "A02") add("canonical", fields(input, "returns resample_indices ranks"), {averagedWeights: expected_averaged_weights});
    if (topic === "A03") {
      // Converge the iterative solution to the precision of the reference.
      add("canonical", [...fields(input, "mean covariance uncertainty_shape kappa risk_penalty"), 10000, 1e-12], camelKeys(expected));
    }
    if (topic === "A04") add("canonical", fields(input, "mean covariance loss_threshold return_floor"), camelKeys(expected));
    if (topic === "A05") {
      const {weights, expected_log_growth, wealth_factors} = expected;
      add("canonical", fields(input, "returns probabilities"), {weights, expectedLogGrowth: expected_log_growth, wealthFactors: wealth_factors});
    }
  } else if (topic === "A02") {
    const args = fields(data.optimizer, "mu covariance lambda_risk x0 buy_cost sell_cost");
    add("optimizer", [...args, {cashIndex: data.contract.cash_index}], camelKeys(data.optimizer.expected));
  } else if (topic === "A03") {
    const args = fields(row, "mu covariance lambda_risk current K");
    add("canonical", [...args, {lower: row.lower, upper: row.upper}], camelKeys(row.expected));
  } else if (topic === "A04") {
    const args = fields(data.program, "mu covariance lambda_risk net_min net_max");
    for (const {gross_max, weights, status, objective, long, short} of data.gross_cap_ladder) {
      if (status === "optimal") add("cap-" + gross_max, [...args, gross_max], {weights, status, objective, exposures: {long, short}});
    }
  } else if (topic === "A05") {
    const p = data.portfolio_oracle;
    const lots = p.lots.map(l => [{lotId: l.id, shares: l.shares, saleScoreRate: l.score_rate, acquiredOn: l.acquired}]);
    const args = [...fields(p, "holdings_init benchmark expected_return risk_matrix prices"), lots, p.trade_date];
    const options = {gammaRisk: p.gamma_risk, gammaTax: p.gamma_tax, gammaTc: p.gamma_tc};
    const {buy_branch, sell_branch, sold_asset, ...expected} = p.expected;
    add("portfolio_oracle", [...args, options], {...camelKeys(expected), lotSales: {asset: sold_asset}});
  }
  return cases;
}

function chartPatterns(id, read) {
  const [, family, topic] = id.split("-");
  if (family === "F02") {
    const source = "examples/checkpoints.json";
    const c = read(source);
    const scenario = read("datasets/reversal-scenarios.json").scenarios["canonical-confirmed"];
    const {pattern, pivot_indices, candidate_available_index, confirmation_index, neckline, prior_move,
      test_mean, level_spread, retracement_min, head_dominance} = c;
    if (scenario.close[confirmation_index] !== c.confirmation_close) throw new Error(id + ": wrong confirmation bar");
    const event = {pivot_indices, candidate_available_index, confirmation_index, neckline, prior_move,
      metrics: {test_mean, level_spread, retracement_min, head_dominance}};
    return [{name: "canonical-confirmed", source, args: [scenario.close], expected: {pattern, state: "confirmed", event}}];
  }
  const source = "datasets/scenarios.json";
  if (family === "F03") {
    const {scenarios, canonical_expected} = read(source);
    const {id: name, close} = scenarios.find(s => s.id === "canonical-confirmed");
    return [{name, source, args: [close], expected: canonical_expected}];
  }
  if (family === "F04") {
    const {scenarios, parameter} = read(source);
    const cases = [];
    for (const s of scenarios) {
      const {result, error} = s.results ? s.results[parameter.default] : s;
      if (error) continue; // invalid radius or zero-variance window
      const args = {
        A01: [s.series, s.query], A02: [s.query, s.candidate, parameter.default],
        A03: [s.series, parameter.default], A04: [s.series, s.shapelet, parameter.default],
      }[topic];
      cases.push({name: s.id, source, args, expected: result});
    }
    return cases;
  }
  return null;
}

function timeSeries(id, read) {
  const [, family, topic] = id.split("-");
  const source = "datasets/expected-output.json";
  if (family === "F01") {
    const {scenarios} = read("datasets/diagnostic-scenarios.json");
    const {canonical_scenario: name, parameters, result} = read(source);
    const params = {A01: "max_lag", A02: "max_lag", A03: "lags critical_value", A04: "lags critical_value",
      A05: "lags model_df alpha", A06: "lags trim critical_value"}[topic];
    return [{name, source, args: [scenarios[name].values, ...fields(parameters, params)], expected: result}];
  }
  if (family === "F03") {
    const {scenarios, canonical_parameters: p} = read("datasets/multivariate-scenarios.json");
    const {scenario, profile} = read("datasets/scenario-results.json").canonical;
    const data = scenarios[scenario].values;
    const args = {
      A01: [data, 1, true], A02: [data, 1], A03: [data, p.vecm_beta, p.vecm_difference_lags, true],
      A04: [[p.A1], p.horizon, p.impact_matrix], A05: [[p.A1], p.sigma_u, p.horizon, p.impact_matrix],
    }[topic];
    return [{name: scenario + "/" + profile, source, args, expected: read(source)}];
  }
  if (family === "F05") {
    const path = "datasets/canonical-output.json";
    const {scenario_id, profile_id, config, output} = read(path);
    const data = read("datasets/decomposition-scenarios.json").scenarios[scenario_id].rows.map(r => r.value);
    const params = {
      A01: "period seasonal_window trend_window robust_iterations", A02: "lambda", A03: "low high K",
      A04: "low high drift", A05: "sample_frequency detrend window", A06: "levels",
    }[topic];
    return [{name: scenario_id + "/" + profile_id, source: path, args: [data, ...fields(config, params)], expected: output}];
  }
  return null;
}

function orderFlow(topic, read) {
  const source = "datasets/canonical-output.json";
  const {scenario_id, profile_id, output} = read(source);
  const input = read("datasets/canonical-input.json");
  const key = scenario_id + "::" + profile_id;
  const {config} = read("datasets/scenario-results.json").results[key];
  if (input.scenario_id !== scenario_id) throw new Error("Order-flow scenario mismatch: " + key);
  const params = {
    A01: "reset_on_session normalize_by_depth", A02: "levels decay", A03: "volume_transform intercept",
    A04: "horizon", A05: "starts balanced_noise iterations", A06: "bucket_volume window_buckets include_partial",
  }[topic];
  return [{name: key, source, args: [input.rows, ...fields(config, params)], expected: output}];
}

function marketMakers(topic, read) {
  const source = "datasets/expected-output.json";
  const {scenarios} = read("datasets/amm-scenarios.json");
  const [model, params] = {
    A01: ["constant_product", "reserve0 reserve1 amount0_in fee_rate"],
    A02: ["constant_sum", "reserve0 reserve1 amount0_in fee_rate"],
    A03: ["stableswap", "balances amount_in amplification fee_rate"],
    A04: ["weighted", "balance_in balance_out weight_in weight_out amount_in fee_rate"],
    A05: ["concentrated", "liquidity price_lower price_upper current_price"],
  }[topic];
  return Object.entries(read(source)).map(([name, result]) => ({
    name, source, args: fields(scenarios[name][model], params), expected: camelKeys(result),
  }));
}

const earningsFiles = {
  "D46-F01-A05": "eps-restatement", "D46-F01-A08": "basic-eps", "D46-F02-A02": "convertible-preference",
  "D46-F02-A03": "treasury-share", "D46-F02-A04": "contingent-share",
};

export function referenceCases(id, dir) {
  const read = name => JSON.parse(readFileSync(join(dir, name), "utf8"));
  if (id.startsWith("D01-")) return marketDataCases(id, read);
  if (id.startsWith("D14-")) return portfolio(id, read);
  if (id.startsWith("D08-")) return chartPatterns(id, read);
  if (id.startsWith("D09-")) return timeSeries(id, read);
  if (id.startsWith("D11-F03-")) return orderFlow(id.slice(-3), read);
  if (id.startsWith("D25-F01-")) return marketMakers(id.slice(-3), read);
  if (id.startsWith("D11-F01-") || id.startsWith("D25-F02-")) {
    const source = "datasets/canonical-output.json";
    const {scenario_id, profile_id, input, config, output} = read(source);
    return [{name: scenario_id + "/" + profile_id, source, args: [input, config], expected: output}];
  }
  if (earningsFiles[id]) {
    const source = "datasets/" + earningsFiles[id] + "-fixtures.json";
    // Some EPS cases specify only the changes to an earlier named input.
    // A shallow field replacement matches the catalog's test materializer.
    const inputs = new Map();
    const {valid_cases} = read(source);
    return valid_cases.map(({name, input, input_from, patch, expected}) => {
      if (!input && !inputs.has(input_from)) throw new Error(id + ": unknown base " + input_from);
      const value = input ?? {...structuredClone(inputs.get(input_from)), ...patch};
      inputs.set(name, value);
      if (name === "provisional_result" && id === "D46-F02-A04") {
        // Finality alone changes. The underlying award and exact EPS do not.
        const base = valid_cases.find(row => row.name === input_from).expected;
        expected = {...base, ...expected};
      }
      return {name, source, args: [value], expected};
    });
  }
  return null;
}
