// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData } from "../domain/save-file.ts";
import { setGoalPriority, setTaskGoals, setTaskPriority } from "./tasks.ts";

test("a goal's priority kept, and across a goals edit (by label, else by place)", () => {
  const data = defaultData(), id = data.tasks.find((t) => t.name.startsWith("Abyss Command Stones"))!.id;
  const t = () => data.tasks.find((x) => x.id === id)!;
  setGoalPriority(data, id, 3, "2");
  assert.equal(t().goals![3].priority, 2);
  setGoalPriority(data, id, 3, "");
  assert.equal("priority" in t().goals![3], false, "unset");
  setGoalPriority(data, id, 0, "7");
  assert.equal(t().goals![0].priority, 3, "clamped");
  setTaskGoals(data, id, "Green:5, Grey:5, Blue:5, Gold:5, Red:2");
  assert.deepEqual(t().goals!.map((g) => [g.label, g.priority]), [["Green", 3], ["Grey", 3], ["Blue", 2], ["Gold", undefined], ["Red", undefined]]);
  setTaskGoals(data, id, "10, 20");
  assert.deepEqual(t().goals!.map((g) => g.priority), [3, 3], "no labels: by place");
});

test("a task's tag set and cleared", () => {
  const data = defaultData(), id = data.tasks[0].id;
  setTaskPriority(data, id, "3");
  assert.equal(data.tasks[0].priority, 3);
  setTaskPriority(data, id, "");
  assert.equal("priority" in data.tasks[0], false);
});
