import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { properties: { definition } } = JSON.parse(readFileSync(join(
  root, "solution", "Workflows",
  "Capturetranscriptbeforeticket-ED511F35-9712-C4DF-D96F-8B256FA19755.json",
), "utf8"));
const { graph, nodeActionMapping } = definition.triggers.manual.metadata.associatedData;
const initialize = Object.values(definition.actions).filter(action => action.type === "InitializeVariable");
const initialDelay = definition.actions.Wait_before_first_telemetry_check;
const loop = definition.actions.Poll_for_telemetry;
const query = loop.actions.Run_query_and_list_results;
const store = Object.values(loop.actions).filter(action => action.type === "SetVariable");
const condition = loop.actions.Wait_only_while_telemetry_is_missing;
const wait = condition.actions.Wait_before_next_telemetry_check;
const response = definition.actions.Respond_to_the_agent;
const epoch = Date.parse("2026-12-15T00:00:00Z");
const trigger = {
  parameters: { title: 'Printer "offline"', description: "C:\\Printer\nSecond attempt" },
  metadata: { conversationId: "demo-conversation" },
};

// Evaluate the workflow's polling expressions against a deterministic clock.
function evaluate(expression, state) {
  if (expression?.and) {
    return expression.and.every(row => {
      const [left, right] = (row.equals ?? row.less).map(input => evaluate(input, state));
      return row.equals ? left === right : left < right;
    });
  }
  if (typeof expression !== "string" || !expression.startsWith("@")) return expression;
  return runInNewContext(expression.slice(1).replaceAll("?[", "?.[").replace(/\bif\(/g, "choose("), {
    utcNow: () => new Date(epoch + state.elapsed * 1000).toISOString(),
    addSeconds: (value, seconds) => new Date(Date.parse(value) + seconds * 1000).toISOString(),
    ticks: (value) => Date.parse(value) * 10000,
    variables: (name) => {
      assert.ok(Object.hasOwn(state.variables, name), `Variable ${name} is not initialized`);
      return state.variables[name];
    },
    body: (name) => {
      assert.equal(name, "Run_query_and_list_results");
      return state.result;
    },
    actions: (name) => {
      assert.equal(name, "Run_query_and_list_results");
      return { status: state.status };
    },
    triggerBody: () => trigger,
    coalesce: (...values) => values.find(value => value != null),
    json: JSON.parse,
    string: value => typeof value === "string" ? value : JSON.stringify(value),
    array: value => [value],
    length: value => value.length,
    concat: (...values) => values.join(""),
    sub: (left, right) => left - right,
    substring: (value, start, length) => value.slice(start, start + length),
    empty: (value) => value == null || value.length === 0,
    not: (value) => !value,
    equals: (left, right) => left === right,
    less: (left, right) => left < right,
    lessOrEquals: (left, right) => left <= right,
    greaterOrEquals: (left, right) => left >= right,
    and: (...values) => values.every(Boolean),
    or: (...values) => values.some(Boolean),
    choose: (value, yes, no) => value ? yes : no,
  });
}

function poll({ arrival = Infinity, latency = 0, status = "Succeeded", rows = [{ Role: "user", Content: "Please log a ticket." }] } = {}) {
  const state = { elapsed: 0, variables: {} };
  for (const action of initialize) {
    const { name, value } = action.inputs.variables[0];
    state.variables[name] = evaluate(value, state);
  }
  state.elapsed += initialDelay.inputs.interval.count;
  const attempts = [];
  const waits = [];
  for (let iteration = 0; iteration < loop.limit.count; iteration++) {
    attempts.push(state.elapsed);
    state.elapsed += latency;
    const result = { value: state.elapsed >= arrival ? rows : [] };
    for (const { inputs } of store) {
      state.variables[inputs.name] = evaluate(inputs.value, { ...state, status, result });
    }
    if (evaluate(condition.expression, state)) {
      const resume = evaluate(wait.inputs.until.timestamp, state);
      const seconds = (Date.parse(resume) - epoch) / 1000;
      waits.push(seconds - state.elapsed);
      state.elapsed = seconds;
    }
    if (evaluate(loop.expression, state)) {
      const parameters = evaluate(response.inputs.body.modifiedParameters, state);
      const context = evaluate(response.inputs.body.additionalContext, state);
      return { ...state, attempts, waits, parameters, context };
    }
  }
  assert.fail("Polling exhausted the iteration count instead of exiting on data or deadline.");
}

test("the first query waits five seconds even when telemetry is already available", () => {
  const result = poll({ arrival: 0 });
  assert.deepEqual(result.attempts, [5]);
  assert.deepEqual(result.waits, []);
  assert.deepEqual(JSON.parse(result.parameters.transcript), [{ Role: "user", Content: "Please log a ticket." }]);
  assert.match(result.context, /transcript was attached/);
  assert.equal(query.runAfter, undefined);
});

test("the initial delay is not repeated when empty results require retries", () => {
  const result = poll({ arrival: 11, latency: 1 });
  assert.deepEqual(result.attempts, [5, 8, 11]);
  assert.deepEqual(result.waits, [2, 2]);
  assert.equal(result.elapsed, 12);
  assert.equal(JSON.parse(result.parameters.transcript).length, 1);
});

test("missing telemetry stops at 30 seconds, including a partial final wait", () => {
  for (const latency of [0, 1, 2.5, 3]) {
    const result = poll({ latency });
    assert.equal(result.elapsed, 30);
    assert.ok(result.attempts.every((start) => start < 30));
    assert.ok(result.waits.every((seconds) => seconds > 0 && seconds <= 2));
    assert.equal(result.parameters.transcript, "");
    assert.match(result.context, /transcript was not captured/);
  }
  assert.equal(poll().waits.at(-1), 1);
  assert.equal(loop.limit.timeout, "PT30S");
});

test("failed or slow queries do not cause further polling or bypass the response fallback", () => {
  for (const status of ["Failed", "TimedOut", "Skipped"]) {
    const failed = poll({ status, latency: 1, arrival: 0 });
    assert.deepEqual(failed.attempts, [5]);
    assert.deepEqual(failed.waits, []);
    assert.deepEqual(failed.parameters, { ...trigger.parameters, ...trigger.metadata, transcript: "" });
    assert.match(failed.context, /transcript was not captured/);
  }
  const slow = poll({ latency: 26 });
  assert.deepEqual(slow.attempts, [5]);
  assert.deepEqual(slow.waits, []);
  assert.deepEqual(query.inputs.retryPolicy, { type: "none" });
  assert.deepEqual(response.runAfter.Poll_for_telemetry, ["Succeeded", "Failed", "Skipped", "TimedOut"]);
  assert.deepEqual(store[0].runAfter.Run_query_and_list_results, response.runAfter.Poll_for_telemetry);
});

test("saved rows preserve ticket fields, escaping and both transcript limits", () => {
  const row = { Role: "user", Content: trigger.parameters.description };
  const rows = Array(500).fill(row);
  const accepted = poll({ arrival: 0, rows });
  assert.deepEqual(accepted.parameters, { ...trigger.parameters, ...trigger.metadata, transcript: JSON.stringify(rows) });
  for (const oversized of [[...rows, row], [{ Content: "x".repeat(100000) }]]) {
    const result = poll({ arrival: 0, rows: oversized });
    assert.equal(result.parameters.transcript, "");
    assert.match(result.context, /transcript was not captured/);
    assert.deepEqual(result.attempts, [5]);
  }
});

function nodeFor(action) {
  return graph.nodes.find(node => node.id === action.metadata.nodeId);
}

test("the designer and runtime place the five-second delay before the loop, not inside it", () => {
  const delay = nodeFor(initialDelay);
  assert.equal(initialDelay.type, "Wait");
  assert.equal(initialDelay.inputs.interval.unit, "Second");
  assert.equal(delay.parentId, undefined);
  assert.equal(delay.data.config.operationId, "delay");
  assert.deepEqual(delay.data.config.parameters, initialDelay.inputs.interval);
  assert.deepEqual(delay.data.config.parametersSchema.required, ["count", "unit"]);
  assert.ok(graph.edges.some(edge => edge.source === nodeFor(initialize[0]).id && edge.target === delay.id));
  assert.ok(graph.edges.some(edge => edge.source === delay.id && edge.target === nodeFor(loop).id &&
    edge.targetHandle === "external-input"));
  assert.deepEqual(nodeActionMapping[delay.id], ["Wait_before_first_telemetry_check"]);
  assert.deepEqual(loop.runAfter, { Wait_before_first_telemetry_check: ["Succeeded"] });
});

test("the designer exposes condition rows and the Until input matching the executable wait", () => {
  const branch = nodeFor(condition).data.config.conditions[0];
  const rows = JSON.parse(branch.expression);
  assert.deepEqual(rows, condition.expression);
  assert.ok(rows.and.every(row => Object.values(row)[0].every(value => value !== "" && value != null)));
  const delay = nodeFor(wait).data.config;
  assert.ok(delay.parametersSchema.required.includes("until"));
  assert.equal(delay.parametersSchema.properties.until.title, "Until");
  assert.equal(delay.parameters.until, wait.inputs.until.timestamp);
  assert.ok(graph.edges.some(edge => edge.source === nodeFor(condition).id &&
    edge.sourceHandle === `condition:${branch.id}` && edge.target === nodeFor(wait).id));
});

test("only the connected in-loop variable node reads the query; the loop and response use saved state", () => {
  const connector = nodeFor(query);
  const capture = nodeFor(store[0]);
  const container = nodeFor(loop);
  const reply = nodeFor(response);
  assert.equal(capture.parentId, container.id);
  assert.ok(graph.edges.some(edge => edge.source === connector.id && edge.target === capture.id));
  assert.ok(graph.edges.some(edge => edge.source === capture.id && edge.target === nodeFor(condition).id));
  assert.ok(graph.edges.some(edge => edge.source === nodeFor(wait).id && edge.target === container.id &&
    edge.targetHandle === "internal-target"));
  assert.deepEqual(capture.data.settings.runAfter[connector.id], store[0].runAfter.Run_query_and_list_results);
  assert.deepEqual(reply.data.settings.runAfter[container.id], response.runAfter.Poll_for_telemetry);
  for (const node of graph.nodes.filter(node => node !== capture)) {
    const config = JSON.stringify(node.data.config);
    assert.ok(!config.includes(connector.id) && !config.includes("Run_query_and_list_results"), node.name);
  }
  assert.doesNotMatch(JSON.stringify([loop.expression, condition.expression, response.inputs]), /Run_query_and_list_results/);
  assert.deepEqual(reply.data.config.parameters.body, response.inputs.body);
  assert.equal(container.data.config.expression, loop.expression);
  assert.equal(container.data.config.expressionRich.segments[0].value, loop.expression);

  for (const [actions, group, next] of [[initialize, definition.actions, initialDelay], [store, loop.actions, condition]]) {
    const node = nodeFor(actions[0]);
    const names = nodeActionMapping[node.id];
    assert.deepEqual(names.map(name => group[name]), actions);
    for (const [index, action] of actions.entries()) {
      const assignment = node.data.config.assignments[index];
      const { name, value } = action.inputs.variables?.[0] ?? action.inputs;
      assert.equal(assignment.variableName, name);
      assert.equal(assignment.value.replaceAll(connector.id, "Run_query_and_list_results"),
        Array.isArray(value) ? JSON.stringify(value) : value);
      assert.equal(assignment.valueRich.segments[0].value, assignment.value);
      assert.deepEqual((actions[index + 1] ?? next).runAfter, { [names[index]]: ["Succeeded"] });
    }
  }
});
