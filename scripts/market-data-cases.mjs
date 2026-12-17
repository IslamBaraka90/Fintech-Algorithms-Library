/**
 * Reference values for the older market-data fixtures. The expected fields
 * live partly in the data and partly in tests. Keep the worked arithmetic
 * visible when the fixture itself supplies only the decisions.
 */
export function marketDataCases(id, read) {
  const [, family, topic] = id.split("-");
  const source = family === "F02" ? "datasets/shared_fixture.json"
    : family === "F04" ? "datasets/shared-fixture.json"
    : "datasets/" + {A01: "canonical", A02: "parity_cases", A03: "rich_events",
        A04: "sessions", A05: "interval_cases"}[topic] + ".json";
  const data = read(source);
  const one = (name, args, expected) => [{name, source, args, expected}];

  if (family === "F02") {
    if (topic === "A01") {
      const {tick_size: tickSize, tolerance_ticks: toleranceTicks, price_scale: priceScale} = data.config;
      const expected = data.expected_issues.map(issues => ({issues, valid: !issues.length, tolerancePriceUnits: 0.01}));
      return one("one-tick tolerance", [data.bars, {tickSize, toleranceTicks, priceScale}], expected);
    }
    if (topic === "A02") {
      const {values, expected_causal_flags, causal_checkpoint: c} = data.canonical;
      const {window_radius: windowRadius, min_history: minHistory, threshold, scale} = data.parameters;
      const expected = values.map((_, i) => ({flagged: expected_causal_flags.includes(i)}));
      Object.assign(expected[c.index], {median: c.median, mad: c.mad, score: c.score, windowCount: c.window_count});
      return one("causal median and outliers", [values, {windowRadius, minHistory, threshold, scale}], expected);
    }
    if (topic === "A03") {
      return data.cases.map(({name, values, threshold, scale, minimum_samples, expected}) => {
        const {outlier_indices, missing_indices, scores, ...stats} = expected;
        const points = values.map((_, i) => ({outlier: outlier_indices.includes(i),
          ...(scores ? {score: scores[i]} : {}), ...(missing_indices?.includes(i) ? {value: null} : {})}));
        return {name, source, args: [values, threshold, scale ?? data.normal_scale, minimum_samples], expected: {...stats, points}};
      });
    }
    if (topic === "A04") return one("quote age and heartbeat", [data.events, data.config], data.expected);
    if (topic === "A05") {
      // E13 replaces T5's price and quantity. E14 references the superseded E12.
      return one("corrections, cancels and replays", [data.events], {
        active: [{trade_key: data.expected_active_trade_keys[0], price: 80.5, size: 32, chain: ["E12", "E13"]}],
        audit: data.expected_decisions.map(decision => ({decision})),
        tombstones: data.expected_tombstone_statuses.map(status => ({status})),
      });
    }
    if (topic === "A06") {
      const ticks = [2, 0, -1, 1, null, null, 0, 1];
      return one("quoted spreads in ticks", [data.quotes, data.options], data.expected_states.map((state, i) =>
        ({state, diagnostic: data.expected_diagnostics[i], spread_ticks: ticks[i]})));
    }
  }

  if (family === "F03") {
    if (topic === "A01") return one("staleness and revisions", [data.observations, data.requests, data.max_staleness_ms], data.expected);
    if (topic === "A02") {
      // Midpoint between 99/101 and 101/103. An unavailable right endpoint
      // must not influence an earlier query.
      const expected = data.expected_statuses.map(status => ({status, bid: null, ask: null}));
      Object.assign(expected[1], {bid: 100, ask: 102, weight: 0.5, gap_ms: 2000});
      Object.assign(expected[3], {bid: 99, ask: 101, weight: 0, gap_ms: 0});
      return one("midpoint and observability", [data.quotes, data.targets, data.max_gap_ms], expected);
    }
    if (topic === "A03") return one("refresh losses", [data.observations, data.required_instruments, data.max_staleness_ms],
      {partitions: [data.expected_partition_summary]});
    if (topic === "A04") {
      // The validator is void. Check the public grid as well, across DST
      // and an early close. 390 minutes form 13 bars and 210 minutes form 7.
      return one("half-hour session grids", [data], [
        {count: 13, minutes: 390, open: "2025-03-07T14:30:00.000Z", close: "2025-03-07T21:00:00.000Z"},
        {count: 13, minutes: 390, open: "2025-03-10T13:30:00.000Z", close: "2025-03-10T20:00:00.000Z"},
        {count: 7, minutes: 210, open: "2025-07-03T13:30:00.000Z", close: "2025-07-03T17:00:00.000Z"},
        {count: 7, minutes: 210, open: "2026-11-27T14:30:00.000Z", close: "2026-11-27T18:00:00.000Z"},
      ]);
    }
    if (topic === "A05") {
      // The first left interval spans seconds [0, 4), the two right
      // intervals span [1, 3) and [3, 5).
      return [0, 1].map(i => ({source, name: "L1/R" + (i + 1), args: [data.left[0], data.right[i], data.evaluated_at],
        expected: {event_overlap_ms: i ? 1000 : 2000, left_overlap_fraction: i ? 0.25 : 0.5,
          right_overlap_fraction: i ? 0.5 : 1, jointly_available_at_evaluation: true}}));
    }
  }

  if (family === "F04") {
    if (topic === "A01") {
      const rows = data.rows.map(({expected_classification, ...input}) => input);
      return one("gap labels and counts", [rows], {labels: data.rows.map(r => r.expected_classification),
        counts: {unknown: 5, conflicting_evidence: 4, present: 1, closed_session: 1,
          expected_halt: 1, feed_outage: 1, inactive: 1, bar_builder_error: 1}});
    }
    if (topic === "A02") {
      // Quantiles come from the Python feed-latency test over all 180 observations.
      const events = data.events.map(({expected_status, ...input}) => input);
      return one("clock bounds and latency percentiles", [data.clock_profile, events, data.thresholds_ms],
        {profile: {max_abs_offset_ms: 0.05}, summary: {p50_ms: 2.312, p95_ms: 3.8309, p99_ms: 21.84784, max_ms: 31.901,
          counts: {ok: 174, warning: 2, critical: 3, clock_error_negative_latency: 1},
          sequence_gaps: [{after: 10075, before: 10077}]}});
    }
    if (topic === "A03") {
      const path = "datasets/operational-scenarios.json";
      const {as_of, contract, policy, sources, scenarios} = read(path);
      const sample = scenarios.find(s => s.id === "clean").snapshots[0];
      const quotes = Object.entries(sample.prices).map(([source_id, price]) =>
        ({source_id, price, owner_id: sources[source_id].owner_id, event_time: as_of, ...contract}));
      return [{name: "four-source median", source: path, args: [{as_of, quotes}, {...policy, expected_contract: contract}],
        expected: {status: sample.expected, consensus_price: 100.01, inliers: ["A", "B", "C", "D"]}}];
    }
    if (topic === "A04") {
      return data.scenarios.map(s => {
        const candidate = structuredClone(data.baseline);
        candidate.version = s.candidate_version;
        candidate.parent_version = data.baseline.version;
        candidate.completeness = s.completeness ?? "complete";
        if (s.replace_fields) candidate.fields = {};
        for (const [field, patch] of Object.entries(s.fields_patch)) {
          if (patch === null) delete candidate.fields[field];
          else candidate.fields[field] = {...candidate.fields[field], ...patch};
        }
        return {source, name: s.id, args: [data.baseline, candidate],
          expected: {status: s.expected_status, kinds: s.expected_kinds, changeCount: s.expected_kinds.length}};
      });
    }
    if (topic === "A05") {
      // These IDs are fixed by the catalog's three point-in-time tests.
      return ["03-r0", "09-r0", "19-r1"].map((suffix, i) => {
        const expected = ["ALFA", "BETA", "GAMM"].map(entity => {
          const record_id = entity + "-" + suffix;
          const {value, revision} = data.records.find(r => r.record_id === record_id);
          return {record_id, value, revision};
        });
        return {name: data.query_times[i], source, args: [data.records, data.query_times[i]], expected};
      });
    }
  }
  return null;
}
