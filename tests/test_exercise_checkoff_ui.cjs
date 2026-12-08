const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../static/app.js'),'utf8');
test('completed exercise opens for review without changing the checkoff',()=>{
  const exercise={id:'exercise',kind:'school',planDate:'2026-09-08',completedAt:'then',practiceQuizId:'quiz'};
  const scope={state:{date:'2026-09-10',tasks:[]},selectedId:'exercise',currentTask:()=>exercise,
    esc:String,timeText:String,schoolworkLabel:()=>'',button:(label,action)=>`<button data-action="${action}">${label}</button>`};
  vm.createContext(scope);
  vm.runInContext(app.slice(app.indexOf('function chooseCurrent('),app.indexOf('function nextAction(')),scope);
  const start=app.indexOf('function taskRow('), end=app.indexOf('\n}',start)+2;
  vm.runInContext(app.slice(start,end),scope);
  assert.equal(scope.chooseCurrent(),exercise);
  const html=scope.taskRow(exercise,0,'');
  assert.match(html,/data-practice-open="quiz">View exercise/);
  assert.doesNotMatch(html,/data-action="correct"/);
  assert.match(scope.taskRow({...exercise,practiceQuizId:null},0,''),/View task.*Change checkoff/);
});

test('daily chores are checkboxes in a section separate from schoolwork',()=>{
  const chores=[{id:'1',kind:'chore',title:'First chore'},{id:'2',kind:'chore',title:'Second chore',reportedAt:'then'}];
  const school={id:'3',kind:'school',title:'Essay'};
  const scope={esc:String,taskRow:t=>`<li>${t.title}</li>`};
  vm.createContext(scope);
  vm.runInContext(app.slice(app.indexOf('function routineChecklistRow('),app.indexOf('function otherSchoolwork(')),scope);
  const routine=scope.todayTaskSections([...chores,school],'',1,true);
  const learning=scope.todayTaskSections([...chores,school],'',1);
  assert.match(routine,/Daily chores/);
  assert.match(routine,/type="checkbox"/);
  assert.ok(routine.indexOf('First chore')<routine.indexOf('Second chore'));
  assert.match(routine,/Waiting for parent/);
  assert.doesNotMatch(routine,/Essay/);
  assert.match(learning,/Essay/);
  assert.doesNotMatch(learning,/First chore/);
});
