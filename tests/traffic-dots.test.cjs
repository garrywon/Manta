const { test } = require('node:test')
const assert = require('node:assert/strict')
const { advanceChart, trafficColumns, trafficLevels, nearestSample } = require('../src/trafficDots.mjs')

test('stopping drops live stats but old rates move out of each time window independently',()=>{
  const history = [{time:1000,up:45,down:83},{time:2000,up:0,down:0}]
  const live = {time:2000,connections:[{id:1}],memory:100,history}
  const paused = advanceChart(live,null,3000)
  assert.deepEqual(paused,{time:3000,paused:true,history})
  const later = advanceChart(paused,null,63000)
  assert.equal(trafficColumns(later,60000,60).samples.length,0)
  assert.equal(trafficColumns(later,300000,60).samples.length,2)
  assert.equal(advanceChart(later,null,602001),null)
  const restart = {time:5000,history:[{time:5000,up:100,down:0}]}
  assert.equal(advanceChart(live,restart,5000),restart)
  const chart = advanceChart(paused,restart,5000)
  assert.equal(chart.history.length,3)
  assert.equal(trafficColumns(chart,60000,60).columns.has(4),false)
  assert.deepEqual(advanceChart(chart,restart,5000),chart)
  const next = {time:6000,history:[{time:6000,up:20,down:0}]}
  assert.deepEqual(advanceChart(chart,next,6000).history.map(p=>p.time),[1000,2000,6000])
})

test('traffic grid retains short peaks in both directions within the selected window', () => {
  const history = [
    {time:1000, down:900, up:800},
    {time:51000, down:80, up:0},
    {time:52000, down:0, up:70},
    {time:70000, down:0, up:0}
  ]
  const stats = {time:70000, history}
  const {columns, peak, samples, step} = trafficColumns(stats, 60000, 12)
  assert.equal(peak, 80)
  assert.deepEqual(columns.get(10), {down:80, up:70})
  assert.deepEqual(columns.get(14), {down:0, up:0})
  assert.equal(trafficColumns(stats, 300000, 12).peak, 900)
  assert.equal(nearestSample(samples, 52001, step), history[2])
  assert.equal(nearestSample(samples, 1000, step), null)
})

test('traffic grid fills lightweight polling intervals but leaves missing data blank', () => {
  const history = [{time:0, down:100, up:0}, {time:5000, down:0, up:50}, {time:15000, down:10, up:20}]
  const {columns, step} = trafficColumns({time:15000, history}, 60000, 120)
  assert.deepEqual(columns.get(5), {down:50, up:25})
  assert.equal(columns.has(20), false)
  assert.equal(nearestSample(history, 10000, step), null)
  assert.equal(trafficColumns(null, 60000, 60).columns.size, 0)
})

test('long ranges interpolate new dots and rescale earlier peaks from the visible height', () => {
  for (const duration of [300000,600000]) {
    const history = [{time:0,down:100,up:0}]
    const data = () => trafficColumns({time:10000,history},duration,60)
    const before = trafficLevels(data())
    history.push({time:10000,down:0,up:400})
    const next = data()
    const index = 10000 / next.step
    const halfway = trafficLevels(next,before,.5)
    assert.equal(halfway.get(index).up,.5)
    assert.equal(halfway.get(0).down,(1 + .25 ** .75)/2)
    assert.deepEqual(trafficLevels(next,halfway,0),halfway)
    assert.deepEqual(trafficLevels(next,halfway,1),trafficLevels(next))
  }
})
