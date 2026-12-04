'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(process.argv[2] || resolve(__dirname, '../static/app.js'), 'utf8');
const noop = () => {};
const element = { addEventListener: noop };
const ctx = vm.createContext({
  document: { addEventListener: noop, querySelector: () => element },
  window: { addEventListener: noop, RiverTimerAudio: function () {}, RiverMemory: { ready: new Promise(noop) } },
  location: { pathname: '/student' },
  setInterval: noop, URL
});
vm.runInContext(source, ctx);
const fri = '2026-12-04', sat = '2026-12-05', old = '2026-11-13';
const task = (id, kind, planDate = fri, fields = {}) => ({ id, kind, planDate, title: id, ...fields });
const petey = task(fri + '-petey', 'chore');
const dogs = task(fri + '-dogs', 'chore');
const dishes = task(fri + '-dishwasher', 'chore');
const math = task('Math homework', 'school', fri, {sourceUrl: 'https://school.instructure.com/courses/1/assignments/1'});
const practice = task('Quick practice', 'school', fri, {scope: 'practice', practiceQuizId: 'sample-quiz'});
const earlier = task('Old science', 'school', old);
const oldTodo = task('Old to-do', 'todo', old);
const todayTodo = task('Pack backpack', 'todo');
const sharing = task('Share Google Doc', 'school', sat, {scope:'work_block'});
const essay = task('Work on essay', 'school', sat, {scope:'work_block'});
function load(day, tasks, earlier = []) {
  ctx.fixture = {date: day, today: day, afterSchool:day===fri, tasks, schoolwork: {earlier,upcoming:[]}};
  vm.runInContext('state = fixture; selectedId = null;', ctx);
  const html = vm.runInContext('todayPage()', ctx);
  return {html, list: html.match(/<ol class="task-list">([\s\S]*?)<\/ol>/)?.[1],
    focus: vm.runInContext('chooseCurrent(todayChecklist(state.tasks,state.date))?.id', ctx)};
}
function ordered(html, ...titles) {
  let prev = -1;
  for (const title of titles) {
    const position = html.indexOf(title);
    assert.ok(position > prev, title + ' should appear after ' + prev);
    prev = position;
  }
}
const friday = load(fri, [dishes, dogs, practice, earlier, petey, math, oldTodo, todayTodo], [earlier]);
ordered(friday.list, 'Take Petey outside', 'Feed the dogs', 'Math homework', 'Quick practice', fri + '-dishwasher', 'Pack backpack');
assert.equal(friday.focus, petey.id);
assert.doesNotMatch(friday.list, /Old science|Old to-do/);
assert.match(friday.html, /id="schoolwork-earlier"\s*>/);
assert.match(friday.html, /id="earlier-todos"\s*>/);
assert.equal((friday.html.match(/id="timer-value"/g) || []).length, 1);

const afterPetey = load(fri, [{...petey, reportedAt:'2026-12-04T22:00:00Z'}, dogs, math]);
assert.equal(afterPetey.focus, dogs.id);
assert.match(afterPetey.list, /awaiting parent confirmation/);
const afterDogs = load(fri, [{...petey, completedAt:'2026-12-04T22:00:00Z'}, {...dogs, reportedAt:'2026-12-04T22:00:00Z'}, math]);
assert.equal(afterDogs.focus, math.id);
assert.doesNotMatch(afterDogs.list, /Take Petey outside/);
assert.match(afterDogs.html, /id="finished-checklist"[\s\S]*Take Petey outside/);

const weekend = load(sat, [sharing, essay, {...dogs, id:sat+'-dogs',planDate:sat,routineScheduled:false}, earlier], [earlier]);
ordered(weekend.list, 'Share Google Doc', 'Work on essay');
assert.equal(weekend.focus, sharing.id);
assert.doesNotMatch(weekend.list, /Take Petey outside|Feed the dogs|Old science/);
console.log('Today checklist smoke checks passed');
